using Asp.Versioning;
using DocSearch.Application.Abstractions;
using DocSearch.Application.Models;
using DocSearch.Application.Options;
using DocSearch.Domain;
using DocSearch.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace DocSearch.Api.Controllers;

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/admin")]
[Authorize(Roles = "Admin")]
public sealed class AdminController(
    AppDbContext dbContext,
    IReindexService reindexService,
    IOptions<AiOptions> aiOptions,
    IOptions<ExtractionOptions> extractionOptions) : ControllerBase
{
    [HttpGet("stats")]
    [ProducesResponseType(typeof(AdminStatsResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> GetStats(CancellationToken ct)
    {
        var totalUsers = await dbContext.Users
            .AsNoTracking()
            .CountAsync(ct);

        var totalCollections = await dbContext.Collections
            .AsNoTracking()
            .CountAsync(ct);

        var documentStatusCounts = await dbContext.Documents
            .AsNoTracking()
            .GroupBy(d => d.Status)
            .Select(g => new { Status = g.Key, Count = g.Count() })
            .ToListAsync(ct);

        var documentsByStatus = new Dictionary<string, int>(StringComparer.Ordinal)
        {
            [nameof(DocumentStatus.Ready)] = 0,
            [nameof(DocumentStatus.Processing)] = 0,
            [nameof(DocumentStatus.Uploaded)] = 0,
            [nameof(DocumentStatus.Failed)] = 0
        };

        var totalDocuments = 0;
        foreach (var entry in documentStatusCounts)
        {
            documentsByStatus[entry.Status.ToString()] = entry.Count;
            totalDocuments += entry.Count;
        }

        var totalChunks = await dbContext.Chunks
            .AsNoTracking()
            .CountAsync(ct);

        var totalConversations = await dbContext.Conversations
            .AsNoTracking()
            .CountAsync(ct);

        var response = new AdminStatsResponse(
            totalUsers,
            totalCollections,
            totalDocuments,
            documentsByStatus,
            totalChunks,
            totalConversations,
            aiOptions.Value.Embedding.Model,
            aiOptions.Value.Chat.Provider,
            extractionOptions.Value.EffectiveOcrMode.ToString());

        return Ok(response);
    }

    [HttpGet("reindex-jobs")]
    [ProducesResponseType(typeof(PagedResult<ReindexJobSummaryDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> ListReindexJobs(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        CancellationToken ct = default)
    {
        var result = await reindexService.ListJobsAsync(page, pageSize, ct);
        return Ok(result);
    }

    [HttpPost("collections/{id:guid}/reindex")]
    [ProducesResponseType(typeof(ReindexJobResponse), StatusCodes.Status202Accepted)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> ReindexCollection([FromRoute] Guid id, CancellationToken ct)
    {
        var jobId = await reindexService.EnqueueReindexAsync(id, ct);
        return Accepted($"/api/v1/admin/reindex-jobs/{jobId}", new ReindexJobResponse(jobId));
    }

    [HttpGet("reindex-jobs/{jobId:guid}")]
    [ProducesResponseType(typeof(ReindexJobStatusResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetReindexJobStatus([FromRoute] Guid jobId, CancellationToken ct)
    {
        var status = await reindexService.GetJobStatusAsync(jobId, ct);
        return Ok(status);
    }
}
