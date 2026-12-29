using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using DocSearch.Api.Tests.Fixtures;
using DocSearch.Application.Abstractions;
using DocSearch.Application.Models;
using DocSearch.Application.Text;
using DocSearch.Domain;
using DocSearch.Domain.Constants;
using DocSearch.Infrastructure.Ai.Fakes;
using DocSearch.Infrastructure.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Pgvector;
using Xunit;

namespace DocSearch.Api.Tests.Controllers;

[Trait("Category", "Integration")]
[Collection(ApiTestCollection.Name)]
public sealed class AdminControllerIntegrationTests(ApiTestFixture fixture)
{
    private static readonly byte[] _validPdfBytes = Encoding.UTF8.GetBytes("%PDF-1.7\nAdmin reindex test PDF\n%%EOF");
    private static readonly JsonSerializerOptions _jsonOptions = ApiTestFixture.JsonOptions;

    [Fact]
    public async Task Only_Admin_Can_Reindex()
    {
        using var factory = fixture.CreateFactory();

        var adminId = Guid.NewGuid().ToString("D");
        var adminEmail = $"admin_{Guid.NewGuid():N}@test.local";
        await fixture.SeedUserAsync(adminId, adminEmail);

        using var userClient = factory.CreateAuthenticatedClient(
            DevDatabaseSeeder.DefaultUserId,
            DevDatabaseSeeder.DefaultEmail,
            "User");
        using var adminClient = factory.CreateAuthenticatedClient(adminId, adminEmail, "Admin");

        // Create a collection and ingest a Ready document
        var colCreateResp = await userClient.PostAsJsonAsync("/api/v1/collections", new
        {
            name = $"reindex_acl_{Guid.NewGuid():N}",
            description = "Admin reindex test"
        });
        Assert.Equal(HttpStatusCode.Created, colCreateResp.StatusCode);
        var colBody = await colCreateResp.Content.ReadFromJsonAsync<JsonElement>(_jsonOptions);
        var collectionId = colBody.GetProperty("id").GetGuid();

        using var multipart = new MultipartFormDataContent();
        var fileContent = new ByteArrayContent(_validPdfBytes);
        fileContent.Headers.ContentType = new MediaTypeHeaderValue("application/pdf");
        multipart.Add(fileContent, "file", "admin_reindex.pdf");

        var uploadResp = await userClient.PostAsync($"/api/v1/collections/{collectionId}/documents", multipart);
        Assert.Equal(HttpStatusCode.Accepted, uploadResp.StatusCode);
        var uploadedDoc = await uploadResp.Content.ReadFromJsonAsync<DocumentResponse>(_jsonOptions);
        Assert.NotNull(uploadedDoc);

        await WaitForDocumentReadyAsync(userClient, uploadedDoc.Id);

        // Simulate an embedding model swap by marking existing chunks with an older model
        await using (var db = fixture.CreateDbContext())
        {
            var chunks = db.Chunks.Where(c => c.DocumentId == uploadedDoc.Id).ToList();
            Assert.NotEmpty(chunks);
            foreach (var c in chunks)
            {
                c.EmbeddingModel = "old-model";
            }
            await db.SaveChangesAsync();
        }

        // Non-admin user gets 403 auth.forbidden
        var nonAdminReindex = await userClient.PostAsync($"/api/v1/admin/collections/{collectionId}/reindex", null);
        Assert.Equal(HttpStatusCode.Forbidden, nonAdminReindex.StatusCode);
        var forbiddenJson = await nonAdminReindex.Content.ReadFromJsonAsync<JsonElement>(_jsonOptions);
        Assert.Equal("auth.forbidden", forbiddenJson.GetProperty("code").GetString());

        // Admin on missing collection gets 404 resource.not_found
        var missingColResp = await adminClient.PostAsync($"/api/v1/admin/collections/{Guid.NewGuid()}/reindex", null);
        Assert.Equal(HttpStatusCode.NotFound, missingColResp.StatusCode);

        // Admin triggers reindex -> 202 Accepted { jobId }
        var adminReindex = await adminClient.PostAsync($"/api/v1/admin/collections/{collectionId}/reindex", null);
        Assert.Equal(HttpStatusCode.Accepted, adminReindex.StatusCode);
        var reindexBody = await adminReindex.Content.ReadFromJsonAsync<ReindexJobResponse>(_jsonOptions);
        Assert.NotNull(reindexBody);
        Assert.NotEqual(Guid.Empty, reindexBody.JobId);

        // Non-admin cannot poll job status -> 403
        var nonAdminStatus = await userClient.GetAsync($"/api/v1/admin/reindex-jobs/{reindexBody.JobId}");
        Assert.Equal(HttpStatusCode.Forbidden, nonAdminStatus.StatusCode);

        // Admin polls job status to Completed
        var status = await WaitForReindexCompletedAsync(adminClient, reindexBody.JobId);
        Assert.Equal("Completed", status.Status);
        Assert.True(status.TotalChunks >= 1);
        Assert.Equal(status.TotalChunks, status.DoneChunks);
        Assert.Null(status.ErrorMessage);

        await using (var verifyDb = fixture.CreateDbContext())
        {
            var updatedModels = verifyDb.Chunks
                .Where(c => c.DocumentId == uploadedDoc.Id)
                .Select(c => c.EmbeddingModel)
                .ToList();
            Assert.All(updatedModels, m => Assert.Equal("bge-m3", m));
        }
    }

    [Fact]
    public async Task Concurrent_Reindex_On_Same_Collection_Returns_409()
    {
        var gate = new BlockingPassageEmbedder();
        using var factory = fixture.CreateFactory(
            configureServices: services =>
            {
                var existing = services.FirstOrDefault(d => d.ServiceType == typeof(IPassageEmbedder));
                if (existing != null)
                {
                    services.Remove(existing);
                }

                services.AddSingleton<IPassageEmbedder>(gate);
            },
            extraConfiguration: new Dictionary<string, string?>
            {
                ["Ai:Embedding:Model"] = "initial-model"
            });

        var adminId = Guid.NewGuid().ToString("D");
        var adminEmail = $"admin_409_{Guid.NewGuid():N}@test.local";
        await fixture.SeedUserAsync(adminId, adminEmail);

        using var userClient = factory.CreateAuthenticatedClient(
            DevDatabaseSeeder.DefaultUserId,
            DevDatabaseSeeder.DefaultEmail,
            "User");
        using var adminClient = factory.CreateAuthenticatedClient(adminId, adminEmail, "Admin");

        // Create collection and ingest a document under initial-model
        var colCreateResp = await userClient.PostAsJsonAsync("/api/v1/collections", new
        {
            name = $"reindex_409_{Guid.NewGuid():N}",
            description = "Concurrent reindex conflict test"
        });
        Assert.Equal(HttpStatusCode.Created, colCreateResp.StatusCode);
        var colBody = await colCreateResp.Content.ReadFromJsonAsync<JsonElement>(_jsonOptions);
        var collectionId = colBody.GetProperty("id").GetGuid();

        using var multipart = new MultipartFormDataContent();
        var fileContent = new ByteArrayContent(_validPdfBytes);
        fileContent.Headers.ContentType = new MediaTypeHeaderValue("application/pdf");
        multipart.Add(fileContent, "file", "conflict_reindex.pdf");

        var uploadResp = await userClient.PostAsync($"/api/v1/collections/{collectionId}/documents", multipart);
        Assert.Equal(HttpStatusCode.Accepted, uploadResp.StatusCode);
        var uploadedDoc = await uploadResp.Content.ReadFromJsonAsync<DocumentResponse>(_jsonOptions);
        Assert.NotNull(uploadedDoc);

        await WaitForDocumentReadyAsync(userClient, uploadedDoc.Id);

        // Mark existing chunks with an older embedding model and arm the gate so reindex blocks in Running
        await using (var db = fixture.CreateDbContext())
        {
            var chunks = db.Chunks.Where(c => c.DocumentId == uploadedDoc.Id).ToList();
            foreach (var c in chunks)
            {
                c.EmbeddingModel = "stale-model";
            }
            await db.SaveChangesAsync();
        }

        gate.ArmBlock();

        // First reindex returns 202 Accepted and enters Running (blocked inside EmbedPassagesAsync)
        var firstResp = await adminClient.PostAsync($"/api/v1/admin/collections/{collectionId}/reindex", null);
        Assert.Equal(HttpStatusCode.Accepted, firstResp.StatusCode);
        var firstJob = await firstResp.Content.ReadFromJsonAsync<ReindexJobResponse>(_jsonOptions);
        Assert.NotNull(firstJob);

        await gate.WaitUntilEnteredAsync(TimeSpan.FromSeconds(10));

        // Second concurrent reindex on same collection returns 409 Conflict (reindex.already_running)
        var secondResp = await adminClient.PostAsync($"/api/v1/admin/collections/{collectionId}/reindex", null);
        Assert.Equal(HttpStatusCode.Conflict, secondResp.StatusCode);
        Assert.Equal("application/problem+json", secondResp.Content.Headers.ContentType?.MediaType);

        var conflictJson = await secondResp.Content.ReadFromJsonAsync<JsonElement>(_jsonOptions);
        Assert.Equal("reindex.already_running", conflictJson.GetProperty("code").GetString());
        Assert.Equal(409, conflictJson.GetProperty("status").GetInt32());

        // Release the blocked embedder and confirm first job finishes
        gate.Release();
        var finalStatus = await WaitForReindexCompletedAsync(adminClient, firstJob.JobId);
        Assert.Equal("Completed", finalStatus.Status);

        // Once Completed, a subsequent reindex on the same collection is accepted again
        var thirdResp = await adminClient.PostAsync($"/api/v1/admin/collections/{collectionId}/reindex", null);
        Assert.Equal(HttpStatusCode.Accepted, thirdResp.StatusCode);
        var thirdJob = await thirdResp.Content.ReadFromJsonAsync<ReindexJobResponse>(_jsonOptions);
        Assert.NotNull(thirdJob);
        var thirdStatus = await WaitForReindexCompletedAsync(adminClient, thirdJob.JobId);
        Assert.Equal("Completed", thirdStatus.Status);
    }

    [Fact]
    public async Task Get_Stats_Requires_Admin_And_Returns_Expected_Counts_And_Config()
    {
        using var factory = fixture.CreateFactory(extraConfiguration: new Dictionary<string, string?>
        {
            ["Ai:Embedding:Model"] = "stats-embed-model",
            ["Ai:Chat:Provider"] = "Fake",
            ["Extraction:OcrMode"] = "Defective"
        });

        var adminId = Guid.NewGuid().ToString("D");
        var adminEmail = $"admin_stats_{Guid.NewGuid():N}@test.local";
        await fixture.SeedUserAsync(adminId, adminEmail);

        using var anonClient = factory.CreateAnonymousClient();
        using var userClient = factory.CreateAuthenticatedClient(
            DevDatabaseSeeder.DefaultUserId,
            DevDatabaseSeeder.DefaultEmail,
            "User");
        using var adminClient = factory.CreateAuthenticatedClient(adminId, adminEmail, "Admin");

        var anonResp = await anonClient.GetAsync("/api/v1/admin/stats");
        Assert.Equal(HttpStatusCode.Unauthorized, anonResp.StatusCode);

        var forbiddenResp = await userClient.GetAsync("/api/v1/admin/stats");
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenResp.StatusCode);
        var forbiddenJson = await forbiddenResp.Content.ReadFromJsonAsync<JsonElement>(_jsonOptions);
        Assert.Equal("auth.forbidden", forbiddenJson.GetProperty("code").GetString());

        var baselineResp = await adminClient.GetAsync("/api/v1/admin/stats");
        Assert.Equal(HttpStatusCode.OK, baselineResp.StatusCode);
        var baselineRaw = await baselineResp.Content.ReadFromJsonAsync<JsonElement>(_jsonOptions);

        // Verify exact PascalCase keys on documentsByStatus and absence of sensitive fields
        var baselineByStatus = baselineRaw.GetProperty("documentsByStatus");
        Assert.True(baselineByStatus.TryGetProperty("Ready", out var baseReadyProp));
        Assert.True(baselineByStatus.TryGetProperty("Processing", out var baseProcProp));
        Assert.True(baselineByStatus.TryGetProperty("Uploaded", out var baseUpProp));
        Assert.True(baselineByStatus.TryGetProperty("Failed", out var baseFailProp));
        Assert.False(baselineRaw.TryGetProperty("apiKey", out _));
        Assert.False(baselineRaw.TryGetProperty("signingKey", out _));
        Assert.False(baselineRaw.TryGetProperty("endpoint", out _));

        var baseUsers = baselineRaw.GetProperty("totalUsers").GetInt32();
        var baseCols = baselineRaw.GetProperty("totalCollections").GetInt32();
        var baseDocs = baselineRaw.GetProperty("totalDocuments").GetInt32();
        var baseChunks = baselineRaw.GetProperty("totalChunks").GetInt32();
        var baseConvs = baselineRaw.GetProperty("totalConversations").GetInt32();
        var baseReady = baseReadyProp.GetInt32();
        var baseProc = baseProcProp.GetInt32();
        var baseUp = baseUpProp.GetInt32();
        var baseFail = baseFailProp.GetInt32();

        var seededUserId = Guid.NewGuid().ToString("D");
        var seededEmail = $"stats_user_{Guid.NewGuid():N}@test.local";
        await fixture.SeedUserAsync(seededUserId, seededEmail);

        var colId = Guid.CreateVersion7();
        var convId = Guid.CreateVersion7();
        var readyDocId = Guid.CreateVersion7();
        var procDocId = Guid.CreateVersion7();
        var upDocId = Guid.CreateVersion7();
        var failDocId = Guid.CreateVersion7();

        try
        {
            await using (var db = fixture.CreateDbContext())
            {
                db.Collections.Add(new Collection
                {
                    Id = colId,
                    Name = $"stats_col_{Guid.NewGuid():N}",
                    OwnerId = seededUserId,
                    CreatedAt = DateTimeOffset.UtcNow
                });

                db.Documents.AddRange(
                    CreateSeededDocument(readyDocId, colId, seededUserId, DocumentStatus.Ready),
                    CreateSeededDocument(procDocId, colId, seededUserId, DocumentStatus.Processing),
                    CreateSeededDocument(upDocId, colId, seededUserId, DocumentStatus.Uploaded),
                    CreateSeededDocument(failDocId, colId, seededUserId, DocumentStatus.Failed, "Extraction failed."));

                var unitVector = new float[EmbeddingConstants.VectorDimensions];
                unitVector[0] = 1.0f;
                db.Chunks.AddRange(
                    CreateSeededChunk(readyDocId, colId, 0, "chunk 1", "stats-embed-model", unitVector),
                    CreateSeededChunk(readyDocId, colId, 1, "chunk 2", "stats-embed-model", unitVector));

                db.Conversations.Add(new Conversation
                {
                    Id = convId,
                    UserId = seededUserId,
                    Title = "Stats test",
                    CreatedAt = DateTimeOffset.UtcNow
                });

                await db.SaveChangesAsync();
            }

            var updatedResp = await adminClient.GetAsync("/api/v1/admin/stats");
            Assert.Equal(HttpStatusCode.OK, updatedResp.StatusCode);
            var updated = await updatedResp.Content.ReadFromJsonAsync<AdminStatsResponse>(_jsonOptions);
            Assert.NotNull(updated);

            Assert.Equal(baseUsers + 1, updated.TotalUsers);
            Assert.Equal(baseCols + 1, updated.TotalCollections);
            Assert.Equal(baseDocs + 4, updated.TotalDocuments);
            Assert.Equal(baseChunks + 2, updated.TotalChunks);
            Assert.Equal(baseConvs + 1, updated.TotalConversations);
            Assert.Equal(baseReady + 1, updated.DocumentsByStatus["Ready"]);
            Assert.Equal(baseProc + 1, updated.DocumentsByStatus["Processing"]);
            Assert.Equal(baseUp + 1, updated.DocumentsByStatus["Uploaded"]);
            Assert.Equal(baseFail + 1, updated.DocumentsByStatus["Failed"]);
            Assert.Equal(updated.TotalDocuments, updated.DocumentsByStatus.Values.Sum());
            Assert.Equal("stats-embed-model", updated.ActiveEmbeddingModel);
            Assert.Equal("Fake", updated.ChatProvider);
            Assert.Equal("Defective", updated.OcrMode);
        }
        finally
        {
            await using var cleanupDb = fixture.CreateDbContext();
            await cleanupDb.Conversations.Where(c => c.Id == convId).ExecuteDeleteAsync();
            await cleanupDb.Collections.Where(c => c.Id == colId).ExecuteDeleteAsync();
            await cleanupDb.Users.Where(u => u.Id == seededUserId || u.Id == adminId).ExecuteDeleteAsync();
        }
    }

    [Fact]
    public async Task List_ReindexJobs_Requires_Admin_And_Returns_Paged_Jobs_Ordered_By_CreatedAt_Desc()
    {
        using var factory = fixture.CreateFactory();

        var adminId = Guid.NewGuid().ToString("D");
        var adminEmail = $"admin_jobs_{Guid.NewGuid():N}@test.local";
        await fixture.SeedUserAsync(adminId, adminEmail);

        using var anonClient = factory.CreateAnonymousClient();
        using var userClient = factory.CreateAuthenticatedClient(
            DevDatabaseSeeder.DefaultUserId,
            DevDatabaseSeeder.DefaultEmail,
            "User");
        using var adminClient = factory.CreateAuthenticatedClient(adminId, adminEmail, "Admin");

        var anonResp = await anonClient.GetAsync("/api/v1/admin/reindex-jobs");
        Assert.Equal(HttpStatusCode.Unauthorized, anonResp.StatusCode);

        var forbiddenResp = await userClient.GetAsync("/api/v1/admin/reindex-jobs");
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenResp.StatusCode);
        var forbiddenJson = await forbiddenResp.Content.ReadFromJsonAsync<JsonElement>(_jsonOptions);
        Assert.Equal("auth.forbidden", forbiddenJson.GetProperty("code").GetString());

        var colAId = Guid.CreateVersion7();
        var colBId = Guid.CreateVersion7();
        var colAName = $"jobs_col_a_{Guid.NewGuid():N}";
        var colBName = $"jobs_col_b_{Guid.NewGuid():N}";
        var baseTime = DateTimeOffset.UtcNow.AddYears(1);

        var jobOld = new ReindexJob
        {
            Id = Guid.CreateVersion7(),
            CollectionId = colAId,
            Status = ReindexJobStatus.Failed,
            TotalChunks = 10,
            DoneChunks = 3,
            EmbeddingModel = "old-embed",
            ErrorMessage = "Provider failed.",
            CreatedAt = baseTime,
            FinishedAt = baseTime.AddSeconds(15)
        };
        var jobMiddle = new ReindexJob
        {
            Id = Guid.CreateVersion7(),
            CollectionId = colBId,
            Status = ReindexJobStatus.Completed,
            TotalChunks = 5,
            DoneChunks = 5,
            EmbeddingModel = "bge-m3",
            ErrorMessage = null,
            CreatedAt = baseTime.AddMinutes(1),
            FinishedAt = baseTime.AddMinutes(1).AddSeconds(8)
        };
        var jobNewest = new ReindexJob
        {
            Id = Guid.CreateVersion7(),
            CollectionId = colAId,
            Status = ReindexJobStatus.Queued,
            TotalChunks = 7,
            DoneChunks = 0,
            EmbeddingModel = "bge-m3",
            ErrorMessage = null,
            CreatedAt = baseTime.AddMinutes(2),
            FinishedAt = null
        };

        try
        {
            await using (var db = fixture.CreateDbContext())
            {
                db.Collections.AddRange(
                    new Collection { Id = colAId, Name = colAName, OwnerId = adminId, CreatedAt = DateTimeOffset.UtcNow },
                    new Collection { Id = colBId, Name = colBName, OwnerId = adminId, CreatedAt = DateTimeOffset.UtcNow });
                db.ReindexJobs.AddRange(jobOld, jobMiddle, jobNewest);
                await db.SaveChangesAsync();
            }

            var page1Resp = await adminClient.GetAsync("/api/v1/admin/reindex-jobs?page=1&pageSize=2");
            Assert.Equal(HttpStatusCode.OK, page1Resp.StatusCode);
            var page1Json = await page1Resp.Content.ReadFromJsonAsync<JsonElement>(_jsonOptions);
            Assert.Equal(1, page1Json.GetProperty("page").GetInt32());
            Assert.Equal(2, page1Json.GetProperty("pageSize").GetInt32());
            Assert.True(page1Json.GetProperty("total").GetInt32() >= 3);

            var items1 = page1Json.GetProperty("items");
            Assert.Equal(2, items1.GetArrayLength());

            var first = items1[0];
            Assert.Equal(jobNewest.Id, first.GetProperty("id").GetGuid());
            Assert.Equal(colAId, first.GetProperty("collectionId").GetGuid());
            Assert.Equal(colAName, first.GetProperty("collectionName").GetString());
            Assert.Equal("Queued", first.GetProperty("status").GetString());
            Assert.Equal(7, first.GetProperty("totalChunks").GetInt32());
            Assert.Equal(0, first.GetProperty("doneChunks").GetInt32());
            Assert.Equal("bge-m3", first.GetProperty("embeddingModel").GetString());
            Assert.Equal(JsonValueKind.Null, first.GetProperty("finishedAt").ValueKind);
            Assert.Equal(JsonValueKind.Null, first.GetProperty("errorMessage").ValueKind);

            var second = items1[1];
            Assert.Equal(jobMiddle.Id, second.GetProperty("id").GetGuid());
            Assert.Equal(colBName, second.GetProperty("collectionName").GetString());
            Assert.Equal("Completed", second.GetProperty("status").GetString());
            Assert.Equal(5, second.GetProperty("totalChunks").GetInt32());
            Assert.Equal(5, second.GetProperty("doneChunks").GetInt32());
            Assert.NotEqual(JsonValueKind.Null, second.GetProperty("finishedAt").ValueKind);

            var page2Resp = await adminClient.GetAsync("/api/v1/admin/reindex-jobs?page=2&pageSize=2");
            Assert.Equal(HttpStatusCode.OK, page2Resp.StatusCode);
            var page2 = await page2Resp.Content.ReadFromJsonAsync<PagedResult<ReindexJobSummaryDto>>(_jsonOptions);
            Assert.NotNull(page2);
            Assert.Equal(2, page2.Page);
            Assert.Equal(2, page2.PageSize);
            Assert.Equal(jobOld.Id, page2.Items[0].Id);
            Assert.Equal(colAName, page2.Items[0].CollectionName);
            Assert.Equal("Failed", page2.Items[0].Status);
            Assert.Equal(10, page2.Items[0].TotalChunks);
            Assert.Equal(3, page2.Items[0].DoneChunks);
            Assert.Equal("Provider failed.", page2.Items[0].ErrorMessage);
            Assert.NotNull(page2.Items[0].FinishedAt);

            var clampedResp = await adminClient.GetAsync("/api/v1/admin/reindex-jobs?page=0&pageSize=500");
            Assert.Equal(HttpStatusCode.OK, clampedResp.StatusCode);
            var clamped = await clampedResp.Content.ReadFromJsonAsync<PagedResult<ReindexJobSummaryDto>>(_jsonOptions);
            Assert.NotNull(clamped);
            Assert.Equal(1, clamped.Page);
            Assert.Equal(100, clamped.PageSize);
        }
        finally
        {
            await using var cleanupDb = fixture.CreateDbContext();
            await cleanupDb.Collections.Where(c => c.Id == colAId || c.Id == colBId).ExecuteDeleteAsync();
            await cleanupDb.Users.Where(u => u.Id == adminId).ExecuteDeleteAsync();
        }
    }

    private static Document CreateSeededDocument(
        Guid id,
        Guid collectionId,
        string uploadedBy,
        DocumentStatus status,
        string? errorMessage = null) => new()
        {
            Id = id,
            CollectionId = collectionId,
            FileName = $"stats_{id:N}.pdf",
            StoragePath = $"storage/{id:N}.pdf",
            ContentType = "application/pdf",
            SizeBytes = 1024,
            ContentHash = id.ToString("N") + id.ToString("N"),
            Status = status,
            ErrorMessage = errorMessage,
            UploadedBy = uploadedBy,
            CreatedAt = DateTimeOffset.UtcNow
        };

    private static Chunk CreateSeededChunk(
        Guid documentId,
        Guid collectionId,
        int index,
        string text,
        string embeddingModel,
        float[] vector) => new()
        {
            Id = Guid.CreateVersion7(),
            DocumentId = documentId,
            CollectionId = collectionId,
            ChunkIndex = index,
            PageStart = 1,
            PageEnd = 1,
            Text = text,
            SearchText = text,
            TokenCount = 5,
            Embedding = new Vector(vector),
            EmbeddingModel = embeddingModel
        };

    private static async Task WaitForDocumentReadyAsync(HttpClient client, Guid documentId)
    {
        var deadline = DateTime.UtcNow.AddSeconds(20);
        while (DateTime.UtcNow < deadline)
        {
            var resp = await client.GetAsync($"/api/v1/documents/{documentId}");
            if (resp.IsSuccessStatusCode)
            {
                var doc = await resp.Content.ReadFromJsonAsync<DocumentDetailResponse>(_jsonOptions);
                if (doc?.Status == DocumentStatus.Ready)
                {
                    return;
                }
                if (doc?.Status == DocumentStatus.Failed)
                {
                    Assert.Fail($"Document ingestion failed unexpectedly: {doc.ErrorMessage}");
                }
            }

            await Task.Delay(100);
        }

        Assert.Fail($"Document {documentId} did not become Ready within timeout.");
    }

    private static async Task<ReindexJobStatusResponse> WaitForReindexCompletedAsync(HttpClient adminClient, Guid jobId)
    {
        var deadline = DateTime.UtcNow.AddSeconds(20);
        while (DateTime.UtcNow < deadline)
        {
            var resp = await adminClient.GetAsync($"/api/v1/admin/reindex-jobs/{jobId}");
            resp.EnsureSuccessStatusCode();
            var status = await resp.Content.ReadFromJsonAsync<ReindexJobStatusResponse>(_jsonOptions);
            Assert.NotNull(status);

            if (status.Status is "Completed" or "Failed")
            {
                return status;
            }

            await Task.Delay(100);
        }

        Assert.Fail($"Reindex job {jobId} did not complete within timeout.");
        return null!;
    }

    private sealed class BlockingPassageEmbedder : IPassageEmbedder
    {
        private volatile TaskCompletionSource<bool>? _entered;
        private volatile TaskCompletionSource<bool>? _release;

        public void ArmBlock()
        {
            _entered = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            _release = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        }

        public async Task WaitUntilEnteredAsync(TimeSpan timeout)
        {
            if (_entered == null)
            {
                return;
            }

            using var cts = new CancellationTokenSource(timeout);
            await _entered.Task.WaitAsync(cts.Token);
        }

        public void Release()
        {
            _release?.TrySetResult(true);
            _release = null;
            _entered = null;
        }

        public async Task<IReadOnlyList<float[]>> EmbedPassagesAsync(IReadOnlyList<string> passages, CancellationToken ct)
        {
            var entered = _entered;
            var release = _release;
            if (entered != null && release != null)
            {
                entered.TrySetResult(true);
                await release.Task.WaitAsync(ct);
            }

            using var generator = new FakeEmbeddingGenerator(new PersianTextNormalizer());
            var generated = await generator.GenerateAsync(passages, cancellationToken: ct);
            return generated.Select(e => e.Vector.ToArray()).ToList();
        }
    }
}
