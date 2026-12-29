using DocSearch.Application.Abstractions;

namespace DocSearch.Application.Prompts;

public sealed record BuiltPrompt(
    string SystemPrompt,
    string UserPrompt,
    IReadOnlyList<ScoredChunk> IncludedChunks);

public sealed record RewritePrompt(
    string SystemPrompt,
    string UserPrompt);

public interface IPromptBuilder
{
    BuiltPrompt BuildPrompt(
        string question,
        IReadOnlyList<ScoredChunk> chunks,
        int maxContextTokens,
        string promptVersion = "v1");

    BuiltPrompt BuildPrompt(
        string question,
        IReadOnlyList<ScoredChunk> chunks,
        int maxContextTokens,
        string promptVersion,
        IReadOnlyList<ConversationHistoryMessage>? history,
        int maxHistoryCharsPerMessage = 500)
        => BuildPrompt(question, chunks, maxContextTokens, promptVersion);

    RewritePrompt BuildRewritePrompt(
        string question,
        IReadOnlyList<ConversationHistoryMessage> history,
        int maxHistoryCharsPerMessage = 500,
        string promptVersion = "v1")
        => new(string.Empty, question);
}
