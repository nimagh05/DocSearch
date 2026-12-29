namespace DocSearch.Application.Models;

public sealed record ReindexJobResponse(Guid JobId);

public sealed record ReindexJobStatusResponse(
    string Status,
    int TotalChunks,
    int DoneChunks,
    string? ErrorMessage);

public sealed record ReindexJobSummaryDto(
    Guid Id,
    Guid CollectionId,
    string CollectionName,
    string Status,
    int TotalChunks,
    int DoneChunks,
    string EmbeddingModel,
    DateTimeOffset CreatedAt,
    DateTimeOffset? FinishedAt,
    string? ErrorMessage);

public sealed record AdminStatsResponse(
    int TotalUsers,
    int TotalCollections,
    int TotalDocuments,
    IReadOnlyDictionary<string, int> DocumentsByStatus,
    int TotalChunks,
    int TotalConversations,
    string ActiveEmbeddingModel,
    string ChatProvider,
    string OcrMode);
