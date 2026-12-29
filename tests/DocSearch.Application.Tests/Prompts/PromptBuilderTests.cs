using DocSearch.Application.Abstractions;
using DocSearch.Application.Chunking;
using DocSearch.Application.Options;
using DocSearch.Application.Prompts;
using DocSearch.Domain;
using Xunit;

namespace DocSearch.Application.Tests.Prompts;

public sealed class PromptBuilderTests
{
    private readonly PromptBuilder _builder;

    public PromptBuilderTests()
    {
        var options = Microsoft.Extensions.Options.Options.Create(new ChunkingOptions());
        var tokenCounter = new HeuristicTokenCounter(options);
        _builder = new PromptBuilder(tokenCounter);
    }

    [Fact]
    public void BuildPrompt_FormatsContextWithNumberingAndMetadata()
    {
        var chunks = new List<ScoredChunk>
        {
            new(
                ChunkId: Guid.NewGuid(),
                DocumentId: Guid.NewGuid(),
                FileName: "aeen-name.pdf",
                PageStart: 12,
                PageEnd: 12,
                SectionTitle: "ماده ۱۲",
                Text: "حداکثر واحد مجاز در ترم ۲۰ واحد است.",
                VectorScore: 0.85,
                FtsScore: null,
                FusedScore: 0.85),
            new(
                ChunkId: Guid.NewGuid(),
                DocumentId: Guid.NewGuid(),
                FileName: "tabsarah.pdf",
                PageStart: 3,
                PageEnd: 5,
                SectionTitle: null,
                Text: "دانشجویان ممتاز می‌توانند تا ۲۴ واحد اخذ نمایند.",
                VectorScore: 0.75,
                FtsScore: null,
                FusedScore: 0.75)
        };

        var result = _builder.BuildPrompt("تعداد واحد مجاز چند است؟", chunks, maxContextTokens: 4000);

        Assert.Contains("[1] (file: aeen-name.pdf, page: 12, section: ماده ۱۲)", result.UserPrompt);
        Assert.Contains("حداکثر واحد مجاز در ترم ۲۰ واحد است.", result.UserPrompt);

        Assert.Contains("[2] (file: tabsarah.pdf, page: 3-5, section: —)", result.UserPrompt);
        Assert.Contains("دانشجویان ممتاز می‌توانند تا ۲۴ واحد اخذ نمایند.", result.UserPrompt);

        Assert.Contains("QUESTION: تعداد واحد مجاز چند است؟", result.UserPrompt);
        Assert.Contains("You are an assistant that answers questions about institutional documents.", result.SystemPrompt);
        Assert.Equal(2, result.IncludedChunks.Count);
    }

    [Fact]
    public void BuildPrompt_RespectsContextTokenBudget_AndAlwaysIncludesAtLeastFirstChunk()
    {
        var chunks = new List<ScoredChunk>
        {
            new(
                ChunkId: Guid.NewGuid(),
                DocumentId: Guid.NewGuid(),
                FileName: "doc1.pdf",
                PageStart: 1,
                PageEnd: 1,
                SectionTitle: "Section 1",
                Text: "این یک متن طولانی است که چندین کلمه دارد تا حجم توکن آن محاسبه شود.",
                VectorScore: 0.9,
                FtsScore: null,
                FusedScore: 0.9),
            new(
                ChunkId: Guid.NewGuid(),
                DocumentId: Guid.NewGuid(),
                FileName: "doc2.pdf",
                PageStart: 2,
                PageEnd: 2,
                SectionTitle: "Section 2",
                Text: "بخش دوم متن که به علت بودجه ناکافی توکن نباید در خروجی گنجانده شود.",
                VectorScore: 0.8,
                FtsScore: null,
                FusedScore: 0.8)
        };

        // Budget of 1 token is smaller than chunk 1, but chunk 1 MUST still be included
        var result = _builder.BuildPrompt("سوال تست؟", chunks, maxContextTokens: 1);

        Assert.Single(result.IncludedChunks);
        Assert.Equal(chunks[0].ChunkId, result.IncludedChunks[0].ChunkId);
        Assert.Contains("[1]", result.UserPrompt);
        Assert.DoesNotContain("[2]", result.UserPrompt);
    }

    [Fact]
    public void BuildPrompt_ThrowsOnEmptyQuestion()
    {
        Assert.Throws<ArgumentException>(() => _builder.BuildPrompt("   ", [], maxContextTokens: 1000));
    }

    [Fact]
    public void BuildPrompt_EmptyOrNullHistory_MatchesSingleTurnFormatExactly()
    {
        var chunks = new List<ScoredChunk>
        {
            new(Guid.NewGuid(), Guid.NewGuid(), "doc.pdf", 1, 1, "ماده ۱", "متن نمونه", 0.9, null, 0.9)
        };

        var singleTurn = _builder.BuildPrompt("سوال اول؟", chunks, maxContextTokens: 4000, promptVersion: "v1");
        var withNull = _builder.BuildPrompt("سوال اول؟", chunks, maxContextTokens: 4000, promptVersion: "v1", history: null);
        var withEmpty = _builder.BuildPrompt("سوال اول؟", chunks, maxContextTokens: 4000, promptVersion: "v1", history: []);

        Assert.Equal(singleTurn.SystemPrompt, withNull.SystemPrompt);
        Assert.Equal(singleTurn.UserPrompt, withNull.UserPrompt);
        Assert.Equal(singleTurn.SystemPrompt, withEmpty.SystemPrompt);
        Assert.Equal(singleTurn.UserPrompt, withEmpty.UserPrompt);
        Assert.DoesNotContain("CONVERSATION_HISTORY", singleTurn.UserPrompt);
    }

    [Fact]
    public void BuildPrompt_WithHistory_IncludesFramedHistoryBeforeContextAndQuestion()
    {
        var chunks = new List<ScoredChunk>
        {
            new(Guid.NewGuid(), Guid.NewGuid(), "rules.pdf", 4, 4, "ماده ۵", "حداقل معدل مشروطی ۱۲ است.", 0.88, null, 0.88)
        };
        var history = new List<ConversationHistoryMessage>
        {
            new(MessageRole.User, "حداقل معدل مشروطی کارشناسی چیست؟"),
            new(MessageRole.Assistant, "حداقل معدل مشروطی در مقطع کارشناسی ۱۲ است [1].")
        };

        var result = _builder.BuildPrompt("برای کارشناسی ارشد چطور؟", chunks, maxContextTokens: 4000, promptVersion: "v1", history);

        var historyIdx = result.UserPrompt.IndexOf("CONVERSATION_HISTORY", StringComparison.Ordinal);
        var contextIdx = result.UserPrompt.IndexOf("CONTEXT:", StringComparison.Ordinal);
        var questionIdx = result.UserPrompt.IndexOf("QUESTION:", StringComparison.Ordinal);

        Assert.True(historyIdx >= 0);
        Assert.True(historyIdx < contextIdx);
        Assert.True(contextIdx < questionIdx);
        Assert.Contains("NOT a factual source", result.UserPrompt);
        Assert.Contains("User: حداقل معدل مشروطی کارشناسی چیست؟", result.UserPrompt);
        Assert.Contains("Assistant: حداقل معدل مشروطی در مقطع کارشناسی ۱۲ است.", result.UserPrompt);
        Assert.DoesNotContain("است [1].", result.UserPrompt);
        Assert.Contains("QUESTION: برای کارشناسی ارشد چطور؟", result.UserPrompt);
    }

    [Fact]
    public void BuildPrompt_WithHistory_StripsCitationsFromAssistantOnly_AndSkipsBlankMessages()
    {
        var chunks = new List<ScoredChunk>
        {
            new(Guid.NewGuid(), Guid.NewGuid(), "rules.pdf", 1, 1, null, "متن آیین‌نامه", 0.8, null, 0.8)
        };
        var history = new List<ConversationHistoryMessage>
        {
            new(MessageRole.User, "بند [1] چه می‌گوید؟"),
            new(MessageRole.Assistant, "   "),
            new(MessageRole.Assistant, "[1] [2، 3]"),
            new(MessageRole.Assistant, "مطابق آیین‌نامه [1][2] و همچنین [3, 4] مجاز است.")
        };

        var result = _builder.BuildPrompt("ادامه؟", chunks, maxContextTokens: 4000, promptVersion: "v1", history);

        Assert.Contains("User: بند [1] چه می‌گوید؟", result.UserPrompt);
        Assert.Contains("Assistant: مطابق آیین‌نامه و همچنین مجاز است.", result.UserPrompt);
        Assert.DoesNotContain("[2، 3]", result.UserPrompt);
        Assert.DoesNotContain("[3, 4]", result.UserPrompt);
    }

    [Fact]
    public void BuildPrompt_WithHistory_TruncatesSafelyWithoutSplittingSurrogatePair()
    {
        var chunks = new List<ScoredChunk>
        {
            new(Guid.NewGuid(), Guid.NewGuid(), "doc.pdf", 1, 1, null, "متن کوتاه", 0.8, null, 0.8)
        };
        var prefix = new string('آ', 9);
        var emoji = "\U0001F4D6"; // 2 UTF-16 code units (surrogate pair)
        var history = new List<ConversationHistoryMessage>
        {
            new(MessageRole.User, prefix + emoji + " ادامه متن")
        };

        var result = _builder.BuildPrompt("سوال؟", chunks, maxContextTokens: 4000, promptVersion: "v1", history, maxHistoryCharsPerMessage: 10);

        Assert.Contains("User: " + prefix + "…", result.UserPrompt);
        Assert.DoesNotContain(emoji, result.UserPrompt);
    }

    [Fact]
    public void BuildPrompt_WithLongHistory_DoesNotReduceContextChunkBudget()
    {
        var chunks = new List<ScoredChunk>
        {
            new(Guid.NewGuid(), Guid.NewGuid(), "doc1.pdf", 1, 1, null, "متن سند اول با طول متوسط.", 0.9, null, 0.9),
            new(Guid.NewGuid(), Guid.NewGuid(), "doc2.pdf", 2, 2, null, "متن سند دوم با طول متوسط.", 0.8, null, 0.8)
        };
        var history = new List<ConversationHistoryMessage>
        {
            new(MessageRole.User, new string('س', 400)),
            new(MessageRole.Assistant, new string('پ', 400))
        };

        var result = _builder.BuildPrompt("سوال؟", chunks, maxContextTokens: 4000, promptVersion: "v1", history, maxHistoryCharsPerMessage: 500);

        Assert.Equal(2, result.IncludedChunks.Count);
    }

    [Fact]
    public void BuildRewritePrompt_FormatsHistoryAndFollowUpWithRewriteSystemPrompt()
    {
        var history = new List<ConversationHistoryMessage>
        {
            new(MessageRole.User, "حداکثر واحد مجاز کارشناسی چند است؟"),
            new(MessageRole.Assistant, "۲۰ واحد مجاز است [1].")
        };

        var rewrite = _builder.BuildRewritePrompt("برای ارشد چطور؟", history, maxHistoryCharsPerMessage: 500);

        Assert.Contains("query rewriting assistant", rewrite.SystemPrompt);
        Assert.Contains("CONVERSATION_HISTORY:", rewrite.UserPrompt);
        Assert.Contains("User: حداکثر واحد مجاز کارشناسی چند است؟", rewrite.UserPrompt);
        Assert.Contains("Assistant: ۲۰ واحد مجاز است.", rewrite.UserPrompt);
        Assert.DoesNotContain("[1]", rewrite.UserPrompt);
        Assert.Contains("FOLLOW_UP_QUESTION: برای ارشد چطور؟", rewrite.UserPrompt);
    }
}
