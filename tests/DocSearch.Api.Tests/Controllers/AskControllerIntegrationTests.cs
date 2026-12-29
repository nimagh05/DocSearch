using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using DocSearch.Api.Tests.Fixtures;
using DocSearch.Application.Abstractions;
using DocSearch.Application.Models;
using DocSearch.Application.Rag;
using DocSearch.Domain;
using DocSearch.Domain.Constants;
using DocSearch.Infrastructure.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.AI;
using Microsoft.Extensions.DependencyInjection;
using Pgvector;
using Xunit;

namespace DocSearch.Api.Tests.Controllers;

[Trait("Category", "Integration")]
[Collection(ApiTestCollection.Name)]
public sealed class AskControllerIntegrationTests(ApiTestFixture fixture)
{
    private static readonly JsonSerializerOptions _jsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        Converters = { new JsonStringEnumConverter() }
    };

    private async Task SeedReadyDocumentWithChunkAsync(Guid collectionId, string text)
    {
        await using var db = fixture.CreateDbContext();

        var document = new Document
        {
            Id = Guid.CreateVersion7(),
            CollectionId = collectionId,
            FileName = "aeen-name.pdf",
            StoragePath = "test/path.pdf",
            ContentType = "application/pdf",
            SizeBytes = 1024,
            ContentHash = Guid.NewGuid().ToString("N"),
            Status = DocumentStatus.Ready,
            UploadedBy = DevDatabaseSeeder.DefaultUserId,
            PageCount = 1,
            CreatedAt = DateTimeOffset.UtcNow,
            ProcessedAt = DateTimeOffset.UtcNow
        };
        await db.Documents.AddAsync(document);

        // Generate embedding using Fake generator directly without spinning up WebApplicationFactory
        var embedder = new DocSearch.Infrastructure.Ai.Fakes.FakeEmbeddingGenerator(new DocSearch.Application.Text.PersianTextNormalizer());
        var embeddings = await embedder.GenerateAsync([text]);
        var vector = new Vector(embeddings[0].Vector.ToArray());

        var chunk = new Chunk
        {
            Id = Guid.CreateVersion7(),
            DocumentId = document.Id,
            CollectionId = collectionId,
            ChunkIndex = 0,
            PageStart = 1,
            PageEnd = 1,
            SectionTitle = "ماده ۱۲",
            Text = text,
            SearchText = text,
            TokenCount = 20,
            ArticleKeys = ["ماده 12"],
            Embedding = vector,
            EmbeddingModel = "bge-m3"
        };
        await db.Chunks.AddAsync(chunk);
        await db.SaveChangesAsync();
    }

    [Fact]
    public async Task Ask_Returns_200_With_Sources_WhenMatchFound()
    {
        var collectionId = DevDatabaseSeeder.DefaultCollectionId;
        const string text = "حداکثر تعداد واحد مجاز در هر نیم‌سال تحصیلی ۲۰ واحد است.";
        await SeedReadyDocumentWithChunkAsync(collectionId, text);

        using var factory = fixture.CreateFactory(extraConfiguration: new Dictionary<string, string?>
        {
            ["Rag:MinSimilarity"] = "0.2"
        });
        using var client = factory.CreateClient();

        var payload = new AskRequestDto(
            Question: "حداکثر واحد مجاز در هر نیم‌سال چند واحد است؟",
            CollectionIds: [collectionId],
            TopK: 5);

        var response = await client.PostAsJsonAsync("/api/v1/ask", payload);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var data = await response.Content.ReadFromJsonAsync<AskResponse>(_jsonOptions);

        Assert.NotNull(data);
        Assert.False(data.NotFound);
        Assert.False(data.Degraded);
        Assert.NotNull(data.Answer);
        Assert.NotEmpty(data.Sources);
        Assert.Equal("aeen-name.pdf", data.Sources[0].FileName);
        Assert.NotNull(data.ConversationId);
    }

    [Fact]
    public async Task Ask_Empty_Question_Returns_400_ProblemDetails()
    {
        using var factory = fixture.CreateFactory();
        using var client = factory.CreateClient();

        var payload = new AskRequestDto(
            Question: "   ",
            CollectionIds: [DevDatabaseSeeder.DefaultCollectionId]);

        var response = await client.PostAsJsonAsync("/api/v1/ask", payload);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>(_jsonOptions);
        Assert.Equal("validation.failed", problem.GetProperty("code").GetString());
    }

    [Fact]
    public async Task Ask_Question_Too_Short_Returns_400()
    {
        using var factory = fixture.CreateFactory();
        using var client = factory.CreateClient();

        var payload = new AskRequestDto(
            Question: "چ؟",
            CollectionIds: [DevDatabaseSeeder.DefaultCollectionId]);

        var response = await client.PostAsJsonAsync("/api/v1/ask", payload);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Ask_Unreadable_Collection_Returns_404()
    {
        using var factory = fixture.CreateFactory();
        using var client = factory.CreateClient();

        // Random non-existent collection
        var randomCollectionId = Guid.NewGuid();
        var payload = new AskRequestDto(
            Question: "تعداد واحد مجاز؟",
            CollectionIds: [randomCollectionId]);

        var response = await client.PostAsJsonAsync("/api/v1/ask", payload);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>(_jsonOptions);
        Assert.Equal("resource.not_found", problem.GetProperty("code").GetString());
    }

    [Fact]
    public async Task Ask_Degraded_Mode_Returns_200_With_Degraded_Flag()
    {
        var collectionId = DevDatabaseSeeder.DefaultCollectionId;
        const string text = "ضوابط دروس پیش‌نیاز در مقطع کارشناسی پیوسته.";
        await SeedReadyDocumentWithChunkAsync(collectionId, text);

        using var factory = fixture.CreateFactory(extraConfiguration: new Dictionary<string, string?>
        {
            ["Ai:Chat:Fake:Fail"] = "true",
            ["Rag:MinSimilarity"] = "0.2"
        });
        using var client = factory.CreateClient();

        var payload = new AskRequestDto(
            Question: "دروس پیش‌نیاز کارشناسی؟",
            CollectionIds: [collectionId]);

        var response = await client.PostAsJsonAsync("/api/v1/ask", payload);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var data = await response.Content.ReadFromJsonAsync<AskResponse>(_jsonOptions);

        Assert.NotNull(data);
        Assert.True(data.Degraded);
        Assert.Null(data.Answer);
        Assert.NotEmpty(data.Sources);
    }

    [Fact]
    public async Task Ask_MultiTurn_Conversation_Persists_Messages()
    {
        var collectionId = DevDatabaseSeeder.DefaultCollectionId;
        const string text = "سقف مجاز اخذ واحد تحصیلی برای دانشجویان ممتاز ۲۴ واحد است.";
        await SeedReadyDocumentWithChunkAsync(collectionId, text);

        using var factory = fixture.CreateFactory(extraConfiguration: new Dictionary<string, string?>
        {
            ["Rag:MinSimilarity"] = "0.2"
        });
        using var client = factory.CreateClient();

        // Turn 1
        var payload1 = new AskRequestDto(
            Question: "سقف مجاز واحد دانشجویان ممتاز؟",
            CollectionIds: [collectionId]);

        var resp1 = await client.PostAsJsonAsync("/api/v1/ask", payload1);
        Assert.Equal(HttpStatusCode.OK, resp1.StatusCode);
        var data1 = await resp1.Content.ReadFromJsonAsync<AskResponse>(_jsonOptions);
        Assert.NotNull(data1);
        var convId = data1.ConversationId;
        Assert.NotNull(convId);

        // Turn 2 with ConversationId
        var payload2 = new AskRequestDto(
            Question: "دانشجویان عادی چند واحد می‌توانند بردارند؟",
            CollectionIds: [collectionId],
            ConversationId: convId);

        var resp2 = await client.PostAsJsonAsync("/api/v1/ask", payload2);
        Assert.Equal(HttpStatusCode.OK, resp2.StatusCode);
        var data2 = await resp2.Content.ReadFromJsonAsync<AskResponse>(_jsonOptions);
        Assert.NotNull(data2);
        Assert.Equal(convId, data2.ConversationId);

        // Fetch messages via ConversationsController
        var msgsResp = await client.GetAsync($"/api/v1/conversations/{convId}/messages");
        Assert.Equal(HttpStatusCode.OK, msgsResp.StatusCode);
        var messages = await msgsResp.Content.ReadFromJsonAsync<List<ConversationMessageDto>>(_jsonOptions);

        Assert.NotNull(messages);
        Assert.Equal(4, messages.Count); // Turn 1 (user + assistant) + Turn 2 (user + assistant)
        Assert.Equal("user", messages[0].Role);
        Assert.Equal("assistant", messages[1].Role);
        Assert.Equal("user", messages[2].Role);
        Assert.Equal("assistant", messages[3].Role);
    }

    [Fact]
    public async Task GetConversations_Returns_UserConversations_Ordered_By_CreatedAt_Desc()
    {
        var collectionId = DevDatabaseSeeder.DefaultCollectionId;
        const string text = "مستند تست لیست گفتگوها.";
        await SeedReadyDocumentWithChunkAsync(collectionId, text);

        using var factory = fixture.CreateFactory(extraConfiguration: new Dictionary<string, string?>
        {
            ["Rag:MinSimilarity"] = "0.2"
        });
        using var client = factory.CreateClient();

        // Create 2 conversations
        await client.PostAsJsonAsync("/api/v1/ask", new AskRequestDto("گفتگوی اول تستی؟", [collectionId]));
        await client.PostAsJsonAsync("/api/v1/ask", new AskRequestDto("گفتگوی دوم تستی؟", [collectionId]));

        var response = await client.GetAsync("/api/v1/conversations?page=1&pageSize=10");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var list = await response.Content.ReadFromJsonAsync<List<ConversationSummaryDto>>(_jsonOptions);
        Assert.NotNull(list);
        Assert.True(list.Count >= 2);
        // Verify ordered by most recent (descending)
        Assert.True(list[0].CreatedAt >= list[1].CreatedAt);
    }

    [Fact]
    public async Task Ask_With_Another_Users_ConversationId_Returns_404()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = DevDatabaseSeeder.DefaultCollectionId;
        var userAId = Guid.NewGuid().ToString();

        // Create a conversation belonging to User A
        var userA = new ApplicationUser
        {
            Id = userAId,
            UserName = $"{userAId}@test.local",
            Email = $"{userAId}@test.local"
        };
        await db.Users.AddAsync(userA);

        var convA = new Conversation
        {
            Id = Guid.CreateVersion7(),
            UserId = userAId,
            Title = "User A Private Conversation",
            CreatedAt = DateTimeOffset.UtcNow
        };
        await db.Conversations.AddAsync(convA);
        await db.SaveChangesAsync();

        using var factory = fixture.CreateFactory();
        using var client = factory.CreateClient(); // Default user is DevDatabaseSeeder.DefaultUserId

        // Default user attempts to post into User A's conversation
        var payload = new AskRequestDto(
            Question: "تلاش برای دسترسی به گفتگوی کاربر دیگر؟",
            CollectionIds: [collectionId],
            ConversationId: convA.Id);

        var response = await client.PostAsJsonAsync("/api/v1/ask", payload);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>(_jsonOptions);
        Assert.Equal("resource.not_found", problem.GetProperty("code").GetString());
    }

    [Fact]
    public async Task Get_And_Delete_Another_Users_Conversation_Returns_404()
    {
        await using var db = fixture.CreateDbContext();
        var userAId = Guid.NewGuid().ToString();

        var userA = new ApplicationUser
        {
            Id = userAId,
            UserName = $"{userAId}@test.local",
            Email = $"{userAId}@test.local"
        };
        await db.Users.AddAsync(userA);

        var convA = new Conversation
        {
            Id = Guid.CreateVersion7(),
            UserId = userAId,
            Title = "User A Conversation",
            CreatedAt = DateTimeOffset.UtcNow
        };
        await db.Conversations.AddAsync(convA);
        await db.SaveChangesAsync();

        using var factory = fixture.CreateFactory();
        using var client = factory.CreateClient(); // Default user is DevDatabaseSeeder.DefaultUserId

        // GET another user's messages -> 404
        var getResp = await client.GetAsync($"/api/v1/conversations/{convA.Id}/messages");
        Assert.Equal(HttpStatusCode.NotFound, getResp.StatusCode);

        // DELETE another user's conversation -> 404
        var delResp = await client.DeleteAsync($"/api/v1/conversations/{convA.Id}");
        Assert.Equal(HttpStatusCode.NotFound, delResp.StatusCode);
    }

    [Fact]
    public async Task Admin_Accessing_Another_Users_Conversation_Returns_404()
    {
        await using var db = fixture.CreateDbContext();
        var userAId = Guid.NewGuid().ToString();

        var userA = new ApplicationUser
        {
            Id = userAId,
            UserName = $"{userAId}@test.local",
            Email = $"{userAId}@test.local"
        };
        await db.Users.AddAsync(userA);

        var convA = new Conversation
        {
            Id = Guid.CreateVersion7(),
            UserId = userAId,
            Title = "User A Private Conversation",
            CreatedAt = DateTimeOffset.UtcNow
        };
        await db.Conversations.AddAsync(convA);
        await db.SaveChangesAsync();

        var adminUserId = Guid.NewGuid().ToString();
        var adminUser = new ApplicationUser
        {
            Id = adminUserId,
            UserName = $"{adminUserId}@test.local",
            Email = $"{adminUserId}@test.local"
        };
        await db.Users.AddAsync(adminUser);
        await db.SaveChangesAsync();

        using var factory = fixture.CreateFactory(services =>
        {
            var descriptor = services.FirstOrDefault(d => d.ServiceType == typeof(ICurrentUser));
            if (descriptor != null)
            {
                services.Remove(descriptor);
            }
            services.AddScoped<ICurrentUser>(_ => new TestCurrentUser(adminUserId, $"{adminUserId}@test.local", isAdmin: true));
        });
        using var client = factory.CreateClient();

        // Admin attempting to GET another user's messages -> 404
        var getResp = await client.GetAsync($"/api/v1/conversations/{convA.Id}/messages");
        Assert.Equal(HttpStatusCode.NotFound, getResp.StatusCode);

        // Admin attempting to DELETE another user's conversation -> 404
        var delResp = await client.DeleteAsync($"/api/v1/conversations/{convA.Id}");
        Assert.Equal(HttpStatusCode.NotFound, delResp.StatusCode);
    }

    [Fact]
    public async Task Patch_Conversation_Updates_Title_For_Owner()
    {
        var collectionId = DevDatabaseSeeder.DefaultCollectionId;
        await SeedReadyDocumentWithChunkAsync(collectionId, "مستند تست تغییر نام مکالمه.");

        using var factory = fixture.CreateFactory(extraConfiguration: new Dictionary<string, string?>
        {
            ["Rag:MinSimilarity"] = "0.2"
        });
        using var client = factory.CreateClient();

        var askResp = await client.PostAsJsonAsync("/api/v1/ask", new AskRequestDto("سوال تستی تغییر نام؟", [collectionId]));
        Assert.Equal(HttpStatusCode.OK, askResp.StatusCode);
        var askData = await askResp.Content.ReadFromJsonAsync<AskResponse>(_jsonOptions);
        Assert.NotNull(askData?.ConversationId);

        var patchResp = await client.PatchAsJsonAsync(
            $"/api/v1/conversations/{askData.ConversationId}",
            new UpdateConversationRequest("  عنوان جدید مکالمه  "));
        Assert.Equal(HttpStatusCode.OK, patchResp.StatusCode);

        var updated = await patchResp.Content.ReadFromJsonAsync<ConversationSummaryDto>(_jsonOptions);
        Assert.NotNull(updated);
        Assert.Equal(askData.ConversationId, updated.Id);
        Assert.Equal("عنوان جدید مکالمه", updated.Title);

        var listResp = await client.GetAsync("/api/v1/conversations?page=1&pageSize=20");
        Assert.Equal(HttpStatusCode.OK, listResp.StatusCode);
        var list = await listResp.Content.ReadFromJsonAsync<List<ConversationSummaryDto>>(_jsonOptions);
        Assert.NotNull(list);
        Assert.Contains(list, c => c.Id == askData.ConversationId && c.Title == "عنوان جدید مکالمه");
    }

    [Fact]
    public async Task Patch_Conversation_Another_Users_Conversation_Returns_404()
    {
        await using var db = fixture.CreateDbContext();
        var userAId = Guid.NewGuid().ToString();

        var userA = new ApplicationUser
        {
            Id = userAId,
            UserName = $"{userAId}@test.local",
            Email = $"{userAId}@test.local"
        };
        await db.Users.AddAsync(userA);

        var convA = new Conversation
        {
            Id = Guid.CreateVersion7(),
            UserId = userAId,
            Title = "User A Conversation",
            CreatedAt = DateTimeOffset.UtcNow
        };
        await db.Conversations.AddAsync(convA);
        await db.SaveChangesAsync();

        using var factory = fixture.CreateFactory();
        using var client = factory.CreateClient();

        var patchResp = await client.PatchAsJsonAsync(
            $"/api/v1/conversations/{convA.Id}",
            new UpdateConversationRequest("New Title"));
        Assert.Equal(HttpStatusCode.NotFound, patchResp.StatusCode);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")]
    public async Task Patch_Conversation_Invalid_Title_Returns_400(string invalidTitle)
    {
        await using var db = fixture.CreateDbContext();
        var conv = new Conversation
        {
            Id = Guid.CreateVersion7(),
            UserId = DevDatabaseSeeder.DefaultUserId,
            Title = "Original Title",
            CreatedAt = DateTimeOffset.UtcNow
        };
        await db.Conversations.AddAsync(conv);
        await db.SaveChangesAsync();

        using var factory = fixture.CreateFactory();
        using var client = factory.CreateClient();

        var patchResp = await client.PatchAsJsonAsync(
            $"/api/v1/conversations/{conv.Id}",
            new UpdateConversationRequest(invalidTitle));
        Assert.Equal(HttpStatusCode.BadRequest, patchResp.StatusCode);

        var problem = await patchResp.Content.ReadFromJsonAsync<JsonElement>(_jsonOptions);
        Assert.Equal("validation.failed", problem.GetProperty("code").GetString());
    }

    [Fact]
    public async Task Ask_MultiTurn_ContextualizesQueryAndPersistsOriginalQuestion()
    {
        var collectionId = Guid.NewGuid();
        await using (var db = fixture.CreateDbContext())
        {
            await db.Collections.AddAsync(new Collection
            {
                Id = collectionId,
                Name = "Multi-turn RAG Test",
                OwnerId = DevDatabaseSeeder.DefaultUserId,
                CreatedAt = DateTimeOffset.UtcNow
            });
            await db.CollectionMembers.AddAsync(new CollectionMember
            {
                CollectionId = collectionId,
                UserId = DevDatabaseSeeder.DefaultUserId,
                Role = CollectionRole.Owner
            });
            await db.SaveChangesAsync();
        }

        await SeedReadyDocumentWithChunkAsync(collectionId, "حداقل معدل مشروطی در مقطع کارشناسی ارشد ۱۴ است.");

        var recordingClient = new MultiTurnTestChatClient(
            rewrittenQuery: "حداقل معدل مشروطی در مقطع کارشناسی ارشد چقدر است؟",
            answerText: "حداقل معدل مشروطی کارشناسی ارشد ۱۴ است [1].");

        using var factory = fixture.CreateFactory(
            configureServices: services =>
            {
                var existing = services.FirstOrDefault(d => d.ServiceType == typeof(IChatClient));
                if (existing != null)
                {
                    services.Remove(existing);
                }

                services.AddSingleton<IChatClient>(recordingClient);
            },
            extraConfiguration: new Dictionary<string, string?>
            {
                ["Rag:MinSimilarity"] = "0.0"
            });

        using var client = factory.CreateClient();

        // Turn 1 (single-turn: no rewrite call)
        var resp1 = await client.PostAsJsonAsync(
            "/api/v1/ask",
            new AskRequestDto("حداقل معدل مشروطی کارشناسی چقدر است؟", [collectionId]));
        Assert.Equal(HttpStatusCode.OK, resp1.StatusCode);
        var data1 = await resp1.Content.ReadFromJsonAsync<AskResponse>(_jsonOptions);
        Assert.NotNull(data1?.ConversationId);
        Assert.Single(recordingClient.UserPrompts);

        // Turn 2 (multi-turn: rewrite + history in answer prompt)
        const string followUp = "برای ارشد چطور؟";
        var resp2 = await client.PostAsJsonAsync(
            "/api/v1/ask",
            new AskRequestDto(followUp, [collectionId], ConversationId: data1.ConversationId));
        Assert.Equal(HttpStatusCode.OK, resp2.StatusCode);
        var data2 = await resp2.Content.ReadFromJsonAsync<AskResponse>(_jsonOptions);
        Assert.NotNull(data2);
        Assert.Equal(data1.ConversationId, data2.ConversationId);
        Assert.False(data2.NotFound);
        Assert.False(data2.Degraded);

        Assert.Equal(3, recordingClient.UserPrompts.Count);
        Assert.Contains("CONVERSATION_HISTORY:", recordingClient.UserPrompts[1]);
        Assert.Contains("FOLLOW_UP_QUESTION: برای ارشد چطور؟", recordingClient.UserPrompts[1]);
        Assert.Contains("CONVERSATION_HISTORY", recordingClient.UserPrompts[2]);
        Assert.Contains("QUESTION: برای ارشد چطور؟", recordingClient.UserPrompts[2]);

        var msgsResp = await client.GetAsync($"/api/v1/conversations/{data1.ConversationId}/messages");
        Assert.Equal(HttpStatusCode.OK, msgsResp.StatusCode);
        var messages = await msgsResp.Content.ReadFromJsonAsync<List<ConversationMessageDto>>(_jsonOptions);
        Assert.NotNull(messages);
        Assert.Equal(4, messages.Count);
        Assert.Equal(followUp, messages[2].Content);
    }

    [Fact]
    public async Task AskStream_Returns_200_TextEventStream_WithMetaDeltaAndDone()
    {
        var collectionId = DevDatabaseSeeder.DefaultCollectionId;
        const string text = "حداکثر تعداد واحد مجاز در هر نیم‌سال تحصیلی ۲۰ واحد است.";
        await SeedReadyDocumentWithChunkAsync(collectionId, text);

        var streamingClient = new MultiChunkStreamingChatClient(
            chunks: ["حداکثر واحد ", "در هر نیم‌سال ", "۲۰ واحد است [1]."]);

        using var factory = fixture.CreateFactory(
            configureServices: services => ReplaceService<IChatClient>(services, streamingClient),
            extraConfiguration: new Dictionary<string, string?>
            {
                ["Rag:MinSimilarity"] = "0.2"
            });
        using var client = factory.CreateClient();

        using var response = await client.PostAsJsonAsync(
            "/api/v1/ask/stream",
            new AskRequestDto("حداکثر واحد مجاز؟", [collectionId], TopK: 5));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/event-stream", response.Content.Headers.ContentType?.MediaType);
        Assert.Equal("utf-8", response.Content.Headers.ContentType?.CharSet, ignoreCase: true);
        Assert.Contains("no-cache", response.Headers.CacheControl?.ToString() ?? string.Empty);
        Assert.True(response.Headers.TryGetValues("X-Accel-Buffering", out var bufferingValues));
        Assert.Equal("no", bufferingValues.First());
        Assert.Empty(response.Content.Headers.ContentEncoding);

        var rawBody = await response.Content.ReadAsStringAsync();
        Assert.Contains("حداکثر واحد ", rawBody); // Unescaped UTF-8 Persian via UnsafeRelaxedJsonEscaping

        var events = ParseSseEvents(rawBody);
        Assert.Equal("meta", events[0].Event);
        Assert.Equal("done", events[^1].Event);

        var deltas = events.Where(e => e.Event == "delta")
            .Select(e => e.Data.GetProperty("text").GetString())
            .ToList();
        Assert.Equal(["حداکثر واحد ", "در هر نیم‌سال ", "۲۰ واحد است [1]."], deltas);

        var metaConvId = events[0].Data.GetProperty("conversationId").GetGuid();
        Assert.True(events[0].Data.GetProperty("sources").GetArrayLength() >= 1);

        var done = events[^1].Data;
        Assert.Equal(metaConvId, done.GetProperty("conversationId").GetGuid());
        Assert.False(done.GetProperty("notFound").GetBoolean());
        Assert.False(done.GetProperty("degraded").GetBoolean());
        Assert.Equal("حداکثر واحد در هر نیم‌سال ۲۰ واحد است [1].", done.GetProperty("answer").GetString());
        Assert.True(done.GetProperty("embedRetrieveMs").GetInt64() >= 0);
        Assert.True(done.GetProperty("llmMs").GetInt64() >= 0);
        Assert.Equal(1, done.GetProperty("sources").GetArrayLength());

        var msgsResp = await client.GetAsync($"/api/v1/conversations/{metaConvId}/messages");
        Assert.Equal(HttpStatusCode.OK, msgsResp.StatusCode);
        var messages = await msgsResp.Content.ReadFromJsonAsync<List<ConversationMessageDto>>(_jsonOptions);
        Assert.NotNull(messages);
        Assert.Equal(2, messages.Count);
        Assert.Equal("حداکثر واحد در هر نیم‌سال ۲۰ واحد است [1].", messages[1].Content);
    }

    [Fact]
    public async Task AskStream_MultiTurn_ContextualizesQueryAndPersistsOriginalQuestion()
    {
        var collectionId = Guid.NewGuid();
        await using (var db = fixture.CreateDbContext())
        {
            await db.Collections.AddAsync(new Collection
            {
                Id = collectionId,
                Name = "Multi-turn Stream Test",
                OwnerId = DevDatabaseSeeder.DefaultUserId,
                CreatedAt = DateTimeOffset.UtcNow
            });
            await db.CollectionMembers.AddAsync(new CollectionMember
            {
                CollectionId = collectionId,
                UserId = DevDatabaseSeeder.DefaultUserId,
                Role = CollectionRole.Owner
            });
            await db.SaveChangesAsync();
        }

        await SeedReadyDocumentWithChunkAsync(collectionId, "حداقل معدل مشروطی در مقطع کارشناسی ارشد ۱۴ است.");

        var recordingClient = new MultiTurnTestChatClient(
            rewrittenQuery: "حداقل معدل مشروطی در مقطع کارشناسی ارشد چقدر است؟",
            answerText: "حداقل معدل مشروطی کارشناسی ارشد ۱۴ است [1].");

        using var factory = fixture.CreateFactory(
            configureServices: services => ReplaceService<IChatClient>(services, recordingClient),
            extraConfiguration: new Dictionary<string, string?>
            {
                ["Rag:MinSimilarity"] = "0.0"
            });
        using var client = factory.CreateClient();

        using var resp1 = await client.PostAsJsonAsync(
            "/api/v1/ask/stream",
            new AskRequestDto("حداقل معدل مشروطی کارشناسی چقدر است؟", [collectionId]));
        Assert.Equal(HttpStatusCode.OK, resp1.StatusCode);
        var events1 = ParseSseEvents(await resp1.Content.ReadAsStringAsync());
        var convId = events1[^1].Data.GetProperty("conversationId").GetGuid();

        const string followUp = "برای ارشد چطور؟";
        using var resp2 = await client.PostAsJsonAsync(
            "/api/v1/ask/stream",
            new AskRequestDto(followUp, [collectionId], ConversationId: convId));
        Assert.Equal(HttpStatusCode.OK, resp2.StatusCode);
        var events2 = ParseSseEvents(await resp2.Content.ReadAsStringAsync());
        Assert.Equal("meta", events2[0].Event);
        Assert.Equal("done", events2[^1].Event);
        Assert.Equal(convId, events2[^1].Data.GetProperty("conversationId").GetGuid());
        Assert.False(events2[^1].Data.GetProperty("notFound").GetBoolean());

        Assert.Equal(3, recordingClient.UserPrompts.Count);
        Assert.Contains("CONVERSATION_HISTORY:", recordingClient.UserPrompts[1]);
        Assert.Contains("FOLLOW_UP_QUESTION: برای ارشد چطور؟", recordingClient.UserPrompts[1]);
        Assert.Contains("CONVERSATION_HISTORY", recordingClient.UserPrompts[2]);
        Assert.Contains("QUESTION: برای ارشد چطور؟", recordingClient.UserPrompts[2]);

        var msgsResp = await client.GetAsync($"/api/v1/conversations/{convId}/messages");
        var messages = await msgsResp.Content.ReadFromJsonAsync<List<ConversationMessageDto>>(_jsonOptions);
        Assert.NotNull(messages);
        Assert.Equal(4, messages.Count);
        Assert.Equal(followUp, messages[2].Content);
    }

    [Fact]
    public async Task AskStream_EmptyQuestion_Returns_400_ProblemDetails()
    {
        using var factory = fixture.CreateFactory();
        using var client = factory.CreateClient();

        using var response = await client.PostAsJsonAsync(
            "/api/v1/ask/stream",
            new AskRequestDto("   ", [DevDatabaseSeeder.DefaultCollectionId]));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>(_jsonOptions);
        Assert.Equal("validation.failed", problem.GetProperty("code").GetString());
    }

    [Fact]
    public async Task AskStream_UnreadableCollection_Returns_404_ProblemDetails()
    {
        using var factory = fixture.CreateFactory();
        using var client = factory.CreateClient();

        using var response = await client.PostAsJsonAsync(
            "/api/v1/ask/stream",
            new AskRequestDto("تعداد واحد مجاز؟", [Guid.NewGuid()]));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>(_jsonOptions);
        Assert.Equal("resource.not_found", problem.GetProperty("code").GetString());
    }

    [Fact]
    public async Task AskStream_AnotherUsersConversationId_Returns_404_ProblemDetails()
    {
        await using var db = fixture.CreateDbContext();
        var userAId = Guid.NewGuid().ToString();
        await db.Users.AddAsync(new ApplicationUser
        {
            Id = userAId,
            UserName = $"{userAId}@stream-acl.local",
            Email = $"{userAId}@stream-acl.local"
        });
        var convA = new Conversation
        {
            Id = Guid.CreateVersion7(),
            UserId = userAId,
            Title = "User A Stream Conversation",
            CreatedAt = DateTimeOffset.UtcNow
        };
        await db.Conversations.AddAsync(convA);
        await db.SaveChangesAsync();

        using var factory = fixture.CreateFactory();
        using var client = factory.CreateClient();

        using var response = await client.PostAsJsonAsync(
            "/api/v1/ask/stream",
            new AskRequestDto("سوال غیرمجاز؟", [DevDatabaseSeeder.DefaultCollectionId], ConversationId: convA.Id));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task AskStream_Unauthorized_Returns_401_ProblemDetails()
    {
        using var factory = fixture.CreateFactory();
        using var client = factory.CreateAnonymousClient();

        using var response = await client.PostAsJsonAsync(
            "/api/v1/ask/stream",
            new AskRequestDto("تعداد واحد مجاز؟", [DevDatabaseSeeder.DefaultCollectionId]));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task AskStream_DegradedMode_StreamsMetaAndDoneDegraded()
    {
        var collectionId = DevDatabaseSeeder.DefaultCollectionId;
        await SeedReadyDocumentWithChunkAsync(collectionId, "ضوابط دروس پیش‌نیاز در مقطع کارشناسی پیوسته.");

        using var factory = fixture.CreateFactory(extraConfiguration: new Dictionary<string, string?>
        {
            ["Ai:Chat:Fake:Fail"] = "true",
            ["Rag:MinSimilarity"] = "0.2"
        });
        using var client = factory.CreateClient();

        using var response = await client.PostAsJsonAsync(
            "/api/v1/ask/stream",
            new AskRequestDto("دروس پیش‌نیاز کارشناسی؟", [collectionId]));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/event-stream", response.Content.Headers.ContentType?.MediaType);

        var events = ParseSseEvents(await response.Content.ReadAsStringAsync());
        Assert.Equal("meta", events[0].Event);
        Assert.DoesNotContain(events, e => e.Event == "delta");
        Assert.Equal("done", events[^1].Event);

        var done = events[^1].Data;
        Assert.True(done.GetProperty("degraded").GetBoolean());
        Assert.False(done.GetProperty("notFound").GetBoolean());
        Assert.Equal(JsonValueKind.Null, done.GetProperty("answer").ValueKind);
        Assert.True(done.GetProperty("sources").GetArrayLength() >= 1);
    }

    [Fact]
    public async Task AskStream_UnexpectedExceptionAfterStreamStart_EmitsSafeErrorEvent()
    {
        using var factory = fixture.CreateFactory(
            configureServices: services =>
            {
                var existing = services.FirstOrDefault(d => d.ServiceType == typeof(IRagService));
                if (existing != null)
                {
                    services.Remove(existing);
                }

                services.AddScoped<IRagService, PostStartThrowingRagService>();
            });
        using var client = factory.CreateClient();

        using var response = await client.PostAsJsonAsync(
            "/api/v1/ask/stream",
            new AskRequestDto("سوال با خطای غیرمنتظره؟", [DevDatabaseSeeder.DefaultCollectionId]));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/event-stream", response.Content.Headers.ContentType?.MediaType);

        var rawBody = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain("SENSITIVE_INTERNAL_SECRET", rawBody);

        var events = ParseSseEvents(rawBody);
        Assert.Equal("meta", events[0].Event);
        Assert.Equal("error", events[^1].Event);
        Assert.Equal("server.error", events[^1].Data.GetProperty("code").GetString());
        Assert.Equal("An unexpected error occurred while streaming the response.", events[^1].Data.GetProperty("detail").GetString());
    }

    private static void ReplaceService<TService>(IServiceCollection services, TService instance)
        where TService : class
    {
        var existing = services.FirstOrDefault(d => d.ServiceType == typeof(TService));
        if (existing != null)
        {
            services.Remove(existing);
        }

        services.AddSingleton(instance);
    }

    private static List<(string Event, JsonElement Data)> ParseSseEvents(string rawSse)
    {
        var events = new List<(string Event, JsonElement Data)>();
        var blocks = rawSse.Split(["\n\n", "\r\n\r\n"], StringSplitOptions.RemoveEmptyEntries);

        foreach (var block in blocks)
        {
            string? eventName = null;
            string? dataLine = null;

            foreach (var line in block.Split(["\r\n", "\n"], StringSplitOptions.None))
            {
                if (line.StartsWith("event: ", StringComparison.Ordinal))
                {
                    eventName = line["event: ".Length..];
                }
                else if (line.StartsWith("data: ", StringComparison.Ordinal))
                {
                    dataLine = line["data: ".Length..];
                }
            }

            if (eventName is not null && dataLine is not null)
            {
                using var doc = JsonDocument.Parse(dataLine);
                events.Add((eventName, doc.RootElement.Clone()));
            }
        }

        return events;
    }

    private sealed class MultiChunkStreamingChatClient(IReadOnlyList<string> chunks) : IChatClient
    {
        public ChatClientMetadata Metadata => new(nameof(MultiChunkStreamingChatClient));

        public Task<ChatResponse> GetResponseAsync(
            IEnumerable<ChatMessage> messages,
            ChatOptions? options = null,
            CancellationToken cancellationToken = default)
            => Task.FromResult(new ChatResponse(new ChatMessage(ChatRole.Assistant, string.Concat(chunks))));

        public async IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(
            IEnumerable<ChatMessage> messages,
            ChatOptions? options = null,
            [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken cancellationToken = default)
        {
            foreach (var chunk in chunks)
            {
                await Task.Yield();
                cancellationToken.ThrowIfCancellationRequested();
                yield return new ChatResponseUpdate { Role = ChatRole.Assistant, Contents = [new TextContent(chunk)] };
            }
        }

        public object? GetService(Type serviceType, object? serviceKey = null)
            => serviceKey == null && serviceType.IsInstanceOfType(this) ? this : null;

        public void Dispose()
        {
        }
    }

    private sealed class PostStartThrowingRagService : IRagService
    {
        public Task<AnswerResult> AskAsync(AskRequest request, CancellationToken ct)
            => throw new InvalidOperationException("Not used");

        public async IAsyncEnumerable<AskStreamEvent> AskStreamAsync(
            AskRequest request,
            [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct)
        {
            await Task.Yield();
            yield return new AskStreamMetaEvent(Guid.CreateVersion7(), []);
            await Task.Yield();
            throw new InvalidOperationException("SENSITIVE_INTERNAL_SECRET database path failure");
        }
    }

    private sealed class MultiTurnTestChatClient(string rewrittenQuery, string answerText) : IChatClient
    {
        public List<string> UserPrompts { get; } = [];
        public ChatClientMetadata Metadata => new(nameof(MultiTurnTestChatClient));

        public Task<ChatResponse> GetResponseAsync(
            IEnumerable<ChatMessage> messages,
            ChatOptions? options = null,
            CancellationToken cancellationToken = default)
        {
            var userText = messages.LastOrDefault(m => m.Role == ChatRole.User)?.Text ?? string.Empty;
            UserPrompts.Add(userText);

            var reply = userText.Contains("FOLLOW_UP_QUESTION:", StringComparison.Ordinal)
                ? rewrittenQuery
                : answerText;

            return Task.FromResult(new ChatResponse(new ChatMessage(ChatRole.Assistant, reply)));
        }

        public async IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(
            IEnumerable<ChatMessage> messages,
            ChatOptions? options = null,
            [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken cancellationToken = default)
        {
            var response = await GetResponseAsync(messages, options, cancellationToken).ConfigureAwait(false);
            yield return new ChatResponseUpdate { Role = ChatRole.Assistant, Contents = [new TextContent(response.Text)] };
        }

        public object? GetService(Type serviceType, object? serviceKey = null)
        {
            return serviceKey == null && serviceType.IsInstanceOfType(this) ? this : null;
        }

        public void Dispose()
        {
        }
    }
}
