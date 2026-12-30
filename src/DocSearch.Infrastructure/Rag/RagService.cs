using System.ClientModel;
using System.Diagnostics;
using System.Net.Sockets;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using DocSearch.Application.Abstractions;
using DocSearch.Application.Exceptions;
using DocSearch.Application.Options;
using DocSearch.Application.Prompts;
using DocSearch.Application.Rag;
using DocSearch.Domain;
using DocSearch.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.AI;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace DocSearch.Infrastructure.Rag;

public sealed partial class RagService : IRagService
{
    private readonly IAccessService _accessService;
    private readonly IRetriever _retriever;
    private readonly IPromptBuilder _promptBuilder;
    private readonly ICitationParser _citationParser;
    private readonly IChatClient _chatClient;
    private readonly AppDbContext _dbContext;
    private readonly IOptions<RagOptions> _ragOptions;
    private readonly IOptions<AiOptions> _aiOptions;
    private readonly ITextNormalizer _textNormalizer;
    private readonly ILogger<RagService> _logger;

    public RagService(
        IAccessService accessService,
        IRetriever retriever,
        IPromptBuilder promptBuilder,
        ICitationParser citationParser,
        IChatClient chatClient,
        AppDbContext dbContext,
        IOptions<RagOptions> ragOptions,
        IOptions<AiOptions> aiOptions,
        ITextNormalizer textNormalizer,
        ILogger<RagService> logger)
    {
        _accessService = accessService ?? throw new ArgumentNullException(nameof(accessService));
        _retriever = retriever ?? throw new ArgumentNullException(nameof(retriever));
        _promptBuilder = promptBuilder ?? throw new ArgumentNullException(nameof(promptBuilder));
        _citationParser = citationParser ?? throw new ArgumentNullException(nameof(citationParser));
        _chatClient = chatClient ?? throw new ArgumentNullException(nameof(chatClient));
        _dbContext = dbContext ?? throw new ArgumentNullException(nameof(dbContext));
        _ragOptions = ragOptions ?? throw new ArgumentNullException(nameof(ragOptions));
        _aiOptions = aiOptions ?? throw new ArgumentNullException(nameof(aiOptions));
        _textNormalizer = textNormalizer ?? throw new ArgumentNullException(nameof(textNormalizer));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
    }

    public async Task<AnswerResult> AskAsync(AskRequest request, CancellationToken ct)
    {
        var stopwatch = Stopwatch.StartNew();
        var prepared = await PrepareAskAsync(request, ct).ConfigureAwait(false);

        if (prepared.EarlyResult is not null)
        {
            return await CompleteAndPersistAsync(
                request,
                prepared.EarlyResult,
                prepared.EffectiveConversationId,
                prepared.IsNewConversation,
                prepared.EarlyNoAnswerReason,
                prepared.Retrieval.Chunks.Count,
                prepared.Retrieval.BestVectorScore,
                new AskTimings(prepared.EmbedRetrieveMs, 0, prepared.RewriteMs),
                stopwatch,
                ct).ConfigureAwait(false);
        }

        var builtPrompt = prepared.BuiltPrompt!;
        var (chatMessages, chatOptions) = BuildChatInvocation(builtPrompt);

        // 6. Invoke LLM with Degraded Mode & Timeout Resilience
        var chatTimeoutSeconds = _aiOptions.Value.Chat.TimeoutSeconds;
        using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        linkedCts.CancelAfter(TimeSpan.FromSeconds(chatTimeoutSeconds));

        string? rawLlmResponse = null;
        var isDegraded = false;
        var llmStopwatch = Stopwatch.StartNew();

        for (var attempt = 1; attempt <= 2; attempt++)
        {
            try
            {
                var response = await _chatClient
                    .GetResponseAsync(chatMessages, chatOptions, linkedCts.Token)
                    .ConfigureAwait(false);

                if (response.FinishReason == ChatFinishReason.Length)
                {
                    _logger.LogWarning("LLM response was truncated due to MaxOutputTokens limit (FinishReason=Length).");
                }

                rawLlmResponse = response.Text;
                if (string.IsNullOrWhiteSpace(rawLlmResponse))
                {
                    _logger.LogWarning("Chat LLM provider returned empty or whitespace response. Falling back to degraded retrieval-only mode.");
                    isDegraded = true;
                }
                break;
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception ex) when (!ct.IsCancellationRequested && IsDegradedException(ex, ct))
            {
                if (attempt == 1 && !linkedCts.IsCancellationRequested)
                {
                    try
                    {
                        await Task.Delay(200, linkedCts.Token).ConfigureAwait(false);
                        continue;
                    }
                    catch (OperationCanceledException) when (ct.IsCancellationRequested)
                    {
                        throw;
                    }
                    catch (OperationCanceledException)
                    {
                        // Timeout on backoff delay -> proceed to fallback
                    }
                }

                _logger.LogWarning(ex, "Chat LLM provider failed. Falling back to degraded retrieval-only mode.");
                isDegraded = true;
                break;
            }
        }

        llmStopwatch.Stop();
        var llmMs = llmStopwatch.ElapsedMilliseconds;

        var (finalResult, noAnswerReason) = FinalizeAnswer(
            rawLlmResponse,
            isDegraded,
            builtPrompt,
            prepared.EffectiveConversationId,
            prepared.EmbedRetrieveMs,
            llmMs);

        return await CompleteAndPersistAsync(
            request,
            finalResult,
            prepared.EffectiveConversationId,
            prepared.IsNewConversation,
            noAnswerReason,
            prepared.Retrieval.Chunks.Count,
            prepared.Retrieval.BestVectorScore,
            new AskTimings(prepared.EmbedRetrieveMs, llmMs, prepared.RewriteMs),
            stopwatch,
            ct).ConfigureAwait(false);
    }

    public async IAsyncEnumerable<AskStreamEvent> AskStreamAsync(
        AskRequest request,
        [EnumeratorCancellation] CancellationToken ct)
    {
        var stopwatch = Stopwatch.StartNew();
        var prepared = await PrepareAskAsync(request, ct).ConfigureAwait(false);

        if (prepared.EarlyResult is not null)
        {
            var persistedEarly = await CompleteAndPersistAsync(
                request,
                prepared.EarlyResult,
                prepared.EffectiveConversationId,
                prepared.IsNewConversation,
                prepared.EarlyNoAnswerReason,
                prepared.Retrieval.Chunks.Count,
                prepared.Retrieval.BestVectorScore,
                new AskTimings(prepared.EmbedRetrieveMs, 0, prepared.RewriteMs),
                stopwatch,
                ct).ConfigureAwait(false);

            yield return new AskStreamDoneEvent(
                ConversationId: persistedEarly.ConversationId,
                Answer: persistedEarly.Answer,
                NotFound: persistedEarly.NotFound,
                Degraded: persistedEarly.Degraded,
                Sources: persistedEarly.Sources,
                EmbedRetrieveMs: persistedEarly.EmbedRetrieveMs,
                LlmMs: persistedEarly.LlmMs);
            yield break;
        }

        var builtPrompt = prepared.BuiltPrompt!;
        yield return new AskStreamMetaEvent(
            ConversationId: prepared.EffectiveConversationId,
            Sources: FormatSources(builtPrompt.IncludedChunks));

        var (chatMessages, chatOptions) = BuildChatInvocation(builtPrompt);
        var chatTimeoutSeconds = _aiOptions.Value.Chat.TimeoutSeconds;
        using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        linkedCts.CancelAfter(TimeSpan.FromSeconds(chatTimeoutSeconds));

        var accumulated = new StringBuilder();
        var hasMeaningfulText = false;
        var isDegraded = false;
        var streamInterruptedAfterText = false;
        var llmStopwatch = Stopwatch.StartNew();

        for (var attempt = 1; attempt <= 2; attempt++)
        {
            accumulated.Clear();
            IAsyncEnumerator<ChatResponseUpdate>? streamEnumerator = null;
            var retryNeeded = false;

            try
            {
                streamEnumerator = _chatClient
                    .GetStreamingResponseAsync(chatMessages, chatOptions, linkedCts.Token)
                    .GetAsyncEnumerator(linkedCts.Token);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception ex) when (!ct.IsCancellationRequested && IsDegradedException(ex, ct))
            {
                if (attempt == 1 && !linkedCts.IsCancellationRequested)
                {
                    retryNeeded = true;
                }
                else
                {
                    _logger.LogWarning(ex, "Chat LLM streaming provider failed before emitting text. Falling back to degraded retrieval-only mode.");
                    isDegraded = true;
                }
            }

            if (streamEnumerator is not null)
            {
                try
                {
                    while (true)
                    {
                        ChatResponseUpdate update;
                        try
                        {
                            var moved = await streamEnumerator.MoveNextAsync().ConfigureAwait(false);
                            if (!moved)
                            {
                                break;
                            }
                            update = streamEnumerator.Current;
                        }
                        catch (OperationCanceledException) when (ct.IsCancellationRequested)
                        {
                            throw;
                        }
                        catch (Exception ex) when (!ct.IsCancellationRequested && IsDegradedException(ex, ct))
                        {
                            if (hasMeaningfulText)
                            {
                                _logger.LogWarning(ex, "Chat LLM stream interrupted after emitting text.");
                                streamInterruptedAfterText = true;
                            }
                            else if (attempt == 1 && !linkedCts.IsCancellationRequested)
                            {
                                retryNeeded = true;
                            }
                            else
                            {
                                _logger.LogWarning(ex, "Chat LLM streaming provider failed before emitting text. Falling back to degraded retrieval-only mode.");
                                isDegraded = true;
                            }
                            break;
                        }

                        if (update.FinishReason == ChatFinishReason.Length)
                        {
                            _logger.LogWarning("LLM streaming response was truncated due to MaxOutputTokens limit (FinishReason=Length).");
                        }

                        var deltaText = update.Text;
                        if (string.IsNullOrEmpty(deltaText))
                        {
                            continue;
                        }

                        accumulated.Append(deltaText);
                        if (!hasMeaningfulText)
                        {
                            if (string.IsNullOrWhiteSpace(deltaText))
                            {
                                continue;
                            }
                            hasMeaningfulText = true;
                        }

                        yield return new AskStreamDeltaEvent(deltaText);
                    }
                }
                finally
                {
                    try
                    {
                        await streamEnumerator.DisposeAsync().ConfigureAwait(false);
                    }
                    catch (Exception disposeEx) when (!ct.IsCancellationRequested && IsDegradedException(disposeEx, ct))
                    {
                        _logger.LogDebug(disposeEx, "Ignored degraded exception while disposing LLM stream enumerator.");
                    }
                }
            }

            if (streamInterruptedAfterText || isDegraded || !retryNeeded)
            {
                break;
            }

            try
            {
                await Task.Delay(200, linkedCts.Token).ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (OperationCanceledException)
            {
                _logger.LogWarning("Chat LLM streaming retry backoff timed out. Falling back to degraded retrieval-only mode.");
                isDegraded = true;
                break;
            }
        }

        llmStopwatch.Stop();
        var llmMs = llmStopwatch.ElapsedMilliseconds;

        if (streamInterruptedAfterText)
        {
            stopwatch.Stop();
            _logger.LogWarning(
                "AskStreamInterrupted: ElapsedMs={ElapsedMs}, RewriteMs={RewriteMs}, EmbedRetrieveMs={EmbedRetrieveMs}, LlmMs={LlmMs}, RetrievedCount={RetrievedCount}, BestScore={BestScore:F3}",
                stopwatch.ElapsedMilliseconds,
                prepared.RewriteMs,
                prepared.EmbedRetrieveMs,
                llmMs,
                prepared.Retrieval.Chunks.Count,
                prepared.Retrieval.BestVectorScore);

            yield return new AskStreamErrorEvent(
                Code: "llm.stream_interrupted",
                Detail: "The response stream was interrupted before completion.");
            yield break;
        }

        var rawResponse = isDegraded ? null : accumulated.ToString();
        if (!isDegraded && string.IsNullOrWhiteSpace(rawResponse))
        {
            _logger.LogWarning("Chat LLM streaming provider returned empty or whitespace response. Falling back to degraded retrieval-only mode.");
            isDegraded = true;
        }

        var (finalResult, noAnswerReason) = FinalizeAnswer(
            rawResponse,
            isDegraded,
            builtPrompt,
            prepared.EffectiveConversationId,
            prepared.EmbedRetrieveMs,
            llmMs);

        var persisted = await CompleteAndPersistAsync(
            request,
            finalResult,
            prepared.EffectiveConversationId,
            prepared.IsNewConversation,
            noAnswerReason,
            prepared.Retrieval.Chunks.Count,
            prepared.Retrieval.BestVectorScore,
            new AskTimings(prepared.EmbedRetrieveMs, llmMs, prepared.RewriteMs),
            stopwatch,
            ct).ConfigureAwait(false);

        yield return new AskStreamDoneEvent(
            ConversationId: persisted.ConversationId,
            Answer: persisted.Answer,
            NotFound: persisted.NotFound,
            Degraded: persisted.Degraded,
            Sources: persisted.Sources,
            EmbedRetrieveMs: persisted.EmbedRetrieveMs,
            LlmMs: persisted.LlmMs);
    }

    private sealed record PreparedAsk(
        Guid EffectiveConversationId,
        bool IsNewConversation,
        RetrievalResult Retrieval,
        long EmbedRetrieveMs,
        long RewriteMs,
        BuiltPrompt? BuiltPrompt,
        AnswerResult? EarlyResult,
        NoAnswerReason EarlyNoAnswerReason);

    private async Task<PreparedAsk> PrepareAskAsync(AskRequest request, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentException.ThrowIfNullOrWhiteSpace(request.Question);

        // 1. Enforce ACL across requested collections
        var readableCollectionIds = await _accessService
            .GetReadableCollectionIdsAsync(request.UserId, request.CollectionIds, ct)
            .ConfigureAwait(false);

        if (readableCollectionIds.Count == 0)
        {
            throw new NotFoundException("None of the requested collections were found or visible.");
        }

        // 1.5 Early Conversation Ownership Check: ensure conversation exists and belongs to requesting user
        IReadOnlyList<ConversationHistoryMessage> history = [];
        var retrievalQuery = request.Question;
        long rewriteMs = 0;

        if (request.ConversationId.HasValue)
        {
            var convExists = await _dbContext.Conversations
                .AnyAsync(c => c.Id == request.ConversationId.Value && c.UserId == request.UserId, ct)
                .ConfigureAwait(false);

            if (!convExists)
            {
                throw new NotFoundException("Conversation was not found.");
            }

            if (_ragOptions.Value.MaxHistoryTurns > 0)
            {
                history = await LoadConversationHistoryAsync(
                    request.ConversationId.Value,
                    _ragOptions.Value.MaxHistoryTurns,
                    ct).ConfigureAwait(false);

                if (history.Count > 0 && _ragOptions.Value.EnableQueryRewrite)
                {
                    (retrievalQuery, rewriteMs) = await TryRewriteQuestionAsync(
                        request.Question,
                        history,
                        ct).ConfigureAwait(false);
                }
            }
        }

        var isNewConversation = !request.ConversationId.HasValue;
        var effectiveConversationId = request.ConversationId ?? Guid.CreateVersion7();

        // 2. Retrieve candidate chunks
        var embedRetrieveStopwatch = Stopwatch.StartNew();
        var retrieval = await _retriever
            .RetrieveAsync(retrievalQuery, readableCollectionIds, request.TopK, ct)
            .ConfigureAwait(false);
        embedRetrieveStopwatch.Stop();
        var embedRetrieveMs = embedRetrieveStopwatch.ElapsedMilliseconds;

        // 3. Pre-LLM Refusal Check: Zero chunks
        if (retrieval.Chunks.Count == 0)
        {
            var result = new AnswerResult(
                Answer: RagConstants.PersianRefusalSentence,
                NotFound: true,
                Degraded: false,
                Sources: [],
                ConversationId: effectiveConversationId,
                EmbedRetrieveMs: embedRetrieveMs,
                LlmMs: 0);

            return new PreparedAsk(
                effectiveConversationId,
                isNewConversation,
                retrieval,
                embedRetrieveMs,
                rewriteMs,
                BuiltPrompt: null,
                EarlyResult: result,
                EarlyNoAnswerReason: NoAnswerReason.NoChunksRetrieved);
        }

        // 4. Pre-LLM Refusal Check: Low similarity
        if (retrieval.BestVectorScore < _ragOptions.Value.MinSimilarity && !retrieval.HasFtsHit)
        {
            var sources = _ragOptions.Value.ReturnSourcesWhenNotFound
                ? FormatSources(retrieval.Chunks)
                : (IReadOnlyList<SourceCitation>)[];

            var result = new AnswerResult(
                Answer: RagConstants.PersianRefusalSentence,
                NotFound: true,
                Degraded: false,
                Sources: sources,
                ConversationId: effectiveConversationId,
                EmbedRetrieveMs: embedRetrieveMs,
                LlmMs: 0);

            return new PreparedAsk(
                effectiveConversationId,
                isNewConversation,
                retrieval,
                embedRetrieveMs,
                rewriteMs,
                BuiltPrompt: null,
                EarlyResult: result,
                EarlyNoAnswerReason: NoAnswerReason.LowSimilarity);
        }

        // 5. Construct Prompt within context token budget
        var builtPrompt = _promptBuilder.BuildPrompt(
            request.Question,
            retrieval.Chunks,
            _ragOptions.Value.MaxContextTokens,
            _ragOptions.Value.PromptVersion,
            history,
            _ragOptions.Value.HistoryMaxCharsPerMessage);

        return new PreparedAsk(
            effectiveConversationId,
            isNewConversation,
            retrieval,
            embedRetrieveMs,
            rewriteMs,
            BuiltPrompt: builtPrompt,
            EarlyResult: null,
            EarlyNoAnswerReason: NoAnswerReason.None);
    }

    private (List<ChatMessage> Messages, ChatOptions Options) BuildChatInvocation(BuiltPrompt builtPrompt)
    {
        var chatMessages = new List<ChatMessage>
        {
            new(ChatRole.System, builtPrompt.SystemPrompt),
            new(ChatRole.User, builtPrompt.UserPrompt)
        };

        var chatOptions = new ChatOptions
        {
            Temperature = (float)_ragOptions.Value.Temperature,
            MaxOutputTokens = _aiOptions.Value.Chat.MaxOutputTokens
        };

        return (chatMessages, chatOptions);
    }

    private (AnswerResult Result, NoAnswerReason NoAnswerReason) FinalizeAnswer(
        string? rawLlmResponse,
        bool isDegraded,
        BuiltPrompt builtPrompt,
        Guid effectiveConversationId,
        long embedRetrieveMs,
        long llmMs)
    {
        if (isDegraded || string.IsNullOrWhiteSpace(rawLlmResponse))
        {
            return (new AnswerResult(
                Answer: null,
                NotFound: false,
                Degraded: true,
                Sources: FormatSources(builtPrompt.IncludedChunks),
                ConversationId: effectiveConversationId,
                EmbedRetrieveMs: embedRetrieveMs,
                LlmMs: llmMs),
                NoAnswerReason.None);
        }

        // Post-LLM Self-Refusal Check
        if (IsModelRefusal(rawLlmResponse))
        {
            var sources = _ragOptions.Value.ReturnSourcesWhenNotFound
                ? FormatSources(builtPrompt.IncludedChunks)
                : (IReadOnlyList<SourceCitation>)[];

            return (new AnswerResult(
                Answer: RagConstants.PersianRefusalSentence,
                NotFound: true,
                Degraded: false,
                Sources: sources,
                ConversationId: effectiveConversationId,
                EmbedRetrieveMs: embedRetrieveMs,
                LlmMs: llmMs),
                NoAnswerReason.ModelRefusal);
        }

        // Citation Extraction & Validation
        var citationResult = _citationParser.ParseAndValidate(rawLlmResponse, builtPrompt.IncludedChunks);
        IReadOnlyList<SourceCitation> finalSources;
        var finalAnswer = citationResult.CleanedAnswer;

        if (!citationResult.HasCitations)
        {
            _logger.LogWarning("{Warning}: LLM generated answer without citations. Falling back to all context chunks.", RagConstants.ModelWithoutCitationsWarning);
            finalSources = FormatSources(builtPrompt.IncludedChunks);
        }
        else
        {
            finalSources = citationResult.Sources;
        }

        return (new AnswerResult(
            Answer: finalAnswer,
            NotFound: false,
            Degraded: false,
            Sources: finalSources,
            ConversationId: effectiveConversationId,
            EmbedRetrieveMs: embedRetrieveMs,
            LlmMs: llmMs),
            NoAnswerReason.None);
    }

    private const int _queryRewriteMaxOutputTokens = 160;
    private const int _minRewrittenQuestionLength = 3;
    private const int _maxRewrittenQuestionLength = 500;
    private static readonly char[] _rewriteQuoteTrimChars = ['"', '\'', '«', '»', '`'];

    private readonly record struct AskTimings(long EmbedRetrieveMs, long LlmMs, long RewriteMs = 0);

    private async Task<IReadOnlyList<ConversationHistoryMessage>> LoadConversationHistoryAsync(
        Guid conversationId,
        int maxHistoryTurns,
        CancellationToken ct)
    {
        var maxMessages = maxHistoryTurns * 2;
        var recentMessages = await _dbContext.Messages
            .AsNoTracking()
            .Where(m => m.ConversationId == conversationId && !m.Degraded)
            .OrderByDescending(m => m.CreatedAt)
            .ThenByDescending(m => m.Id)
            .Take(maxMessages)
            .Select(m => new ConversationHistoryMessage(m.Role, m.Content))
            .ToListAsync(ct)
            .ConfigureAwait(false);

        recentMessages.Reverse();
        return recentMessages;
    }

    private async Task<(string RetrievalQuery, long RewriteMs)> TryRewriteQuestionAsync(
        string question,
        IReadOnlyList<ConversationHistoryMessage> history,
        CancellationToken ct)
    {
        var rewritePrompt = _promptBuilder.BuildRewritePrompt(
            question,
            history,
            _ragOptions.Value.HistoryMaxCharsPerMessage,
            promptVersion: "v1");

        if (string.IsNullOrWhiteSpace(rewritePrompt.SystemPrompt) ||
            !rewritePrompt.UserPrompt.Contains("CONVERSATION_HISTORY:", StringComparison.Ordinal))
        {
            return (question, 0);
        }

        var rewriteStopwatch = Stopwatch.StartNew();
        var timeoutSeconds = Math.Min(
            _ragOptions.Value.QueryRewriteTimeoutSeconds,
            _aiOptions.Value.Chat.TimeoutSeconds);

        using var rewriteCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        rewriteCts.CancelAfter(TimeSpan.FromSeconds(timeoutSeconds));

        var rewriteMessages = new List<ChatMessage>
        {
            new(ChatRole.System, rewritePrompt.SystemPrompt),
            new(ChatRole.User, rewritePrompt.UserPrompt)
        };

        var rewriteOptions = new ChatOptions
        {
            Temperature = 0f,
            MaxOutputTokens = _queryRewriteMaxOutputTokens
        };

        try
        {
            var response = await _chatClient
                .GetResponseAsync(rewriteMessages, rewriteOptions, rewriteCts.Token)
                .ConfigureAwait(false);

            rewriteStopwatch.Stop();
            var sanitized = SanitizeRewrittenQuestion(response.Text);
            if (sanitized is null)
            {
                _logger.LogInformation(
                    "QueryRewriteCompleted: Rewritten={Rewritten}, Fallback={Fallback}, ElapsedMs={ElapsedMs}, HistoryCount={HistoryCount}, Reason={Reason}",
                    false,
                    true,
                    rewriteStopwatch.ElapsedMilliseconds,
                    history.Count,
                    "InvalidOrRefusalOutput");
                return (question, rewriteStopwatch.ElapsedMilliseconds);
            }

            var changed = !string.Equals(
                sanitized,
                question.Trim(),
                StringComparison.Ordinal);

            _logger.LogInformation(
                "QueryRewriteCompleted: Rewritten={Rewritten}, Fallback={Fallback}, ElapsedMs={ElapsedMs}, HistoryCount={HistoryCount}, Reason={Reason}",
                changed,
                false,
                rewriteStopwatch.ElapsedMilliseconds,
                history.Count,
                changed ? "Rewritten" : "Unchanged");

            return (sanitized, rewriteStopwatch.ElapsedMilliseconds);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            rewriteStopwatch.Stop();
            var reason = rewriteCts.IsCancellationRequested ? "Timeout" : ex.GetType().Name;
            _logger.LogWarning(
                "QueryRewriteFallback: Reason={Reason}, ElapsedMs={ElapsedMs}, HistoryCount={HistoryCount}",
                reason,
                rewriteStopwatch.ElapsedMilliseconds,
                history.Count);
            return (question, rewriteStopwatch.ElapsedMilliseconds);
        }
    }

    [GeneratedRegex(@"\s+", RegexOptions.CultureInvariant)]
    private static partial Regex WhitespaceRunRegex();

    internal string? SanitizeRewrittenQuestion(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return null;
        }

        var collapsed = WhitespaceRunRegex().Replace(raw.Trim(), " ");
        var trimmed = collapsed.Trim(_rewriteQuoteTrimChars).Trim();

        if (trimmed.Length < _minRewrittenQuestionLength || trimmed.Length > _maxRewrittenQuestionLength)
        {
            return null;
        }

        var normalized = _textNormalizer.NormalizeForSearch(trimmed);
        var normalizedRefusal = _textNormalizer.NormalizeForSearch(RagConstants.PersianRefusalCorePhrase);
        if (normalized.Contains(normalizedRefusal, StringComparison.Ordinal))
        {
            return null;
        }

        return trimmed;
    }

    internal static bool IsDegradedException(Exception ex, CancellationToken callerCt)
    {
        ArgumentNullException.ThrowIfNull(ex);

        if (callerCt.IsCancellationRequested)
        {
            return false;
        }

        var visited = new HashSet<Exception>(ReferenceEqualityComparer.Instance);
        var stack = new Stack<Exception>();
        stack.Push(ex);

        while (stack.Count > 0)
        {
            var current = stack.Pop();
            if (!visited.Add(current))
            {
                continue;
            }

            if (current is HttpRequestException
                or TimeoutException
                or OperationCanceledException
                or ClientResultException
                or SocketException)
            {
                return true;
            }

            if (current is AggregateException aggEx)
            {
                foreach (var inner in aggEx.Flatten().InnerExceptions)
                {
                    stack.Push(inner);
                }

                continue;
            }

            if (current.InnerException is not null)
            {
                stack.Push(current.InnerException);
            }
        }

        return false;
    }

    [GeneratedRegex(@"\[(.*?)\]", RegexOptions.CultureInvariant)]
    private static partial Regex CitationBracketRegex();

    private static readonly char[] _refusalTrimChars =
        [' ', '.', '،', ',', ':', ';', '؛', '!', '?', '؟', '"', '\'', '«', '»', '-', '–', '—', '\r', '\n', '\t'];

    internal bool IsModelRefusal(string response)
    {
        if (string.IsNullOrWhiteSpace(response))
        {
            return false;
        }

        var cleaned = CitationBracketRegex().Replace(response, "");
        var normalizedResponse = _textNormalizer.NormalizeForSearch(cleaned);
        var normalizedCore = _textNormalizer.NormalizeForSearch(RagConstants.PersianRefusalCorePhrase);

        if (!normalizedResponse.Contains(normalizedCore, StringComparison.Ordinal))
        {
            return false;
        }

        var rest = normalizedResponse.Replace(normalizedCore, "", StringComparison.Ordinal);
        var trimmedRest = rest.Trim(_refusalTrimChars);

        return trimmedRest.Length <= RagConstants.MaxRefusalRemainderLength;
    }

    private static List<SourceCitation> FormatSources(IReadOnlyList<ScoredChunk> chunks)
    {
        var list = new List<SourceCitation>(chunks.Count);
        for (var i = 0; i < chunks.Count; i++)
        {
            var c = chunks[i];
            list.Add(new SourceCitation(
                Index: i + 1,
                DocumentId: c.DocumentId,
                FileName: c.FileName,
                Page: c.PageStart,
                SectionTitle: c.SectionTitle,
                Snippet: CitationParser.CreateSnippet(c.Text),
                Score: c.VectorScore));
        }
        return list;
    }

    internal static string BuildConversationTitle(string question)
    {
        var normalized = WhitespaceRunRegex().Replace(question.Trim(), " ");
        return normalized.Length <= 60
            ? normalized
            : normalized[..60].TrimEnd();
    }

    private async Task<AnswerResult> CompleteAndPersistAsync(
        AskRequest request,
        AnswerResult result,
        Guid effectiveConvId,
        bool isNewConversation,
        NoAnswerReason noAnswerReason,
        int retrievedCount,
        double bestScore,
        AskTimings timings,
        Stopwatch stopwatch,
        CancellationToken ct)
    {
        var persisted = false;
        try
        {
            if (isNewConversation)
            {
                var title = BuildConversationTitle(request.Question);

                var newConv = new Conversation
                {
                    Id = effectiveConvId,
                    UserId = request.UserId,
                    Title = title,
                    CreatedAt = DateTimeOffset.UtcNow
                };

                await _dbContext.Conversations.AddAsync(newConv, ct).ConfigureAwait(false);
            }

            var userMsg = new Message
            {
                Id = Guid.CreateVersion7(),
                ConversationId = effectiveConvId,
                Role = MessageRole.User,
                Content = request.Question,
                CreatedAt = DateTimeOffset.UtcNow
            };

            var assistantMsg = new Message
            {
                Id = Guid.CreateVersion7(),
                ConversationId = effectiveConvId,
                Role = MessageRole.Assistant,
                Content = result.Answer ?? string.Empty,
                SourcesJson = result.Sources.Count > 0 ? JsonSerializer.Serialize(result.Sources) : null,
                Degraded = result.Degraded,
                NotFound = result.NotFound,
                CreatedAt = DateTimeOffset.UtcNow
            };

            await _dbContext.Messages.AddAsync(userMsg, ct).ConfigureAwait(false);
            await _dbContext.Messages.AddAsync(assistantMsg, ct).ConfigureAwait(false);
            await _dbContext.SaveChangesAsync(ct).ConfigureAwait(false);
            persisted = true;
        }
        catch (NotFoundException)
        {
            throw;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to persist conversation history for AskAsync.");
        }

        stopwatch.Stop();

        _logger.LogInformation(
            "AskCompleted: ElapsedMs={ElapsedMs}, RewriteMs={RewriteMs}, EmbedRetrieveMs={EmbedRetrieveMs}, LlmMs={LlmMs}, RetrievedCount={RetrievedCount}, BestScore={BestScore:F3}, NotFound={NotFound}, Degraded={Degraded}, NoAnswerReason={NoAnswerReason}",
            stopwatch.ElapsedMilliseconds,
            timings.RewriteMs,
            timings.EmbedRetrieveMs,
            timings.LlmMs,
            retrievedCount,
            bestScore,
            result.NotFound,
            result.Degraded,
            noAnswerReason);

        var returnedConversationId = (!persisted && isNewConversation) ? Guid.Empty : effectiveConvId;
        return result with { ConversationId = returnedConversationId };
    }
}
