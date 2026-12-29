using System.ClientModel;
using System.Diagnostics;
using System.Net.Sockets;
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
        ArgumentNullException.ThrowIfNull(request);
        ArgumentException.ThrowIfNullOrWhiteSpace(request.Question);

        var stopwatch = Stopwatch.StartNew();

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
                ConversationId: request.ConversationId,
                EmbedRetrieveMs: embedRetrieveMs,
                LlmMs: 0);

            return await CompleteAndPersistAsync(
                request,
                result,
                NoAnswerReason.NoChunksRetrieved,
                retrieval.Chunks.Count,
                retrieval.BestVectorScore,
                new AskTimings(embedRetrieveMs, 0, rewriteMs),
                stopwatch,
                ct).ConfigureAwait(false);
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
                ConversationId: request.ConversationId,
                EmbedRetrieveMs: embedRetrieveMs,
                LlmMs: 0);

            return await CompleteAndPersistAsync(
                request,
                result,
                NoAnswerReason.LowSimilarity,
                retrieval.Chunks.Count,
                retrieval.BestVectorScore,
                new AskTimings(embedRetrieveMs, 0, rewriteMs),
                stopwatch,
                ct).ConfigureAwait(false);
        }

        // 5. Construct Prompt within context token budget
        var builtPrompt = _promptBuilder.BuildPrompt(
            request.Question,
            retrieval.Chunks,
            _ragOptions.Value.MaxContextTokens,
            _ragOptions.Value.PromptVersion,
            history,
            _ragOptions.Value.HistoryMaxCharsPerMessage);

        // 6. Invoke LLM with Degraded Mode & Timeout Resilience
        var chatTimeoutSeconds = _aiOptions.Value.Chat.TimeoutSeconds;
        using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        linkedCts.CancelAfter(TimeSpan.FromSeconds(chatTimeoutSeconds));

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

        string? rawLlmResponse = null;
        var isDegraded = false;
        var emptyResponse = false;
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
                    emptyResponse = true;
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

        if (isDegraded || emptyResponse || string.IsNullOrWhiteSpace(rawLlmResponse))
        {
            var degradedResult = new AnswerResult(
                Answer: null,
                NotFound: false,
                Degraded: true,
                Sources: FormatSources(builtPrompt.IncludedChunks),
                ConversationId: request.ConversationId,
                EmbedRetrieveMs: embedRetrieveMs,
                LlmMs: llmMs);

            return await CompleteAndPersistAsync(
                request,
                degradedResult,
                NoAnswerReason.None,
                retrieval.Chunks.Count,
                retrieval.BestVectorScore,
                new AskTimings(embedRetrieveMs, llmMs, rewriteMs),
                stopwatch,
                ct).ConfigureAwait(false);
        }

        // 7. Post-LLM Self-Refusal Check
        if (IsModelRefusal(rawLlmResponse))
        {
            var sources = _ragOptions.Value.ReturnSourcesWhenNotFound
                ? FormatSources(builtPrompt.IncludedChunks)
                : (IReadOnlyList<SourceCitation>)[];

            var refusalResult = new AnswerResult(
                Answer: RagConstants.PersianRefusalSentence,
                NotFound: true,
                Degraded: false,
                Sources: sources,
                ConversationId: request.ConversationId,
                EmbedRetrieveMs: embedRetrieveMs,
                LlmMs: llmMs);

            return await CompleteAndPersistAsync(
                request,
                refusalResult,
                NoAnswerReason.ModelRefusal,
                retrieval.Chunks.Count,
                retrieval.BestVectorScore,
                new AskTimings(embedRetrieveMs, llmMs, rewriteMs),
                stopwatch,
                ct).ConfigureAwait(false);
        }

        // 8. Citation Extraction & Validation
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

        var finalResult = new AnswerResult(
            Answer: finalAnswer,
            NotFound: false,
            Degraded: false,
            Sources: finalSources,
            ConversationId: request.ConversationId,
            EmbedRetrieveMs: embedRetrieveMs,
            LlmMs: llmMs);

        return await CompleteAndPersistAsync(
            request,
            finalResult,
            NoAnswerReason.None,
            retrieval.Chunks.Count,
            retrieval.BestVectorScore,
            new AskTimings(embedRetrieveMs, llmMs, rewriteMs),
            stopwatch,
            ct).ConfigureAwait(false);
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

    private async Task<AnswerResult> CompleteAndPersistAsync(
        AskRequest request,
        AnswerResult result,
        NoAnswerReason noAnswerReason,
        int retrievedCount,
        double bestScore,
        AskTimings timings,
        Stopwatch stopwatch,
        CancellationToken ct)
    {
        var effectiveConvId = request.ConversationId;

        try
        {
            if (!effectiveConvId.HasValue)
            {
                var title = request.Question.Length <= 60
                    ? request.Question
                    : request.Question[..60];

                var newConv = new Conversation
                {
                    Id = Guid.CreateVersion7(),
                    UserId = request.UserId,
                    Title = title,
                    CreatedAt = DateTimeOffset.UtcNow
                };

                await _dbContext.Conversations.AddAsync(newConv, ct).ConfigureAwait(false);
                effectiveConvId = newConv.Id;
            }

            var userMsg = new Message
            {
                Id = Guid.CreateVersion7(),
                ConversationId = effectiveConvId.Value,
                Role = MessageRole.User,
                Content = request.Question,
                CreatedAt = DateTimeOffset.UtcNow
            };

            var assistantMsg = new Message
            {
                Id = Guid.CreateVersion7(),
                ConversationId = effectiveConvId.Value,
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

        return result with { ConversationId = effectiveConvId };
    }
}
