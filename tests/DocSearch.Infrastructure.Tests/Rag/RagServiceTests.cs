using System.ClientModel;
using System.Net.Sockets;
using DocSearch.Application.Abstractions;
using DocSearch.Application.Chunking;
using DocSearch.Application.Options;
using DocSearch.Application.Prompts;
using DocSearch.Application.Rag;
using DocSearch.Application.Text;
using DocSearch.Domain;
using DocSearch.Infrastructure.Ai.Fakes;
using DocSearch.Infrastructure.Identity;
using DocSearch.Infrastructure.Persistence;
using DocSearch.Infrastructure.Rag;
using DocSearch.Infrastructure.Tests.Fixtures;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.AI;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace DocSearch.Infrastructure.Tests.Rag;

[Trait("Category", "Integration")]
[Collection(PostgresCollection.Name)]
public sealed class RagServiceTests(PostgresFixture fixture)
{
    private readonly IOptions<RagOptions> _ragOptions = Microsoft.Extensions.Options.Options.Create(new RagOptions
    {
        TopK = 5,
        CandidateK = 10,
        MinSimilarity = 0.55,
        MaxContextTokens = 4000,
        PromptVersion = "v1",
        ReturnSourcesWhenNotFound = false
    });

    private readonly IOptions<AiOptions> _aiOptions = Microsoft.Extensions.Options.Options.Create(new AiOptions
    {
        Chat = new AiChatOptions
        {
            TimeoutSeconds = 60,
            Temperature = 0.1,
            MaxOutputTokens = 800
        }
    });

    private readonly ITextNormalizer _normalizer = new PersianTextNormalizer();

    private static PromptBuilder CreatePromptBuilder()
    {
        var chunkingOpts = Microsoft.Extensions.Options.Options.Create(new ChunkingOptions());
        return new PromptBuilder(new HeuristicTokenCounter(chunkingOpts));
    }

    [Fact]
    public async Task Normal_Answer_Has_Valid_Sources()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();
        var docId = Guid.NewGuid();

        var chunk = new ScoredChunk(
            ChunkId: Guid.NewGuid(),
            DocumentId: docId,
            FileName: "test.pdf",
            PageStart: 1,
            PageEnd: 1,
            SectionTitle: "ماده ۱",
            Text: "حداکثر واحد ۲۰ است.",
            VectorScore: 0.85,
            FtsScore: null,
            FusedScore: 0.85);

        var retriever = new StubRetriever(new RetrievalResult([chunk], BestVectorScore: 0.85, HasFtsHit: false));
        var accessService = new StubAccessService([collectionId]);
        var chatClient = new FakeChatClient();
        var promptBuilder = CreatePromptBuilder();
        var citationParser = new CitationParser();

        var service = new RagService(
            accessService,
            retriever,
            promptBuilder,
            citationParser,
            chatClient,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var request = new AskRequest("user1", "تعداد واحد؟", [collectionId], ConversationId: null, TopK: 5);
        var result = await service.AskAsync(request, CancellationToken.None);

        Assert.False(result.NotFound);
        Assert.False(result.Degraded);
        Assert.NotNull(result.Answer);
        Assert.Contains("[1]", result.Answer);
        Assert.Single(result.Sources);
        Assert.Equal(1, result.Sources[0].Index);
        Assert.Equal("test.pdf", result.Sources[0].FileName);
        Assert.NotNull(result.ConversationId);
    }

    [Fact]
    public async Task Below_Threshold_Returns_NotFound_Without_Calling_LLM()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();

        var chunk = new ScoredChunk(
            ChunkId: Guid.NewGuid(),
            DocumentId: Guid.NewGuid(),
            FileName: "test.pdf",
            PageStart: 1,
            PageEnd: 1,
            SectionTitle: "ماده ۱",
            Text: "متن نامربوط",
            VectorScore: 0.35, // Below 0.55 threshold
            FtsScore: null,
            FusedScore: 0.35);

        var retriever = new StubRetriever(new RetrievalResult([chunk], BestVectorScore: 0.35, HasFtsHit: false));
        var accessService = new StubAccessService([collectionId]);
        var mockChat = new CallCountingChatClient("پاسخ نباید تولید شود.");
        var promptBuilder = CreatePromptBuilder();
        var citationParser = new CitationParser();

        var service = new RagService(
            accessService,
            retriever,
            promptBuilder,
            citationParser,
            mockChat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var request = new AskRequest("user1", "آب و هوا چطور است؟", [collectionId], ConversationId: null, TopK: 5);
        var result = await service.AskAsync(request, CancellationToken.None);

        Assert.True(result.NotFound);
        Assert.False(result.Degraded);
        Assert.Equal(RagConstants.PersianRefusalSentence, result.Answer);
        Assert.Empty(result.Sources);
        Assert.Equal(0, mockChat.CallCount); // Verified: LLM was not called!
    }

    [Fact]
    public async Task Zero_Chunks_Returns_NotFound_Without_Calling_LLM()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();

        var retriever = new StubRetriever(new RetrievalResult([], BestVectorScore: 0.0, HasFtsHit: false));
        var accessService = new StubAccessService([collectionId]);
        var mockChat = new CallCountingChatClient("پاسخ");
        var promptBuilder = CreatePromptBuilder();
        var citationParser = new CitationParser();

        var service = new RagService(
            accessService,
            retriever,
            promptBuilder,
            citationParser,
            mockChat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var request = new AskRequest("user1", "سوال بدون چانک؟", [collectionId], ConversationId: null, TopK: 5);
        var result = await service.AskAsync(request, CancellationToken.None);

        Assert.True(result.NotFound);
        Assert.False(result.Degraded);
        Assert.Equal(RagConstants.PersianRefusalSentence, result.Answer);
        Assert.Equal(0, mockChat.CallCount);
    }

    [Fact]
    public async Task LLM_Outage_Returns_Degraded_With_Sources()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();

        var chunk = new ScoredChunk(
            ChunkId: Guid.NewGuid(),
            DocumentId: Guid.NewGuid(),
            FileName: "rules.pdf",
            PageStart: 5,
            PageEnd: 5,
            SectionTitle: "ماده ۵",
            Text: "شرایط انصراف از تحصیل",
            VectorScore: 0.82,
            FtsScore: null,
            FusedScore: 0.82);

        var retriever = new StubRetriever(new RetrievalResult([chunk], BestVectorScore: 0.82, HasFtsHit: false));
        var accessService = new StubAccessService([collectionId]);
        var failingChat = new FakeChatClient(fail: true);
        var promptBuilder = CreatePromptBuilder();
        var citationParser = new CitationParser();

        var service = new RagService(
            accessService,
            retriever,
            promptBuilder,
            citationParser,
            failingChat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var request = new AskRequest("user1", "شرایط انصراف؟", [collectionId], ConversationId: null, TopK: 5);
        var result = await service.AskAsync(request, CancellationToken.None);

        Assert.True(result.Degraded);
        Assert.False(result.NotFound);
        Assert.Null(result.Answer);
        Assert.Single(result.Sources);
        Assert.Equal("rules.pdf", result.Sources[0].FileName);
    }

    [Fact]
    public async Task Refusal_Sentence_Sets_NotFound()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();

        var chunk = new ScoredChunk(
            ChunkId: Guid.NewGuid(),
            DocumentId: Guid.NewGuid(),
            FileName: "test.pdf",
            PageStart: 1,
            PageEnd: 1,
            SectionTitle: null,
            Text: "برخی اطلاعات کلی",
            VectorScore: 0.70,
            FtsScore: null,
            FusedScore: 0.70);

        var retriever = new StubRetriever(new RetrievalResult([chunk], BestVectorScore: 0.70, HasFtsHit: false));
        var accessService = new StubAccessService([collectionId]);
        var refusingChat = new CallCountingChatClient("«در اسناد موجود پاسخی برای این پرسش پیدا نشد.»");
        var promptBuilder = CreatePromptBuilder();
        var citationParser = new CitationParser();

        var service = new RagService(
            accessService,
            retriever,
            promptBuilder,
            citationParser,
            refusingChat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var request = new AskRequest("user1", "سوال ناشناخته؟", [collectionId], ConversationId: null, TopK: 5);
        var result = await service.AskAsync(request, CancellationToken.None);

        Assert.True(result.NotFound);
        Assert.Equal(RagConstants.PersianRefusalSentence, result.Answer);
        Assert.Empty(result.Sources);
    }

    [Fact]
    public async Task Refusal_Without_Guillemets_Sets_NotFound()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();

        var chunk = new ScoredChunk(
            ChunkId: Guid.NewGuid(),
            DocumentId: Guid.NewGuid(),
            FileName: "test.pdf",
            PageStart: 1,
            PageEnd: 1,
            SectionTitle: null,
            Text: "برخی اطلاعات کلی",
            VectorScore: 0.70,
            FtsScore: null,
            FusedScore: 0.70);

        var retriever = new StubRetriever(new RetrievalResult([chunk], BestVectorScore: 0.70, HasFtsHit: false));
        var accessService = new StubAccessService([collectionId]);
        var refusingChat = new CallCountingChatClient("در اسناد موجود پاسخی برای این پرسش پیدا نشد.");
        var promptBuilder = CreatePromptBuilder();
        var citationParser = new CitationParser();

        var service = new RagService(
            accessService,
            retriever,
            promptBuilder,
            citationParser,
            refusingChat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var request = new AskRequest("user1", "سوال ناشناخته؟", [collectionId], ConversationId: null, TopK: 5);
        var result = await service.AskAsync(request, CancellationToken.None);

        Assert.True(result.NotFound);
        Assert.Equal(RagConstants.PersianRefusalSentence, result.Answer);
        Assert.Empty(result.Sources);
    }

    [Fact]
    public async Task Refusal_With_Citation_Tag_And_No_Guillemets_Sets_NotFound()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();

        var chunk = new ScoredChunk(
            ChunkId: Guid.NewGuid(),
            DocumentId: Guid.NewGuid(),
            FileName: "test.pdf",
            PageStart: 1,
            PageEnd: 1,
            SectionTitle: null,
            Text: "برخی اطلاعات کلی",
            VectorScore: 0.70,
            FtsScore: null,
            FusedScore: 0.70);

        var retriever = new StubRetriever(new RetrievalResult([chunk], BestVectorScore: 0.70, HasFtsHit: false));
        var accessService = new StubAccessService([collectionId]);
        var refusingChat = new CallCountingChatClient("در اسناد موجود پاسخی برای این پرسش پیدا نشد [1].");
        var promptBuilder = CreatePromptBuilder();
        var citationParser = new CitationParser();

        var service = new RagService(
            accessService,
            retriever,
            promptBuilder,
            citationParser,
            refusingChat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var request = new AskRequest("user1", "سوال ناشناخته؟", [collectionId], ConversationId: null, TopK: 5);
        var result = await service.AskAsync(request, CancellationToken.None);

        Assert.True(result.NotFound);
        Assert.Equal(RagConstants.PersianRefusalSentence, result.Answer);
        Assert.Empty(result.Sources);
    }

    [Fact]
    public async Task Answer_Without_Citations_Falls_Back_To_All_Sources()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();

        var chunk = new ScoredChunk(
            ChunkId: Guid.NewGuid(),
            DocumentId: Guid.NewGuid(),
            FileName: "doc.pdf",
            PageStart: 2,
            PageEnd: 2,
            SectionTitle: "بخش ۱",
            Text: "پاسخ سوال در این متن وجود دارد اما مدل نقل قول درج نکرده است.",
            VectorScore: 0.88,
            FtsScore: null,
            FusedScore: 0.88);

        var retriever = new StubRetriever(new RetrievalResult([chunk], BestVectorScore: 0.88, HasFtsHit: false));
        var accessService = new StubAccessService([collectionId]);
        var chatWithoutCitations = new CallCountingChatClient("پاسخ کامل به سوال شما داده شد.");
        var promptBuilder = CreatePromptBuilder();
        var citationParser = new CitationParser();

        var service = new RagService(
            accessService,
            retriever,
            promptBuilder,
            citationParser,
            chatWithoutCitations,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var request = new AskRequest("user1", "سوال؟", [collectionId], ConversationId: null, TopK: 5);
        var result = await service.AskAsync(request, CancellationToken.None);

        Assert.False(result.NotFound);
        Assert.Equal("پاسخ کامل به سوال شما داده شد.", result.Answer);
        Assert.Single(result.Sources);
        Assert.Equal("doc.pdf", result.Sources[0].FileName);
    }

    [Fact]
    public async Task Invalid_Citation_Is_Stripped()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();

        var chunk = new ScoredChunk(
            ChunkId: Guid.NewGuid(),
            DocumentId: Guid.NewGuid(),
            FileName: "doc.pdf",
            PageStart: 1,
            PageEnd: 1,
            SectionTitle: null,
            Text: "متن مستند اول",
            VectorScore: 0.80,
            FtsScore: null,
            FusedScore: 0.80);

        var retriever = new StubRetriever(new RetrievalResult([chunk], BestVectorScore: 0.80, HasFtsHit: false));
        var accessService = new StubAccessService([collectionId]);
        var chatWithHallucinatedCite = new CallCountingChatClient("طبق آمار [1] و منبع توهمی [99] صحیح است.");
        var promptBuilder = CreatePromptBuilder();
        var citationParser = new CitationParser();

        var service = new RagService(
            accessService,
            retriever,
            promptBuilder,
            citationParser,
            chatWithHallucinatedCite,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var request = new AskRequest("user1", "سوال؟", [collectionId], ConversationId: null, TopK: 5);
        var result = await service.AskAsync(request, CancellationToken.None);

        Assert.Equal("طبق آمار [1] و منبع توهمی صحیح است.", result.Answer);
        Assert.Single(result.Sources);
        Assert.Equal(1, result.Sources[0].Index);
        Assert.DoesNotContain("99", result.Answer);
    }

    [Fact]
    public async Task Conversation_Is_Persisted()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();
        var userId = Guid.NewGuid().ToString();

        var user = new ApplicationUser
        {
            Id = userId,
            UserName = "test@persisted.local",
            Email = "test@persisted.local"
        };
        await db.Users.AddAsync(user);
        await db.SaveChangesAsync();

        var chunk = new ScoredChunk(
            ChunkId: Guid.NewGuid(),
            DocumentId: Guid.NewGuid(),
            FileName: "doc.pdf",
            PageStart: 1,
            PageEnd: 1,
            SectionTitle: null,
            Text: "متن مستند",
            VectorScore: 0.80,
            FtsScore: null,
            FusedScore: 0.80);

        var retriever = new StubRetriever(new RetrievalResult([chunk], BestVectorScore: 0.80, HasFtsHit: false));
        var accessService = new StubAccessService([collectionId]);
        var chat = new FakeChatClient();
        var promptBuilder = CreatePromptBuilder();
        var citationParser = new CitationParser();

        var service = new RagService(
            accessService,
            retriever,
            promptBuilder,
            citationParser,
            chat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var request = new AskRequest(userId, "سوال ذخیره‌سازی سابقه چت؟", [collectionId], ConversationId: null, TopK: 5);
        var result = await service.AskAsync(request, CancellationToken.None);

        Assert.NotNull(result.ConversationId);

        var savedConv = await db.Conversations
            .Include(c => c.Messages)
            .FirstOrDefaultAsync(c => c.Id == result.ConversationId.Value);

        Assert.NotNull(savedConv);
        Assert.Equal(userId, savedConv.UserId);
        Assert.Equal(2, savedConv.Messages.Count); // User message + Assistant message
        Assert.Contains(savedConv.Messages, m => m.Role == MessageRole.User && m.Content == request.Question);
        Assert.Contains(savedConv.Messages, m => m.Role == MessageRole.Assistant && m.Content == result.Answer);
    }

    [Fact]
    public async Task LLM_Timeout_Returns_Degraded_With_Sources()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();

        var chunk = new ScoredChunk(
            ChunkId: Guid.NewGuid(),
            DocumentId: Guid.NewGuid(),
            FileName: "rules.pdf",
            PageStart: 1,
            PageEnd: 1,
            SectionTitle: null,
            Text: "متن مستند تستی",
            VectorScore: 0.82,
            FtsScore: null,
            FusedScore: 0.82);

        var retriever = new StubRetriever(new RetrievalResult([chunk], BestVectorScore: 0.82, HasFtsHit: false));
        var accessService = new StubAccessService([collectionId]);

        var shortTimeoutOptions = Microsoft.Extensions.Options.Options.Create(new AiOptions
        {
            Chat = new AiChatOptions
            {
                TimeoutSeconds = 1,
                Temperature = 0.1,
                MaxOutputTokens = 800
            }
        });

        var slowChat = new FakeChatClient(delayMs: 3000);
        var promptBuilder = CreatePromptBuilder();
        var citationParser = new CitationParser();

        var service = new RagService(
            accessService,
            retriever,
            promptBuilder,
            citationParser,
            slowChat,
            db,
            _ragOptions,
            shortTimeoutOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var request = new AskRequest("user1", "سوال با تاخیر زیاد؟", [collectionId], ConversationId: null, TopK: 5);
        var result = await service.AskAsync(request, CancellationToken.None);

        Assert.True(result.Degraded);
        Assert.False(result.NotFound);
        Assert.Null(result.Answer);
        Assert.Single(result.Sources);
    }

    [Fact]
    public async Task Caller_Cancellation_Rethrows_OperationCanceledException()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();

        var chunk = new ScoredChunk(
            ChunkId: Guid.NewGuid(),
            DocumentId: Guid.NewGuid(),
            FileName: "rules.pdf",
            PageStart: 1,
            PageEnd: 1,
            SectionTitle: null,
            Text: "متن مستند",
            VectorScore: 0.80,
            FtsScore: null,
            FusedScore: 0.80);

        var retriever = new StubRetriever(new RetrievalResult([chunk], BestVectorScore: 0.80, HasFtsHit: false));
        var accessService = new StubAccessService([collectionId]);
        var slowChat = new FakeChatClient(delayMs: 5000);
        var promptBuilder = CreatePromptBuilder();
        var citationParser = new CitationParser();

        var service = new RagService(
            accessService,
            retriever,
            promptBuilder,
            citationParser,
            slowChat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        using var cts = new CancellationTokenSource(50);
        var request = new AskRequest("user1", "سوال کنسل شده؟", [collectionId], ConversationId: null, TopK: 5);

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => service.AskAsync(request, cts.Token));
    }

    [Fact]
    public async Task ClientResultException_Returns_Degraded_With_Sources()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();

        var chunk = new ScoredChunk(
            ChunkId: Guid.NewGuid(),
            DocumentId: Guid.NewGuid(),
            FileName: "rules.pdf",
            PageStart: 1,
            PageEnd: 1,
            SectionTitle: null,
            Text: "متن مستند",
            VectorScore: 0.80,
            FtsScore: null,
            FusedScore: 0.80);

        var retriever = new StubRetriever(new RetrievalResult([chunk], BestVectorScore: 0.80, HasFtsHit: false));
        var accessService = new StubAccessService([collectionId]);
        var throwingChat = new ThrowingChatClient(new ClientResultException("Quota exceeded", null));
        var promptBuilder = CreatePromptBuilder();
        var citationParser = new CitationParser();

        var service = new RagService(
            accessService,
            retriever,
            promptBuilder,
            citationParser,
            throwingChat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var request = new AskRequest("user1", "سوال کوئری با خطای کووتا؟", [collectionId], ConversationId: null, TopK: 5);
        var result = await service.AskAsync(request, CancellationToken.None);

        Assert.True(result.Degraded);
        Assert.False(result.NotFound);
        Assert.Null(result.Answer);
        Assert.Single(result.Sources);
    }

    [Fact]
    public async Task CrossUser_ConversationId_Throws_NotFoundException()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();
        var userA = Guid.NewGuid().ToString();
        var userB = Guid.NewGuid().ToString();

        var appUserA = new ApplicationUser
        {
            Id = userA,
            UserName = $"{userA}@test.local",
            Email = $"{userA}@test.local"
        };
        await db.Users.AddAsync(appUserA);

        var convA = new Conversation
        {
            Id = Guid.CreateVersion7(),
            UserId = userA,
            Title = "User A Conversation",
            CreatedAt = DateTimeOffset.UtcNow
        };
        await db.Conversations.AddAsync(convA);
        await db.SaveChangesAsync();

        var chunk = new ScoredChunk(
            ChunkId: Guid.NewGuid(),
            DocumentId: Guid.NewGuid(),
            FileName: "doc.pdf",
            PageStart: 1,
            PageEnd: 1,
            SectionTitle: null,
            Text: "متن مستند",
            VectorScore: 0.80,
            FtsScore: null,
            FusedScore: 0.80);

        var retriever = new StubRetriever(new RetrievalResult([chunk], BestVectorScore: 0.80, HasFtsHit: false));
        var accessService = new StubAccessService([collectionId]);
        var chat = new FakeChatClient();
        var promptBuilder = CreatePromptBuilder();
        var citationParser = new CitationParser();

        var service = new RagService(
            accessService,
            retriever,
            promptBuilder,
            citationParser,
            chat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var request = new AskRequest(userB, "پرسش با شناسه گفتگوی کاربر دیگر؟", [collectionId], ConversationId: convA.Id, TopK: 5);

        await Assert.ThrowsAsync<DocSearch.Application.Exceptions.NotFoundException>(() => service.AskAsync(request, CancellationToken.None));
        Assert.Equal(0, chat.CallCount);
    }

    [Fact]
    public async Task TwoPart_PartialAnswer_WithRefusal_Keeps_Answer_And_Citations()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();
        var docId = Guid.NewGuid();

        var chunk1 = new ScoredChunk(
            ChunkId: Guid.NewGuid(),
            DocumentId: docId,
            FileName: "regulation.pdf",
            PageStart: 5,
            PageEnd: 5,
            SectionTitle: "ماده ۱۰",
            Text: "حداکثر واحد مجاز در هر ترم ۲۰ واحد است.",
            VectorScore: 0.85,
            FtsScore: null,
            FusedScore: 0.85);

        var retriever = new StubRetriever(new RetrievalResult([chunk1], BestVectorScore: 0.85, HasFtsHit: false));
        var accessService = new StubAccessService([collectionId]);
        var twoPartAnswer = "حداکثر واحد مجاز در هر ترم ۲۰ واحد است [1]. برای دوره تابستان در اسناد موجود پاسخی برای این پرسش پیدا نشد.";
        var chatClient = new CallCountingChatClient(twoPartAnswer);
        var promptBuilder = CreatePromptBuilder();
        var citationParser = new CitationParser();

        var service = new RagService(
            accessService,
            retriever,
            promptBuilder,
            citationParser,
            chatClient,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var request = new AskRequest("user1", "تعداد واحد در ترم و تابستان چقدر است؟", [collectionId], ConversationId: null, TopK: 5);
        var result = await service.AskAsync(request, CancellationToken.None);

        Assert.False(result.NotFound);
        Assert.False(result.Degraded);
        Assert.NotNull(result.Answer);
        Assert.Contains("[1]", result.Answer);
        Assert.Contains("حداکثر واحد مجاز", result.Answer);
        Assert.Single(result.Sources);
        Assert.Equal(1, result.Sources[0].Index);
        Assert.Equal("regulation.pdf", result.Sources[0].FileName);
    }

    [Theory]
    // Exact phrase or with punctuation/brackets (remainder <= 15 chars -> true)
    [InlineData(RagConstants.PersianRefusalCorePhrase, true)]
    [InlineData("«در اسناد موجود پاسخی برای این پرسش پیدا نشد.»", true)]
    [InlineData("متاسفانه در اسناد موجود پاسخی برای این پرسش پیدا نشد.", true)]
    // Remainder exactly 15 chars (<= 15 chars -> true)
    [InlineData("یک دو سه چهارده در اسناد موجود پاسخی برای این پرسش پیدا نشد", true)]
    // Remainder 16 chars (> 15 chars -> false)
    [InlineData("یک دو سه چهارده۱ در اسناد موجود پاسخی برای این پرسش پیدا نشد", false)]
    // Two-part substantive answer (> 15 chars -> false)
    [InlineData("حداکثر واحد مجاز در هر ترم ۲۰ واحد است [1]. برای دوره تابستان در اسناد موجود پاسخی برای این پرسش پیدا نشد.", false)]
    public void IsModelRefusal_BoundaryTests_AroundMaxRefusalRemainderLength(string input, bool expected)
    {
        using var db = fixture.CreateDbContext();
        var chat = new FakeChatClient();
        var promptBuilder = CreatePromptBuilder();
        var citationParser = new CitationParser();
        var retriever = new StubRetriever(new RetrievalResult([], 0, false));
        var accessService = new StubAccessService([]);

        var service = new RagService(
            accessService,
            retriever,
            promptBuilder,
            citationParser,
            chat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var result = service.IsModelRefusal(input);
        Assert.Equal(expected, result);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("\r\n\t")]
    public async Task Empty_Or_Whitespace_LlmResponse_Returns_DegradedMode(string emptyResponse)
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();
        var docId = Guid.NewGuid();

        var chunk1 = new ScoredChunk(
            ChunkId: Guid.NewGuid(),
            DocumentId: docId,
            FileName: "regulation.pdf",
            PageStart: 1,
            PageEnd: 1,
            SectionTitle: "ماده ۱",
            Text: "متن مستند آموزشی دانشگاه.",
            VectorScore: 0.82,
            FtsScore: null,
            FusedScore: 0.82);

        var retriever = new StubRetriever(new RetrievalResult([chunk1], BestVectorScore: 0.82, HasFtsHit: false));
        var accessService = new StubAccessService([collectionId]);
        var chatClient = new CallCountingChatClient(emptyResponse);
        var promptBuilder = CreatePromptBuilder();
        var citationParser = new CitationParser();

        var service = new RagService(
            accessService,
            retriever,
            promptBuilder,
            citationParser,
            chatClient,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var request = new AskRequest("user1", "شرایط چیست؟", [collectionId], ConversationId: null, TopK: 5);
        var result = await service.AskAsync(request, CancellationToken.None);

        Assert.True(result.Degraded);
        Assert.False(result.NotFound);
        Assert.Null(result.Answer);
        Assert.Single(result.Sources);
        Assert.Equal("regulation.pdf", result.Sources[0].FileName);
    }

    [Fact]
    public async Task AskAsync_SourcesUseVectorScore_NotFusedScore()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();
        var docId = Guid.NewGuid();

        var chunk1 = new ScoredChunk(
            ChunkId: Guid.NewGuid(),
            DocumentId: docId,
            FileName: "regulation.pdf",
            PageStart: 1,
            PageEnd: 1,
            SectionTitle: "ماده ۱",
            Text: "متن مستند آموزشی دانشگاه.",
            VectorScore: 0.795,
            FtsScore: 0.2,
            FusedScore: 0.032);

        var retriever = new StubRetriever(new RetrievalResult([chunk1], BestVectorScore: 0.795, HasFtsHit: false));
        var accessService = new StubAccessService([collectionId]);
        var chatClient = new CallCountingChatClient("پاسخ کامل به پرسش [1].");
        var promptBuilder = CreatePromptBuilder();
        var citationParser = new CitationParser();

        var service = new RagService(
            accessService,
            retriever,
            promptBuilder,
            citationParser,
            chatClient,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var request = new AskRequest("user1", "شرایط چیست؟", [collectionId], ConversationId: null, TopK: 5);
        var result = await service.AskAsync(request, CancellationToken.None);

        Assert.Single(result.Sources);
        // Score in SourceCitation MUST reflect VectorScore (0.795), not RRF FusedScore (0.032)
        Assert.Equal(0.795, result.Sources[0].Score);
    }

    [Fact]
    public async Task MultiTurn_FollowUp_LoadsHistory_RewritesQuery_AndSendsHistoryToPrompt()
    {
        await using var db = fixture.CreateDbContext();
        var userId = Guid.NewGuid().ToString();
        var collectionId = Guid.NewGuid();
        var conv = await SeedConversationWithMessagesAsync(
            db,
            userId,
            [
                (MessageRole.User, "حداقل معدل مشروطی کارشناسی چقدر است؟", false),
                (MessageRole.Assistant, "حداقل معدل مشروطی ۱۲ است [1].", false)
            ]);

        var chunk = new ScoredChunk(
            Guid.NewGuid(),
            Guid.NewGuid(),
            "grad-rules.pdf",
            7,
            7,
            "ماده ۱۲",
            "حداقل معدل مشروطی در مقطع کارشناسی ارشد ۱۴ است.",
            VectorScore: 0.89,
            FtsScore: null,
            FusedScore: 0.89);

        var retriever = new RecordingRetriever(new RetrievalResult([chunk], 0.89, HasFtsHit: false));
        const string rewritten = "حداقل معدل مشروطی در مقطع کارشناسی ارشد چقدر است؟";
        var chatClient = new RecordingMultiTurnChatClient(
            rewriteHandler: (_, _) => Task.FromResult(rewritten),
            answerResponse: "حداقل معدل مشروطی کارشناسی ارشد ۱۴ است [1].");

        var service = new RagService(
            new StubAccessService([collectionId]),
            retriever,
            CreatePromptBuilder(),
            new CitationParser(),
            chatClient,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var followUp = "برای ارشد چطور؟";
        var result = await service.AskAsync(
            new AskRequest(userId, followUp, [collectionId], conv.Id, TopK: 5),
            CancellationToken.None);

        Assert.False(result.NotFound);
        Assert.False(result.Degraded);
        Assert.Equal([rewritten], retriever.RecordedQuestions);
        Assert.Equal(2, chatClient.Calls.Count);
        Assert.Contains("FOLLOW_UP_QUESTION: برای ارشد چطور؟", chatClient.Calls[0]);
        Assert.Contains("CONVERSATION_HISTORY", chatClient.Calls[1]);
        Assert.Contains("QUESTION: برای ارشد چطور؟", chatClient.Calls[1]);

        var persistedUsers = await db.Messages
            .Where(m => m.ConversationId == conv.Id && m.Role == MessageRole.User)
            .OrderByDescending(m => m.CreatedAt)
            .ThenByDescending(m => m.Id)
            .ToListAsync();
        Assert.Equal(followUp, persistedUsers[0].Content);
    }

    [Fact]
    public async Task MultiTurn_ExcludesDegradedMessages_AndLimitsToMaxHistoryTurnsWindow()
    {
        await using var db = fixture.CreateDbContext();
        var userId = Guid.NewGuid().ToString();
        var collectionId = Guid.NewGuid();
        var conv = await SeedConversationWithMessagesAsync(
            db,
            userId,
            [
                (MessageRole.User, "سوال قدیمی ۱", false),
                (MessageRole.Assistant, "پاسخ قدیمی ۱", false),
                (MessageRole.User, "سوال ۲", false),
                (MessageRole.Assistant, "پاسخ ۲", false),
                (MessageRole.User, "سوال ۳", false),
                (MessageRole.Assistant, "", true), // Degraded -> must be excluded
                (MessageRole.User, "سوال ۴", false),
                (MessageRole.Assistant, "پاسخ ۴", false)
            ]);

        var opts = Microsoft.Extensions.Options.Options.Create(new RagOptions
        {
            TopK = 5,
            CandidateK = 10,
            MinSimilarity = 0.55,
            MaxContextTokens = 4000,
            PromptVersion = "v1",
            MaxHistoryTurns = 2,
            EnableQueryRewrite = false
        });

        var chunk = new ScoredChunk(Guid.NewGuid(), Guid.NewGuid(), "doc.pdf", 1, 1, null, "متن مستند", 0.85, null, 0.85);
        var retriever = new RecordingRetriever(new RetrievalResult([chunk], 0.85, HasFtsHit: false));
        var chatClient = new RecordingMultiTurnChatClient(
            rewriteHandler: (_, _) => throw new InvalidOperationException("Should not rewrite"),
            answerResponse: "پاسخ نهایی [1].");

        var service = new RagService(
            new StubAccessService([collectionId]),
            retriever,
            CreatePromptBuilder(),
            new CitationParser(),
            chatClient,
            db,
            opts,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        await service.AskAsync(
            new AskRequest(userId, "سوال پیرو جدید؟", [collectionId], conv.Id, TopK: 5),
            CancellationToken.None);

        Assert.Single(chatClient.Calls);
        var prompt = chatClient.Calls[0];
        Assert.DoesNotContain("سوال قدیمی ۱", prompt);
        Assert.DoesNotContain("پاسخ قدیمی ۱", prompt);
        Assert.DoesNotContain("سوال ۲", prompt);
        Assert.Contains("پاسخ ۲", prompt);
        Assert.Contains("سوال ۳", prompt);
        Assert.Contains("سوال ۴", prompt);
        Assert.Contains("پاسخ ۴", prompt);

        var idx2 = prompt.IndexOf("پاسخ ۲", StringComparison.Ordinal);
        var idx3 = prompt.IndexOf("سوال ۳", StringComparison.Ordinal);
        var idx4 = prompt.IndexOf("سوال ۴", StringComparison.Ordinal);
        var idxA4 = prompt.IndexOf("پاسخ ۴", StringComparison.Ordinal);
        Assert.True(idx2 < idx3 && idx3 < idx4 && idx4 < idxA4);
    }

    [Fact]
    public async Task MultiTurn_RewriteException_FallsBackToOriginalQuestion()
    {
        await using var db = fixture.CreateDbContext();
        var userId = Guid.NewGuid().ToString();
        var collectionId = Guid.NewGuid();
        var conv = await SeedConversationWithMessagesAsync(
            db,
            userId,
            [
                (MessageRole.User, "سوال قبلی؟", false),
                (MessageRole.Assistant, "پاسخ قبلی [1].", false)
            ]);

        var chunk = new ScoredChunk(Guid.NewGuid(), Guid.NewGuid(), "doc.pdf", 1, 1, null, "متن", 0.85, null, 0.85);
        var retriever = new RecordingRetriever(new RetrievalResult([chunk], 0.85, HasFtsHit: false));
        var chatClient = new RecordingMultiTurnChatClient(
            rewriteHandler: (_, _) => Task.FromException<string>(new InvalidOperationException("Rewrite boom")),
            answerResponse: "پاسخ سالم [1].");

        var service = new RagService(
            new StubAccessService([collectionId]),
            retriever,
            CreatePromptBuilder(),
            new CitationParser(),
            chatClient,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        const string original = "برای ارشد چطور؟";
        var result = await service.AskAsync(
            new AskRequest(userId, original, [collectionId], conv.Id, TopK: 5),
            CancellationToken.None);

        Assert.False(result.Degraded);
        Assert.False(result.NotFound);
        Assert.Equal([original], retriever.RecordedQuestions);
        Assert.Contains("[1]", result.Answer);
    }

    [Fact]
    public async Task MultiTurn_RewriteTimeout_FallsBackToOriginalQuestion()
    {
        await using var db = fixture.CreateDbContext();
        var userId = Guid.NewGuid().ToString();
        var collectionId = Guid.NewGuid();
        var conv = await SeedConversationWithMessagesAsync(
            db,
            userId,
            [
                (MessageRole.User, "سوال قبلی؟", false),
                (MessageRole.Assistant, "پاسخ قبلی [1].", false)
            ]);

        var opts = Microsoft.Extensions.Options.Options.Create(new RagOptions
        {
            TopK = 5,
            CandidateK = 10,
            MinSimilarity = 0.55,
            MaxContextTokens = 4000,
            PromptVersion = "v1",
            QueryRewriteTimeoutSeconds = 1
        });

        var chunk = new ScoredChunk(Guid.NewGuid(), Guid.NewGuid(), "doc.pdf", 1, 1, null, "متن", 0.85, null, 0.85);
        var retriever = new RecordingRetriever(new RetrievalResult([chunk], 0.85, HasFtsHit: false));
        var chatClient = new RecordingMultiTurnChatClient(
            rewriteHandler: async (_, token) =>
            {
                await Task.Delay(5000, token);
                return "هرگز بازگردانده نمی‌شود";
            },
            answerResponse: "پاسخ پس از تایم‌اوت بازنویسی [1].");

        var service = new RagService(
            new StubAccessService([collectionId]),
            retriever,
            CreatePromptBuilder(),
            new CitationParser(),
            chatClient,
            db,
            opts,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        const string original = "تبصره آن چیست؟";
        var result = await service.AskAsync(
            new AskRequest(userId, original, [collectionId], conv.Id, TopK: 5),
            CancellationToken.None);

        Assert.False(result.Degraded);
        Assert.Equal([original], retriever.RecordedQuestions);
        Assert.Contains("[1]", result.Answer);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("اب")]
    [InlineData(RagConstants.PersianRefusalSentence)]
    public async Task MultiTurn_RewriteInvalidOrRefusalOutput_FallsBackToOriginalQuestion(string badOutput)
    {
        await using var db = fixture.CreateDbContext();
        var userId = Guid.NewGuid().ToString();
        var collectionId = Guid.NewGuid();
        var conv = await SeedConversationWithMessagesAsync(
            db,
            userId,
            [
                (MessageRole.User, "سوال اول؟", false),
                (MessageRole.Assistant, "پاسخ اول [1].", false)
            ]);

        var chunk = new ScoredChunk(Guid.NewGuid(), Guid.NewGuid(), "doc.pdf", 1, 1, null, "متن", 0.85, null, 0.85);
        var retriever = new RecordingRetriever(new RetrievalResult([chunk], 0.85, HasFtsHit: false));
        var chatClient = new RecordingMultiTurnChatClient(
            rewriteHandler: (_, _) => Task.FromResult(badOutput),
            answerResponse: "پاسخ معتبر [1].");

        var service = new RagService(
            new StubAccessService([collectionId]),
            retriever,
            CreatePromptBuilder(),
            new CitationParser(),
            chatClient,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        const string original = "برای ارشد چطور؟";
        var result = await service.AskAsync(
            new AskRequest(userId, original, [collectionId], conv.Id, TopK: 5),
            CancellationToken.None);

        Assert.False(result.Degraded);
        Assert.Equal([original], retriever.RecordedQuestions);
    }

    [Fact]
    public async Task MultiTurn_RewriteOverLengthOutput_FallsBackToOriginalQuestion()
    {
        await using var db = fixture.CreateDbContext();
        var userId = Guid.NewGuid().ToString();
        var collectionId = Guid.NewGuid();
        var conv = await SeedConversationWithMessagesAsync(
            db,
            userId,
            [
                (MessageRole.User, "سوال اول؟", false),
                (MessageRole.Assistant, "پاسخ اول [1].", false)
            ]);

        var chunk = new ScoredChunk(Guid.NewGuid(), Guid.NewGuid(), "doc.pdf", 1, 1, null, "متن", 0.85, null, 0.85);
        var retriever = new RecordingRetriever(new RetrievalResult([chunk], 0.85, HasFtsHit: false));
        var chatClient = new RecordingMultiTurnChatClient(
            rewriteHandler: (_, _) => Task.FromResult(new string('س', 501)),
            answerResponse: "پاسخ معتبر [1].");

        var service = new RagService(
            new StubAccessService([collectionId]),
            retriever,
            CreatePromptBuilder(),
            new CitationParser(),
            chatClient,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        const string original = "برای ارشد چطور؟";
        await service.AskAsync(
            new AskRequest(userId, original, [collectionId], conv.Id, TopK: 5),
            CancellationToken.None);

        Assert.Equal([original], retriever.RecordedQuestions);
    }

    [Fact]
    public async Task SingleTurn_NullConversationId_MakesZeroRewriteCalls()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();
        var chunk = new ScoredChunk(Guid.NewGuid(), Guid.NewGuid(), "doc.pdf", 1, 1, null, "متن", 0.85, null, 0.85);
        var retriever = new RecordingRetriever(new RetrievalResult([chunk], 0.85, HasFtsHit: false));
        var chatClient = new RecordingMultiTurnChatClient(
            rewriteHandler: (_, _) => throw new InvalidOperationException("Must not rewrite on single turn"),
            answerResponse: "پاسخ تک‌نوبتی [1].");

        var service = new RagService(
            new StubAccessService([collectionId]),
            retriever,
            CreatePromptBuilder(),
            new CitationParser(),
            chatClient,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        const string question = "سقف واحد مجاز چیست؟";
        var result = await service.AskAsync(
            new AskRequest("user1", question, [collectionId], ConversationId: null, TopK: 5),
            CancellationToken.None);

        Assert.False(result.NotFound);
        Assert.Equal([question], retriever.RecordedQuestions);
        Assert.Single(chatClient.Calls);
        Assert.DoesNotContain("CONVERSATION_HISTORY", chatClient.Calls[0]);
    }

    [Fact]
    public async Task MultiTurn_MaxHistoryTurnsZero_SkipsHistoryAndRewrite()
    {
        await using var db = fixture.CreateDbContext();
        var userId = Guid.NewGuid().ToString();
        var collectionId = Guid.NewGuid();
        var conv = await SeedConversationWithMessagesAsync(
            db,
            userId,
            [
                (MessageRole.User, "سوال اول؟", false),
                (MessageRole.Assistant, "پاسخ اول [1].", false)
            ]);

        var opts = Microsoft.Extensions.Options.Options.Create(new RagOptions
        {
            TopK = 5,
            CandidateK = 10,
            MinSimilarity = 0.55,
            MaxContextTokens = 4000,
            PromptVersion = "v1",
            MaxHistoryTurns = 0,
            EnableQueryRewrite = true
        });

        var chunk = new ScoredChunk(Guid.NewGuid(), Guid.NewGuid(), "doc.pdf", 1, 1, null, "متن", 0.85, null, 0.85);
        var retriever = new RecordingRetriever(new RetrievalResult([chunk], 0.85, HasFtsHit: false));
        var chatClient = new RecordingMultiTurnChatClient(
            rewriteHandler: (_, _) => throw new InvalidOperationException("Must not rewrite when MaxHistoryTurns=0"),
            answerResponse: "پاسخ [1].");

        var service = new RagService(
            new StubAccessService([collectionId]),
            retriever,
            CreatePromptBuilder(),
            new CitationParser(),
            chatClient,
            db,
            opts,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        await service.AskAsync(
            new AskRequest(userId, "سوال دوم؟", [collectionId], conv.Id, TopK: 5),
            CancellationToken.None);

        Assert.Single(chatClient.Calls);
        Assert.DoesNotContain("CONVERSATION_HISTORY", chatClient.Calls[0]);
        Assert.Equal(["سوال دوم؟"], retriever.RecordedQuestions);
    }

    [Fact]
    public async Task MultiTurn_CallerCancellationDuringRewrite_RethrowsOperationCanceledException()
    {
        await using var db = fixture.CreateDbContext();
        var userId = Guid.NewGuid().ToString();
        var collectionId = Guid.NewGuid();
        var conv = await SeedConversationWithMessagesAsync(
            db,
            userId,
            [
                (MessageRole.User, "سوال اول؟", false),
                (MessageRole.Assistant, "پاسخ اول [1].", false)
            ]);

        var chunk = new ScoredChunk(Guid.NewGuid(), Guid.NewGuid(), "doc.pdf", 1, 1, null, "متن", 0.85, null, 0.85);
        var retriever = new RecordingRetriever(new RetrievalResult([chunk], 0.85, HasFtsHit: false));
        using var cts = new CancellationTokenSource();

        var chatClient = new RecordingMultiTurnChatClient(
            rewriteHandler: async (_, token) =>
            {
                cts.Cancel();
                await Task.Delay(100, token);
                return "لغو نشده";
            },
            answerResponse: "پاسخ [1].");

        var service = new RagService(
            new StubAccessService([collectionId]),
            retriever,
            CreatePromptBuilder(),
            new CitationParser(),
            chatClient,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            service.AskAsync(new AskRequest(userId, "سوال لغو شده؟", [collectionId], conv.Id, TopK: 5), cts.Token));
        Assert.Empty(retriever.RecordedQuestions);
    }

    private static async Task<Conversation> SeedConversationWithMessagesAsync(
        AppDbContext db,
        string userId,
        IReadOnlyList<(MessageRole Role, string Content, bool Degraded)> messages)
    {
        var user = new ApplicationUser
        {
            Id = userId,
            UserName = $"{userId}@multiturn.local",
            Email = $"{userId}@multiturn.local"
        };
        await db.Users.AddAsync(user);

        var conv = new Conversation
        {
            Id = Guid.CreateVersion7(),
            UserId = userId,
            Title = "Multi-turn test",
            CreatedAt = DateTimeOffset.UtcNow.AddMinutes(-10)
        };
        await db.Conversations.AddAsync(conv);

        var baseTime = DateTimeOffset.UtcNow.AddMinutes(-5);
        for (var i = 0; i < messages.Count; i++)
        {
            await db.Messages.AddAsync(new Message
            {
                Id = Guid.CreateVersion7(),
                ConversationId = conv.Id,
                Role = messages[i].Role,
                Content = messages[i].Content,
                Degraded = messages[i].Degraded,
                CreatedAt = baseTime.AddSeconds(i)
            });
        }

        await db.SaveChangesAsync();
        return conv;
    }

    private static async Task<List<AskStreamEvent>> CollectStreamAsync(
        RagService service,
        AskRequest request,
        CancellationToken ct = default)
    {
        var events = new List<AskStreamEvent>();
        await foreach (var ev in service.AskStreamAsync(request, ct))
        {
            events.Add(ev);
        }
        return events;
    }

    [Fact]
    public async Task AskStreamAsync_NormalAnswer_YieldsMetaDeltasAndDoneWithCleanedCitations()
    {
        await using var db = fixture.CreateDbContext();
        var userId = Guid.NewGuid().ToString();
        var collectionId = Guid.NewGuid();
        await db.Users.AddAsync(new ApplicationUser
        {
            Id = userId,
            UserName = $"{userId}@stream.local",
            Email = $"{userId}@stream.local"
        });
        await db.SaveChangesAsync();

        var chunk = new ScoredChunk(
            Guid.NewGuid(),
            Guid.NewGuid(),
            "stream-rules.pdf",
            3,
            3,
            "ماده ۷",
            "حداکثر واحد مجاز ۲۰ است.",
            VectorScore: 0.87,
            FtsScore: 0.3,
            FusedScore: 0.032);

        var retriever = new StubRetriever(new RetrievalResult([chunk], 0.87, HasFtsHit: true));
        var streamingChat = new ScriptedStreamingChatClient(
            (_, _) => StreamSequence("   ", "طبق آیین‌نامه [1] ", "و منبع نامعتبر [99] ", "بیست واحد است."));

        var service = new RagService(
            new StubAccessService([collectionId]),
            retriever,
            CreatePromptBuilder(),
            new CitationParser(),
            streamingChat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var request = new AskRequest(userId, "حداکثر واحد چند تا است؟", [collectionId], ConversationId: null, TopK: 5);
        var events = await CollectStreamAsync(service, request);

        Assert.True(events.Count >= 5);
        var meta = Assert.IsType<AskStreamMetaEvent>(events[0]);
        Assert.NotNull(meta.ConversationId);
        Assert.Single(meta.Sources);
        Assert.Equal(0.87, meta.Sources[0].Score); // VectorScore, not FusedScore

        var deltas = events.OfType<AskStreamDeltaEvent>().Select(d => d.Text).ToList();
        Assert.Equal(["طبق آیین‌نامه [1] ", "و منبع نامعتبر [99] ", "بیست واحد است."], deltas); // Leading whitespace suppressed

        var done = Assert.IsType<AskStreamDoneEvent>(events[^1]);
        Assert.Equal(meta.ConversationId, done.ConversationId);
        Assert.False(done.NotFound);
        Assert.False(done.Degraded);
        Assert.Equal("طبق آیین‌نامه [1] و منبع نامعتبر بیست واحد است.", done.Answer);
        Assert.Single(done.Sources);
        Assert.Equal(1, done.Sources[0].Index);
        Assert.Equal(0.87, done.Sources[0].Score);
        Assert.True(done.EmbedRetrieveMs >= 0);
        Assert.True(done.LlmMs >= 0);

        var savedConv = await db.Conversations
            .Include(c => c.Messages)
            .FirstOrDefaultAsync(c => c.Id == done.ConversationId!.Value);
        Assert.NotNull(savedConv);
        Assert.Equal(2, savedConv.Messages.Count);
        Assert.Contains(savedConv.Messages, m => m.Role == MessageRole.User && m.Content == request.Question);
        Assert.Contains(savedConv.Messages, m => m.Role == MessageRole.Assistant && m.Content == done.Answer);
    }

    [Fact]
    public async Task AskStreamAsync_ZeroChunks_YieldsDoneNotFoundWithoutMetaOrLlmCall()
    {
        await using var db = fixture.CreateDbContext();
        var userId = Guid.NewGuid().ToString();
        var collectionId = Guid.NewGuid();
        await db.Users.AddAsync(new ApplicationUser
        {
            Id = userId,
            UserName = $"{userId}@stream-zero.local",
            Email = $"{userId}@stream-zero.local"
        });
        await db.SaveChangesAsync();

        var retriever = new StubRetriever(new RetrievalResult([], 0.0, HasFtsHit: false));
        var mockChat = new CallCountingChatClient("نباید فراخوانی شود");

        var service = new RagService(
            new StubAccessService([collectionId]),
            retriever,
            CreatePromptBuilder(),
            new CitationParser(),
            mockChat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var events = await CollectStreamAsync(service, new AskRequest(userId, "سوال بدون سند؟", [collectionId], null, 5));

        var single = Assert.Single(events);
        var done = Assert.IsType<AskStreamDoneEvent>(single);
        Assert.True(done.NotFound);
        Assert.False(done.Degraded);
        Assert.Equal(RagConstants.PersianRefusalSentence, done.Answer);
        Assert.Empty(done.Sources);
        Assert.NotNull(done.ConversationId);
        Assert.Equal(0, mockChat.CallCount);

        var saved = await db.Messages.Where(m => m.ConversationId == done.ConversationId!.Value).ToListAsync();
        Assert.Equal(2, saved.Count);
    }

    [Fact]
    public async Task AskStreamAsync_BelowThreshold_YieldsDoneNotFoundWithoutMetaOrLlmCall()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();
        var chunk = new ScoredChunk(Guid.NewGuid(), Guid.NewGuid(), "low.pdf", 1, 1, null, "متن نامرتبط", 0.3, null, 0.3);
        var retriever = new StubRetriever(new RetrievalResult([chunk], 0.3, HasFtsHit: false));
        var mockChat = new CallCountingChatClient("نباید فراخوانی شود");

        var opts = Microsoft.Extensions.Options.Options.Create(new RagOptions
        {
            TopK = 5,
            CandidateK = 10,
            MinSimilarity = 0.55,
            MaxContextTokens = 4000,
            PromptVersion = "v1",
            ReturnSourcesWhenNotFound = true
        });

        var service = new RagService(
            new StubAccessService([collectionId]),
            retriever,
            CreatePromptBuilder(),
            new CitationParser(),
            mockChat,
            db,
            opts,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var events = await CollectStreamAsync(service, new AskRequest("user1", "سوال نامرتبط؟", [collectionId], null, 5));

        var single = Assert.Single(events);
        var done = Assert.IsType<AskStreamDoneEvent>(single);
        Assert.True(done.NotFound);
        Assert.False(done.Degraded);
        Assert.Equal(RagConstants.PersianRefusalSentence, done.Answer);
        Assert.Single(done.Sources); // ReturnSourcesWhenNotFound = true
        Assert.Equal(0, mockChat.CallCount);
    }

    [Fact]
    public async Task AskStreamAsync_PostStreamModelRefusal_YieldsDoneNotFoundWithCanonicalSentence()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();
        var chunk = new ScoredChunk(Guid.NewGuid(), Guid.NewGuid(), "doc.pdf", 1, 1, null, "اطلاعات دیگر", 0.72, null, 0.72);
        var streamingChat = new ScriptedStreamingChatClient(
            (_, _) => StreamSequence("در اسناد موجود ", "پاسخی برای این پرسش پیدا نشد [1]."));

        var service = new RagService(
            new StubAccessService([collectionId]),
            new StubRetriever(new RetrievalResult([chunk], 0.72, false)),
            CreatePromptBuilder(),
            new CitationParser(),
            streamingChat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var events = await CollectStreamAsync(service, new AskRequest("user1", "پرسش؟", [collectionId], null, 5));

        Assert.IsType<AskStreamMetaEvent>(events[0]);
        var done = Assert.IsType<AskStreamDoneEvent>(events[^1]);
        Assert.True(done.NotFound);
        Assert.False(done.Degraded);
        Assert.Equal(RagConstants.PersianRefusalSentence, done.Answer);
        Assert.Empty(done.Sources);
    }

    [Fact]
    public async Task AskStreamAsync_AnswerWithoutCitations_FallsBackToAllSources()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();
        var chunk = new ScoredChunk(Guid.NewGuid(), Guid.NewGuid(), "doc.pdf", 2, 2, "ماده ۲", "متن سند", 0.85, null, 0.85);
        var streamingChat = new ScriptedStreamingChatClient((_, _) => StreamSequence("پاسخ بدون ارجاع ", "است."));

        var service = new RagService(
            new StubAccessService([collectionId]),
            new StubRetriever(new RetrievalResult([chunk], 0.85, false)),
            CreatePromptBuilder(),
            new CitationParser(),
            streamingChat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var events = await CollectStreamAsync(service, new AskRequest("user1", "پرسش؟", [collectionId], null, 5));

        var done = Assert.IsType<AskStreamDoneEvent>(events[^1]);
        Assert.False(done.NotFound);
        Assert.False(done.Degraded);
        Assert.Single(done.Sources);
        Assert.Equal("doc.pdf", done.Sources[0].FileName);
    }

    [Fact]
    public async Task AskStreamAsync_LlmFailsBeforeMeaningfulText_RetriesAndReturnsDegradedDone()
    {
        await using var db = fixture.CreateDbContext();
        var userId = Guid.NewGuid().ToString();
        var collectionId = Guid.NewGuid();
        await db.Users.AddAsync(new ApplicationUser
        {
            Id = userId,
            UserName = $"{userId}@stream-deg.local",
            Email = $"{userId}@stream-deg.local"
        });
        await db.SaveChangesAsync();

        var chunk = new ScoredChunk(Guid.NewGuid(), Guid.NewGuid(), "rules.pdf", 4, 4, null, "ماده ۴", 0.81, null, 0.81);
        var attempts = 0;
        var streamingChat = new ScriptedStreamingChatClient(
            (_, _) =>
            {
                attempts++;
                return ThrowAfterAsync("   ", new HttpRequestException("Simulated upstream failure."));
            });

        var service = new RagService(
            new StubAccessService([collectionId]),
            new StubRetriever(new RetrievalResult([chunk], 0.81, false)),
            CreatePromptBuilder(),
            new CitationParser(),
            streamingChat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var events = await CollectStreamAsync(service, new AskRequest(userId, "ماده چهار؟", [collectionId], null, 5));

        Assert.Equal(2, attempts);
        Assert.IsType<AskStreamMetaEvent>(events[0]);
        Assert.Empty(events.OfType<AskStreamDeltaEvent>());
        var done = Assert.IsType<AskStreamDoneEvent>(events[^1]);
        Assert.True(done.Degraded);
        Assert.False(done.NotFound);
        Assert.Null(done.Answer);
        Assert.Single(done.Sources);

        var assistantMsg = await db.Messages
            .FirstOrDefaultAsync(m => m.ConversationId == done.ConversationId!.Value && m.Role == MessageRole.Assistant);
        Assert.NotNull(assistantMsg);
        Assert.True(assistantMsg.Degraded);
    }

    [Fact]
    public async Task AskStreamAsync_LlmTimesOutBeforeMeaningfulText_ReturnsDegradedDone()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();
        var chunk = new ScoredChunk(Guid.NewGuid(), Guid.NewGuid(), "rules.pdf", 1, 1, null, "متن", 0.82, null, 0.82);

        var shortTimeoutAi = Microsoft.Extensions.Options.Options.Create(new AiOptions
        {
            Chat = new AiChatOptions { TimeoutSeconds = 1, Temperature = 0.1, MaxOutputTokens = 800 }
        });

        var service = new RagService(
            new StubAccessService([collectionId]),
            new StubRetriever(new RetrievalResult([chunk], 0.82, false)),
            CreatePromptBuilder(),
            new CitationParser(),
            new FakeChatClient(delayMs: 3000),
            db,
            _ragOptions,
            shortTimeoutAi,
            _normalizer,
            NullLogger<RagService>.Instance);

        var events = await CollectStreamAsync(service, new AskRequest("user1", "تاخیر استریم؟", [collectionId], null, 5));

        Assert.IsType<AskStreamMetaEvent>(events[0]);
        var done = Assert.IsType<AskStreamDoneEvent>(events[^1]);
        Assert.True(done.Degraded);
        Assert.False(done.NotFound);
        Assert.Null(done.Answer);
        Assert.Single(done.Sources);
    }

    [Fact]
    public async Task AskStreamAsync_EmptyOrWhitespaceStream_ReturnsDegradedDone()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();
        var chunk = new ScoredChunk(Guid.NewGuid(), Guid.NewGuid(), "rules.pdf", 1, 1, null, "متن", 0.82, null, 0.82);
        var streamingChat = new ScriptedStreamingChatClient((_, _) => StreamSequence("", "   ", "\r\n"));

        var service = new RagService(
            new StubAccessService([collectionId]),
            new StubRetriever(new RetrievalResult([chunk], 0.82, false)),
            CreatePromptBuilder(),
            new CitationParser(),
            streamingChat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var events = await CollectStreamAsync(service, new AskRequest("user1", "پاسخ خالی؟", [collectionId], null, 5));

        Assert.IsType<AskStreamMetaEvent>(events[0]);
        Assert.Empty(events.OfType<AskStreamDeltaEvent>());
        var done = Assert.IsType<AskStreamDoneEvent>(events[^1]);
        Assert.True(done.Degraded);
        Assert.Null(done.Answer);
        Assert.Single(done.Sources);
    }

    [Fact]
    public async Task AskStreamAsync_LlmFailsAfterMeaningfulText_YieldsErrorEventAndDoesNotPersist()
    {
        await using var db = fixture.CreateDbContext();
        var userId = Guid.NewGuid().ToString();
        var collectionId = Guid.NewGuid();
        await db.Users.AddAsync(new ApplicationUser
        {
            Id = userId,
            UserName = $"{userId}@stream-err.local",
            Email = $"{userId}@stream-err.local"
        });
        await db.SaveChangesAsync();

        var chunk = new ScoredChunk(Guid.NewGuid(), Guid.NewGuid(), "rules.pdf", 2, 2, null, "متن", 0.84, null, 0.84);
        var attempts = 0;
        var streamingChat = new ScriptedStreamingChatClient(
            (_, _) =>
            {
                attempts++;
                return ThrowAfterAsync("بخش اول پاسخ ", new HttpRequestException("Upstream dropped mid-stream."));
            });

        var service = new RagService(
            new StubAccessService([collectionId]),
            new StubRetriever(new RetrievalResult([chunk], 0.84, false)),
            CreatePromptBuilder(),
            new CitationParser(),
            streamingChat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        var events = await CollectStreamAsync(service, new AskRequest(userId, "سوال قطع شده؟", [collectionId], null, 5));

        Assert.Equal(1, attempts); // Must not retry after emitting text
        var meta = Assert.IsType<AskStreamMetaEvent>(events[0]);
        var delta = Assert.IsType<AskStreamDeltaEvent>(events[1]);
        Assert.Equal("بخش اول پاسخ ", delta.Text);
        var error = Assert.IsType<AskStreamErrorEvent>(events[^1]);
        Assert.Equal("llm.stream_interrupted", error.Code);
        Assert.DoesNotContain(events, e => e is AskStreamDoneEvent);

        // Neither orphan conversation nor partial assistant message may be persisted
        Assert.False(await db.Conversations.AnyAsync(c => c.Id == meta.ConversationId!.Value));
        Assert.False(await db.Messages.AnyAsync(m => m.ConversationId == meta.ConversationId!.Value));
    }

    [Fact]
    public async Task AskStreamAsync_CallerCancellation_RethrowsOperationCanceledException()
    {
        await using var db = fixture.CreateDbContext();
        var userId = Guid.NewGuid().ToString();
        var collectionId = Guid.NewGuid();
        var chunk = new ScoredChunk(Guid.NewGuid(), Guid.NewGuid(), "rules.pdf", 1, 1, null, "متن", 0.80, null, 0.80);

        using var cts = new CancellationTokenSource();
        var streamingChat = new ScriptedStreamingChatClient(
            (_, token) => DelayedStreamAsync(cts, token));

        var service = new RagService(
            new StubAccessService([collectionId]),
            new StubRetriever(new RetrievalResult([chunk], 0.80, false)),
            CreatePromptBuilder(),
            new CitationParser(),
            streamingChat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        Guid? metaConvId = null;
        await Assert.ThrowsAnyAsync<OperationCanceledException>(async () =>
        {
            await foreach (var ev in service.AskStreamAsync(new AskRequest(userId, "لغو استریم؟", [collectionId], null, 5), cts.Token))
            {
                if (ev is AskStreamMetaEvent meta)
                {
                    metaConvId = meta.ConversationId;
                }
            }
        });

        Assert.NotNull(metaConvId);
        Assert.False(await db.Conversations.AnyAsync(c => c.Id == metaConvId.Value));
    }

    [Fact]
    public async Task AskStreamAsync_CrossUserConversationId_ThrowsNotFoundBeforeYielding()
    {
        await using var db = fixture.CreateDbContext();
        var collectionId = Guid.NewGuid();
        var userA = Guid.NewGuid().ToString();
        var userB = Guid.NewGuid().ToString();

        var convA = await SeedConversationWithMessagesAsync(
            db,
            userA,
            [(MessageRole.User, "سوال کاربر الف", false)]);

        var chunk = new ScoredChunk(Guid.NewGuid(), Guid.NewGuid(), "doc.pdf", 1, 1, null, "متن", 0.8, null, 0.8);
        var mockChat = new CallCountingChatClient("نباید اجرا شود");

        var service = new RagService(
            new StubAccessService([collectionId]),
            new StubRetriever(new RetrievalResult([chunk], 0.8, false)),
            CreatePromptBuilder(),
            new CitationParser(),
            mockChat,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        await Assert.ThrowsAsync<DocSearch.Application.Exceptions.NotFoundException>(() =>
            CollectStreamAsync(service, new AskRequest(userB, "دسترسی غیرمجاز؟", [collectionId], convA.Id, 5)));
        Assert.Equal(0, mockChat.CallCount);
    }

    [Fact]
    public async Task AskStreamAsync_MultiTurnFollowUp_ReusesHistoryRewriteAndPersistsOriginalQuestion()
    {
        await using var db = fixture.CreateDbContext();
        var userId = Guid.NewGuid().ToString();
        var collectionId = Guid.NewGuid();
        var conv = await SeedConversationWithMessagesAsync(
            db,
            userId,
            [
                (MessageRole.User, "حداقل معدل مشروطی کارشناسی چقدر است؟", false),
                (MessageRole.Assistant, "حداقل معدل مشروطی ۱۲ است [1].", false)
            ]);

        var chunk = new ScoredChunk(
            Guid.NewGuid(),
            Guid.NewGuid(),
            "grad-rules.pdf",
            7,
            7,
            "ماده ۱۲",
            "حداقل معدل مشروطی در مقطع کارشناسی ارشد ۱۴ است.",
            VectorScore: 0.89,
            FtsScore: null,
            FusedScore: 0.89);

        var retriever = new RecordingRetriever(new RetrievalResult([chunk], 0.89, false));
        const string rewritten = "حداقل معدل مشروطی در مقطع کارشناسی ارشد چقدر است؟";
        var recordedStreamPrompts = new List<string>();
        var chatClient = new ScriptedStreamingChatClient(
            streamHandler: (messages, _) =>
            {
                var userText = messages.LastOrDefault(m => m.Role == ChatRole.User)?.Text ?? string.Empty;
                recordedStreamPrompts.Add(userText);
                return StreamSequence("حداقل معدل ارشد ", "۱۴ است [1].");
            },
            rewriteHandler: (_, _) => Task.FromResult(rewritten));

        var service = new RagService(
            new StubAccessService([collectionId]),
            retriever,
            CreatePromptBuilder(),
            new CitationParser(),
            chatClient,
            db,
            _ragOptions,
            _aiOptions,
            _normalizer,
            NullLogger<RagService>.Instance);

        const string followUp = "برای ارشد چطور؟";
        var events = await CollectStreamAsync(service, new AskRequest(userId, followUp, [collectionId], conv.Id, 5));

        Assert.Equal([rewritten], retriever.RecordedQuestions);
        Assert.Single(recordedStreamPrompts);
        Assert.Contains("CONVERSATION_HISTORY", recordedStreamPrompts[0]);
        Assert.Contains("QUESTION: برای ارشد چطور؟", recordedStreamPrompts[0]);

        var meta = Assert.IsType<AskStreamMetaEvent>(events[0]);
        Assert.Equal(conv.Id, meta.ConversationId);
        var done = Assert.IsType<AskStreamDoneEvent>(events[^1]);
        Assert.Equal(conv.Id, done.ConversationId);
        Assert.False(done.NotFound);
        Assert.False(done.Degraded);
        Assert.Equal("حداقل معدل ارشد ۱۴ است [1].", done.Answer);

        var latestUser = await db.Messages
            .Where(m => m.ConversationId == conv.Id && m.Role == MessageRole.User)
            .OrderByDescending(m => m.CreatedAt)
            .ThenByDescending(m => m.Id)
            .FirstAsync();
        Assert.Equal(followUp, latestUser.Content);
    }

    private static async IAsyncEnumerable<ChatResponseUpdate> StreamSequence(params string[] chunks)
    {
        foreach (var chunk in chunks)
        {
            await Task.Yield();
            yield return new ChatResponseUpdate { Role = ChatRole.Assistant, Contents = [new TextContent(chunk)] };
        }
    }

    private static async IAsyncEnumerable<ChatResponseUpdate> ThrowAfterAsync(string firstChunk, Exception exception)
    {
        await Task.Yield();
        yield return new ChatResponseUpdate { Role = ChatRole.Assistant, Contents = [new TextContent(firstChunk)] };
        await Task.Yield();
        throw exception;
    }

    private static async IAsyncEnumerable<ChatResponseUpdate> DelayedStreamAsync(
        CancellationTokenSource cts,
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct)
    {
        await Task.Yield();
        yield return new ChatResponseUpdate { Role = ChatRole.Assistant, Contents = [new TextContent("آغاز ")] };
        cts.Cancel();
        await Task.Delay(5000, ct);
    }
}

public sealed class RagServiceDegradedModeUnitTests
{
    private readonly IOptions<RagOptions> _ragOptions = Microsoft.Extensions.Options.Options.Create(new RagOptions
    {
        TopK = 5,
        CandidateK = 10,
        MinSimilarity = 0.55,
        MaxContextTokens = 4000,
        PromptVersion = "v1",
        ReturnSourcesWhenNotFound = false
    });

    private readonly IOptions<AiOptions> _aiOptions = Microsoft.Extensions.Options.Options.Create(new AiOptions
    {
        Chat = new AiChatOptions
        {
            TimeoutSeconds = 60,
            Temperature = 0.1,
            MaxOutputTokens = 800
        }
    });

    private RagService CreateService(AppDbContext db, IChatClient chatClient, Guid collectionId)
    {
        var chunk = new ScoredChunk(
            ChunkId: Guid.NewGuid(),
            DocumentId: Guid.NewGuid(),
            FileName: "rules.pdf",
            PageStart: 5,
            PageEnd: 5,
            SectionTitle: "ماده ۵",
            Text: "شرایط انصراف از تحصیل",
            VectorScore: 0.82,
            FtsScore: null,
            FusedScore: 0.82);

        var chunkingOpts = Microsoft.Extensions.Options.Options.Create(new ChunkingOptions());

        return new RagService(
            new StubAccessService([collectionId]),
            new StubRetriever(new RetrievalResult([chunk], BestVectorScore: 0.82, HasFtsHit: false)),
            new PromptBuilder(new HeuristicTokenCounter(chunkingOpts)),
            new CitationParser(),
            chatClient,
            db,
            _ragOptions,
            _aiOptions,
            new PersianTextNormalizer(),
            NullLogger<RagService>.Instance);
    }

    private static AppDbContext CreateDetachedDbContext()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>().Options;
        return new AppDbContext(options);
    }

    [Fact]
    public async Task AskAsync_AggregateExceptionWrappingHttpRequestException_ReturnsDegradedWithSources()
    {
        // Arrange: simulates OpenAI SDK ClientRetryPolicy wrapping a DNS resolution failure
        await using var db = CreateDetachedDbContext();
        var collectionId = Guid.NewGuid();
        var dnsFailure = new HttpRequestException(
            "Name or service not known (generativelanguage.googleapis.com:443)",
            new SocketException((int)SocketError.HostNotFound));
        var retryAggregate = new AggregateException("Retry failed after 4 tries.", dnsFailure);
        var service = CreateService(db, new ThrowingChatClient(retryAggregate), collectionId);
        var request = new AskRequest("user1", "شرایط انصراف چیست؟", [collectionId], ConversationId: null, TopK: 5);

        // Act
        var result = await service.AskAsync(request, CancellationToken.None);

        // Assert
        Assert.True(result.Degraded);
        Assert.False(result.NotFound);
        Assert.Null(result.Answer);
        Assert.Single(result.Sources);
        Assert.Equal("rules.pdf", result.Sources[0].FileName);
    }

    [Fact]
    public async Task AskAsync_AggregateExceptionWrappingClientResultException_ReturnsDegradedWithSources()
    {
        // Arrange
        await using var db = CreateDetachedDbContext();
        var collectionId = Guid.NewGuid();
        var retryAggregate = new AggregateException(
            "Retry failed after 4 tries.",
            new ClientResultException("Service unavailable", null));
        var service = CreateService(db, new ThrowingChatClient(retryAggregate), collectionId);
        var request = new AskRequest("user1", "شرایط انصراف چیست؟", [collectionId], ConversationId: null, TopK: 5);

        // Act
        var result = await service.AskAsync(request, CancellationToken.None);

        // Assert
        Assert.True(result.Degraded);
        Assert.False(result.NotFound);
        Assert.Null(result.Answer);
        Assert.Single(result.Sources);
    }

    [Fact]
    public async Task AskAsync_AggregateExceptionWrappingTimeoutException_ReturnsDegradedWithSources()
    {
        // Arrange
        await using var db = CreateDetachedDbContext();
        var collectionId = Guid.NewGuid();
        var retryAggregate = new AggregateException(
            "Retry failed after 4 tries.",
            new TimeoutException("Request timed out"));
        var service = CreateService(db, new ThrowingChatClient(retryAggregate), collectionId);
        var request = new AskRequest("user1", "شرایط انصراف چیست؟", [collectionId], ConversationId: null, TopK: 5);

        // Act
        var result = await service.AskAsync(request, CancellationToken.None);

        // Assert
        Assert.True(result.Degraded);
        Assert.False(result.NotFound);
        Assert.Null(result.Answer);
        Assert.Single(result.Sources);
    }

    [Fact]
    public async Task AskAsync_CallerCancelledWrappedOperationCanceledException_Rethrows()
    {
        // Arrange
        await using var db = CreateDetachedDbContext();
        var collectionId = Guid.NewGuid();
        using var cts = new CancellationTokenSource();
        cts.Cancel();

        var wrappedCancel = new AggregateException(new OperationCanceledException(cts.Token));
        var service = CreateService(db, new ThrowingChatClient(wrappedCancel), collectionId);
        var request = new AskRequest("user1", "شرایط انصراف چیست؟", [collectionId], ConversationId: null, TopK: 5);

        // Act & Assert
        var thrown = await Assert.ThrowsAsync<AggregateException>(() => service.AskAsync(request, cts.Token));
        Assert.IsType<OperationCanceledException>(thrown.InnerException);
    }

    [Fact]
    public async Task AskAsync_CallerCancelledOperationCanceledException_Rethrows()
    {
        // Arrange
        await using var db = CreateDetachedDbContext();
        var collectionId = Guid.NewGuid();
        using var cts = new CancellationTokenSource();
        cts.Cancel();

        var service = CreateService(db, new ThrowingChatClient(new OperationCanceledException(cts.Token)), collectionId);
        var request = new AskRequest("user1", "شرایط انصراف چیست؟", [collectionId], ConversationId: null, TopK: 5);

        // Act & Assert
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => service.AskAsync(request, cts.Token));
    }

    [Fact]
    public async Task AskAsync_NewConversationPersistenceFailure_ReturnsAnswerWithEmptyConversationId()
    {
        // Arrange: detached AppDbContext throws on SaveChangesAsync (no configured provider)
        await using var db = CreateDetachedDbContext();
        var collectionId = Guid.NewGuid();
        var service = CreateService(db, new CallCountingChatClient("پاسخ معتبر از سند [1]."), collectionId);
        var request = new AskRequest("user1", "شرایط انصراف چیست؟", [collectionId], ConversationId: null, TopK: 5);

        // Act
        var result = await service.AskAsync(request, CancellationToken.None);

        // Assert
        Assert.False(result.Degraded);
        Assert.False(result.NotFound);
        Assert.Equal("پاسخ معتبر از سند [1].", result.Answer);
        Assert.Single(result.Sources);
        Assert.Equal(Guid.Empty, result.ConversationId);
    }

    [Fact]
    public void IsDegradedException_NestedAggregateAndInnerExceptionChains_ReturnsTrue()
    {
        var nestedAggregate = new AggregateException(
            new InvalidOperationException("unrelated"),
            new AggregateException(new SocketException((int)SocketError.HostNotFound)));

        var innerChain = new InvalidOperationException(
            "wrapper",
            new AggregateException(new TaskCanceledException("internal timeout")));

        var httpInner = new InvalidOperationException(
            "wrapper",
            new HttpRequestException("connection reset"));

        Assert.True(RagService.IsDegradedException(nestedAggregate, CancellationToken.None));
        Assert.True(RagService.IsDegradedException(innerChain, CancellationToken.None));
        Assert.True(RagService.IsDegradedException(httpInner, CancellationToken.None));
    }

    [Fact]
    public void IsDegradedException_CallerCancelled_ReturnsFalseEvenWhenWrapped()
    {
        using var cts = new CancellationTokenSource();
        cts.Cancel();

        var wrappedCancel = new AggregateException(new OperationCanceledException(cts.Token));
        var wrappedNetwork = new AggregateException(new HttpRequestException("dns failure"));

        Assert.False(RagService.IsDegradedException(wrappedCancel, cts.Token));
        Assert.False(RagService.IsDegradedException(wrappedNetwork, cts.Token));
    }

    [Fact]
    public void IsDegradedException_UnrelatedException_ReturnsFalse()
    {
        var unrelated = new AggregateException(
            new InvalidOperationException("bad state"),
            new ArgumentException("bad arg"));

        Assert.False(RagService.IsDegradedException(unrelated, CancellationToken.None));
    }

    [Theory]
    [InlineData("خط اول\nخط دوم", "خط اول خط دوم")]
    [InlineData("  خط اول\r\n\t  خط دوم  ", "خط اول خط دوم")]
    [InlineData("پرسش\n\nچندخطی\tدرباره آیین نامه", "پرسش چندخطی درباره آیین نامه")]
    public void BuildConversationTitle_NormalizesWhitespace(string question, string expected)
    {
        Assert.Equal(expected, RagService.BuildConversationTitle(question));
    }

    [Fact]
    public void BuildConversationTitle_CollapsesWhitespaceBeforeTruncatingTo60Chars()
    {
        var question = $"{"الف".PadRight(30, 'ب')}\r\n\t  {"ج".PadRight(45, 'د')}";
        var title = RagService.BuildConversationTitle(question);

        Assert.DoesNotContain("\n", title);
        Assert.DoesNotContain("\r", title);
        Assert.DoesNotContain("\t", title);
        Assert.DoesNotContain("  ", title);
        Assert.True(title.Length <= 60);
        Assert.Equal(title.TrimEnd(), title);
        Assert.StartsWith("الف", title);
        Assert.Contains(" ج", title);
    }
}

internal sealed class ThrowingChatClient(Exception exception) : IChatClient
{
    public ChatClientMetadata Metadata => new(nameof(ThrowingChatClient));

    public Task<ChatResponse> GetResponseAsync(
        IEnumerable<ChatMessage> messages,
        ChatOptions? options = null,
        CancellationToken cancellationToken = default)
    {
        throw exception;
    }

    public IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(
        IEnumerable<ChatMessage> messages,
        ChatOptions? options = null,
        CancellationToken cancellationToken = default)
    {
        throw exception;
    }

    public object? GetService(Type serviceType, object? serviceKey = null)
    {
        return serviceKey == null && serviceType.IsInstanceOfType(this) ? this : null;
    }

    public void Dispose()
    {
    }
}

internal sealed class ScriptedStreamingChatClient(
    Func<IEnumerable<ChatMessage>, CancellationToken, IAsyncEnumerable<ChatResponseUpdate>> streamHandler,
    Func<string, CancellationToken, Task<string>>? rewriteHandler = null) : IChatClient
{
    public ChatClientMetadata Metadata => new(nameof(ScriptedStreamingChatClient));

    public async Task<ChatResponse> GetResponseAsync(
        IEnumerable<ChatMessage> messages,
        ChatOptions? options = null,
        CancellationToken cancellationToken = default)
    {
        var userText = messages.LastOrDefault(m => m.Role == ChatRole.User)?.Text ?? string.Empty;
        if (rewriteHandler is not null && userText.Contains("FOLLOW_UP_QUESTION:", StringComparison.Ordinal))
        {
            var rewritten = await rewriteHandler(userText, cancellationToken).ConfigureAwait(false);
            return new ChatResponse(new ChatMessage(ChatRole.Assistant, rewritten));
        }

        var sb = new System.Text.StringBuilder();
        await foreach (var update in streamHandler(messages, cancellationToken).ConfigureAwait(false))
        {
            sb.Append(update.Text);
        }

        return new ChatResponse(new ChatMessage(ChatRole.Assistant, sb.ToString()));
    }

    public IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(
        IEnumerable<ChatMessage> messages,
        ChatOptions? options = null,
        CancellationToken cancellationToken = default)
    {
        return streamHandler(messages, cancellationToken);
    }

    public object? GetService(Type serviceType, object? serviceKey = null)
    {
        return serviceKey == null && serviceType.IsInstanceOfType(this) ? this : null;
    }

    public void Dispose()
    {
    }
}

internal sealed class StubRetriever(RetrievalResult result) : IRetriever
{
    public Task<RetrievalResult> RetrieveAsync(
        string question,
        IReadOnlyCollection<Guid> collectionIds,
        int? topK,
        CancellationToken ct)
    {
        return Task.FromResult(result);
    }
}

internal sealed class RecordingRetriever(RetrievalResult result) : IRetriever
{
    public List<string> RecordedQuestions { get; } = [];

    public Task<RetrievalResult> RetrieveAsync(
        string question,
        IReadOnlyCollection<Guid> collectionIds,
        int? topK,
        CancellationToken ct)
    {
        RecordedQuestions.Add(question);
        return Task.FromResult(result);
    }
}

internal sealed class RecordingMultiTurnChatClient(
    Func<string, CancellationToken, Task<string>> rewriteHandler,
    string answerResponse) : IChatClient
{
    public List<string> Calls { get; } = [];
    public ChatClientMetadata Metadata => new(nameof(RecordingMultiTurnChatClient));

    public async Task<ChatResponse> GetResponseAsync(
        IEnumerable<ChatMessage> messages,
        ChatOptions? options = null,
        CancellationToken cancellationToken = default)
    {
        var userText = messages.LastOrDefault(m => m.Role == ChatRole.User)?.Text ?? string.Empty;
        Calls.Add(userText);

        var responseText = userText.Contains("FOLLOW_UP_QUESTION:", StringComparison.Ordinal)
            ? await rewriteHandler(userText, cancellationToken).ConfigureAwait(false)
            : answerResponse;

        return new ChatResponse(new ChatMessage(ChatRole.Assistant, responseText));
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

internal sealed class StubAccessService(IReadOnlyCollection<Guid> readableIds) : IAccessService
{
    public Task<IReadOnlyCollection<Guid>> GetReadableCollectionIdsAsync(
        string userId,
        IReadOnlyCollection<Guid>? requested,
        CancellationToken ct)
    {
        var filtered = requested != null && requested.Count > 0
            ? readableIds.Where(requested.Contains).ToList()
            : readableIds.ToList();
        return Task.FromResult<IReadOnlyCollection<Guid>>(filtered);
    }

    public Task<CollectionRole?> GetCollectionRoleAsync(string userId, Guid collectionId, CancellationToken ct)
    {
        var role = readableIds.Contains(collectionId) ? CollectionRole.Viewer : (CollectionRole?)null;
        return Task.FromResult(role);
    }

    public Task EnsureAccessAsync(string userId, Guid collectionId, CollectionRole requiredRole, CancellationToken ct, string notFoundMessage = "Collection was not found or is not visible.")
    {
        if (!readableIds.Contains(collectionId))
        {
            throw new DocSearch.Application.Exceptions.NotFoundException(notFoundMessage);
        }
        return Task.CompletedTask;
    }
}

internal sealed class CallCountingChatClient(string responseText) : IChatClient
{
    public int CallCount { get; private set; }
    public ChatClientMetadata Metadata => new(nameof(CallCountingChatClient));

    public Task<ChatResponse> GetResponseAsync(
        IEnumerable<ChatMessage> messages,
        ChatOptions? options = null,
        CancellationToken cancellationToken = default)
    {
        CallCount++;
        return Task.FromResult(new ChatResponse(new ChatMessage(ChatRole.Assistant, responseText)));
    }

    public async IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(
        IEnumerable<ChatMessage> messages,
        ChatOptions? options = null,
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        CallCount++;
        yield return new ChatResponseUpdate { Role = ChatRole.Assistant, Contents = [new TextContent(responseText)] };
    }

    public object? GetService(Type serviceType, object? serviceKey = null)
    {
        return serviceKey == null && serviceType.IsInstanceOfType(this) ? this : null;
    }

    public void Dispose()
    {
    }
}
