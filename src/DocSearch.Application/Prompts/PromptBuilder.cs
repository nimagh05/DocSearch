using System.Collections.Concurrent;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using DocSearch.Application.Abstractions;
using DocSearch.Domain;

namespace DocSearch.Application.Prompts;

public sealed partial class PromptBuilder(ITokenCounter tokenCounter) : IPromptBuilder
{
    private static readonly ConcurrentDictionary<string, string> _promptCache = new();

    public BuiltPrompt BuildPrompt(
        string question,
        IReadOnlyList<ScoredChunk> chunks,
        int maxContextTokens,
        string promptVersion = "v1")
        => BuildPrompt(question, chunks, maxContextTokens, promptVersion, history: null);

    public BuiltPrompt BuildPrompt(
        string question,
        IReadOnlyList<ScoredChunk> chunks,
        int maxContextTokens,
        string promptVersion,
        IReadOnlyList<ConversationHistoryMessage>? history,
        int maxHistoryCharsPerMessage = 500)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(question);
        ArgumentNullException.ThrowIfNull(chunks);

        var systemPrompt = GetPromptResource("system", promptVersion);
        var includedChunks = new List<ScoredChunk>();
        var contextBuilder = new StringBuilder();

        var totalTokens = 0;

        for (var i = 0; i < chunks.Count; i++)
        {
            var chunk = chunks[i];
            var excerptNumber = i + 1;
            var excerpt = FormatExcerpt(excerptNumber, chunk);
            var excerptTokens = tokenCounter.Count(excerpt);

            if (includedChunks.Count > 0 && totalTokens + excerptTokens > maxContextTokens)
            {
                break;
            }

            if (contextBuilder.Length > 0)
            {
                contextBuilder.AppendLine();
                contextBuilder.AppendLine();
            }

            contextBuilder.Append(excerpt);
            includedChunks.Add(chunk);
            totalTokens += excerptTokens;
        }

        var contextText = contextBuilder.Length > 0 ? contextBuilder.ToString() : "(no excerpts)";
        var formattedHistory = history is { Count: > 0 }
            ? FormatConversationHistory(history, maxHistoryCharsPerMessage)
            : string.Empty;

        var userPrompt = formattedHistory.Length > 0
            ? $"CONVERSATION_HISTORY (for resolving references only; NOT a factual source — answer ONLY from CONTEXT and cite [n]):\n{formattedHistory}\n\nCONTEXT:\n{contextText}\n\nQUESTION: {question.Trim()}"
            : $"CONTEXT:\n{contextText}\n\nQUESTION: {question.Trim()}";

        return new BuiltPrompt(systemPrompt, userPrompt, includedChunks);
    }

    public RewritePrompt BuildRewritePrompt(
        string question,
        IReadOnlyList<ConversationHistoryMessage> history,
        int maxHistoryCharsPerMessage = 500,
        string promptVersion = "v1")
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(question);
        ArgumentNullException.ThrowIfNull(history);

        var systemPrompt = GetPromptResource("rewrite", promptVersion);
        var formattedHistory = FormatConversationHistory(history, maxHistoryCharsPerMessage);
        var userPrompt = formattedHistory.Length > 0
            ? $"CONVERSATION_HISTORY:\n{formattedHistory}\n\nFOLLOW_UP_QUESTION: {question.Trim()}"
            : $"FOLLOW_UP_QUESTION: {question.Trim()}";

        return new RewritePrompt(systemPrompt, userPrompt);
    }

    [GeneratedRegex(@"\[(?:\d+(?:\s*[,،]\s*\d+)*)\]", RegexOptions.CultureInvariant)]
    private static partial Regex CitationBracketRegex();

    [GeneratedRegex(@"[ \t]{2,}", RegexOptions.CultureInvariant)]
    private static partial Regex MultipleSpacesRegex();

    [GeneratedRegex(@"[ \t]+([.،,;:؛!?؟])", RegexOptions.CultureInvariant)]
    private static partial Regex SpaceBeforePunctuationRegex();

    private static string FormatConversationHistory(
        IReadOnlyList<ConversationHistoryMessage> history,
        int maxHistoryCharsPerMessage)
    {
        if (history.Count == 0 || maxHistoryCharsPerMessage <= 0)
        {
            return string.Empty;
        }

        var builder = new StringBuilder();
        foreach (var message in history)
        {
            if (string.IsNullOrWhiteSpace(message.Content))
            {
                continue;
            }

            var content = message.Content
                .Replace("\r\n", "\n", StringComparison.Ordinal)
                .Replace('\r', '\n')
                .Trim();

            if (message.Role == MessageRole.Assistant)
            {
                content = StripCitationMarkers(content);
                if (string.IsNullOrWhiteSpace(content))
                {
                    continue;
                }
            }

            content = Truncate(content, maxHistoryCharsPerMessage);

            if (builder.Length > 0)
            {
                builder.AppendLine();
            }

            var roleLabel = message.Role == MessageRole.User ? "User" : "Assistant";
            builder.Append(roleLabel).Append(": ").Append(content);
        }

        return builder.ToString();
    }

    private static string StripCitationMarkers(string text)
    {
        var stripped = CitationBracketRegex().Replace(text, " ");
        stripped = MultipleSpacesRegex().Replace(stripped, " ");
        stripped = SpaceBeforePunctuationRegex().Replace(stripped, "$1");
        return stripped.Trim();
    }

    private static string Truncate(string text, int maxChars)
    {
        if (text.Length <= maxChars)
        {
            return text;
        }

        var end = maxChars;
        if (end > 0 && char.IsHighSurrogate(text[end - 1]))
        {
            end--;
        }

        return string.Concat(text.AsSpan(0, end).TrimEnd(), "…");
    }

    private static string FormatExcerpt(int index, ScoredChunk chunk)
    {
        var page = chunk.PageStart == chunk.PageEnd
            ? chunk.PageStart.ToString(CultureInfo.InvariantCulture)
            : $"{chunk.PageStart.ToString(CultureInfo.InvariantCulture)}-{chunk.PageEnd.ToString(CultureInfo.InvariantCulture)}";

        var section = string.IsNullOrWhiteSpace(chunk.SectionTitle)
            ? "—"
            : chunk.SectionTitle.Trim();

        return $"[{index}] (file: {chunk.FileName}, page: {page}, section: {section})\n{chunk.Text.Trim()}";
    }

    private static string GetPromptResource(string kind, string promptVersion)
    {
        var cacheKey = $"{kind}.{promptVersion}";
        return _promptCache.GetOrAdd(cacheKey, key =>
        {
            var assembly = typeof(PromptBuilder).Assembly;
            var resourceName = $"DocSearch.Application.Prompts.{key}.txt";

            using var stream = assembly.GetManifestResourceStream(resourceName);
            if (stream == null)
            {
                throw new InvalidOperationException($"Prompt resource '{resourceName}' not found in assembly.");
            }

            using var reader = new StreamReader(stream, Encoding.UTF8);
            return reader.ReadToEnd().Trim();
        });
    }
}
