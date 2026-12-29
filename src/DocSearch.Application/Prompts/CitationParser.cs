using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using DocSearch.Application.Abstractions;

namespace DocSearch.Application.Prompts;

public sealed partial class CitationParser : ICitationParser
{
    private const int _maxSnippetLength = 300;

    [GeneratedRegex(@"\[(.*?)\]", RegexOptions.CultureInvariant)]
    private static partial Regex BracketRegex();

    [GeneratedRegex(@"[ \t]{2,}", RegexOptions.CultureInvariant)]
    private static partial Regex MultiHorizontalSpaceRegex();

    [GeneratedRegex(@"[ \t]+([.،:])", RegexOptions.CultureInvariant)]
    private static partial Regex SpaceBeforePunctuationRegex();

    [GeneratedRegex(@"^[ \t]*(?<fence>`{3,}|~{3,})(?<info>.*)$", RegexOptions.CultureInvariant)]
    private static partial Regex CodeFenceOpenRegex();

    [GeneratedRegex(@"^\|?[ \t]*:?-{1,}:?[ \t]*(\|[ \t]*:?-{1,}:?[ \t]*)*\|?$", RegexOptions.CultureInvariant)]
    private static partial Regex TableSeparatorLineRegex();

    public ParsedCitationsResult ParseAndValidate(
        string answer,
        IReadOnlyList<ScoredChunk> availableChunks)
    {
        if (string.IsNullOrWhiteSpace(answer))
        {
            return new ParsedCitationsResult(string.Empty, [], false);
        }

        ArgumentNullException.ThrowIfNull(availableChunks);

        var maxValidIndex = availableChunks.Count;

        // First pass: identify all valid cited chunk indices in order of appearance
        var citedIndexOrder = new List<int>();
        var citedIndexSet = new HashSet<int>();

        var bracketMatches = BracketRegex().Matches(answer);
        foreach (Match match in bracketMatches)
        {
            var content = match.Groups[1].Value;
            var parts = content.Split([',', '،'], StringSplitOptions.RemoveEmptyEntries);

            foreach (var part in parts)
            {
                var trimmed = part.Trim();
                // Strictly parse ASCII digits only - Persian digits or non-digits fail
                if (int.TryParse(trimmed, NumberStyles.None, CultureInfo.InvariantCulture, out var index))
                {
                    if (index >= 1 && index <= maxValidIndex)
                    {
                        if (citedIndexSet.Add(index))
                        {
                            citedIndexOrder.Add(index);
                        }
                    }
                }
            }
        }

        // Build mapping from original chunk index -> sequential 1-based index
        // e.g., if LLM cited [2], map 2 -> 1
        var renumberMap = new Dictionary<int, int>();
        for (var i = 0; i < citedIndexOrder.Count; i++)
        {
            renumberMap[citedIndexOrder[i]] = i + 1;
        }

        // Second pass: rewrite or strip brackets in the answer text
        var cleanedAnswer = BracketRegex().Replace(answer, match =>
        {
            var content = match.Groups[1].Value;
            var parts = content.Split([',', '،'], StringSplitOptions.RemoveEmptyEntries);
            var validRenumberedIndices = new List<int>();

            foreach (var part in parts)
            {
                var trimmed = part.Trim();
                if (int.TryParse(trimmed, NumberStyles.None, CultureInfo.InvariantCulture, out var index))
                {
                    if (index >= 1 && index <= maxValidIndex && renumberMap.TryGetValue(index, out var renumbered))
                    {
                        validRenumberedIndices.Add(renumbered);
                    }
                }
            }

            if (validRenumberedIndices.Count == 0)
            {
                // Strip completely (no valid citations in this bracket)
                return string.Empty;
            }

            // Return renumbered bracket (e.g. "[1]" or "[1, 2]")
            return $"[{string.Join(", ", validRenumberedIndices)}]";
        });

        // Normalize line endings and clean up spaces/dangling punctuation without flattening Markdown
        cleanedAnswer = CleanUpDanglingPunctuation(cleanedAnswer);

        // Build Sources list
        var sources = new List<SourceCitation>();
        for (var i = 0; i < citedIndexOrder.Count; i++)
        {
            var origIndex = citedIndexOrder[i];
            var newIndex = i + 1;
            var chunk = availableChunks[origIndex - 1];

            var snippet = CreateSnippet(chunk.Text, _maxSnippetLength);
            sources.Add(new SourceCitation(
                Index: newIndex,
                DocumentId: chunk.DocumentId,
                FileName: chunk.FileName,
                Page: chunk.PageStart,
                SectionTitle: chunk.SectionTitle,
                Snippet: snippet,
                Score: chunk.VectorScore));
        }

        var hasCitations = sources.Count > 0;
        return new ParsedCitationsResult(cleanedAnswer, sources, hasCitations);
    }

    public static string CreateSnippet(string text, int maxLength = _maxSnippetLength)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return string.Empty;
        }

        var trimmed = text.Trim();
        if (trimmed.Length <= maxLength)
        {
            return trimmed;
        }

        var lastSpace = trimmed.LastIndexOf(' ', maxLength);
        if (lastSpace > 0)
        {
            return trimmed[..lastSpace].TrimEnd() + "…";
        }

        return trimmed[..maxLength].TrimEnd() + "…";
    }

    private static string CleanUpDanglingPunctuation(string text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return string.Empty;
        }

        // Normalize CRLF and CR line endings to LF before line-based processing
        text = text.Replace("\r\n", "\n", StringComparison.Ordinal)
                   .Replace("\r", "\n", StringComparison.Ordinal);

        var lines = text.Split('\n');
        var cleanedLines = new List<string>(lines.Length);
        var fenceChar = '\0';
        var fenceLength = 0;
        var emptyLineCount = 0;

        foreach (var line in lines)
        {
            if (fenceChar != '\0')
            {
                // Preserve fenced code block lines verbatim (indentation, spacing, blank lines, punctuation)
                cleanedLines.Add(line);
                emptyLineCount = 0;

                if (IsClosingCodeFence(line, fenceChar, fenceLength))
                {
                    fenceChar = '\0';
                    fenceLength = 0;
                }

                continue;
            }

            var fenceOpen = CodeFenceOpenRegex().Match(line);
            if (fenceOpen.Success)
            {
                var fence = fenceOpen.Groups["fence"].Value;
                var info = fenceOpen.Groups["info"].Value;
                if (fence[0] != '`' || !info.Contains('`', StringComparison.Ordinal))
                {
                    fenceChar = fence[0];
                    fenceLength = fence.Length;
                    cleanedLines.Add(line);
                    emptyLineCount = 0;
                    continue;
                }
            }

            var contentStart = 0;
            while (contentStart < line.Length && (line[contentStart] == ' ' || line[contentStart] == '\t'))
            {
                contentStart++;
            }

            var indent = line[..contentStart];
            var content = line[contentStart..];

            // Clean up any empty brackets that might remain outside code fences
            content = content.Replace("[]", string.Empty, StringComparison.Ordinal);
            content = content.Replace("[ ]", string.Empty, StringComparison.Ordinal);
            content = content.Trim();

            if (content.Length == 0)
            {
                // Collapse 3+ consecutive newlines down to \n\n (at most one blank line)
                emptyLineCount++;
                if (emptyLineCount == 1)
                {
                    cleanedLines.Add(string.Empty);
                }

                continue;
            }

            emptyLineCount = 0;

            // Collapse only horizontal whitespace inside content, preserving leading indentation
            content = MultiHorizontalSpaceRegex().Replace(content, " ");

            // Remove horizontal whitespace before closing punctuation without touching table alignment rows
            if (!TableSeparatorLineRegex().IsMatch(content))
            {
                content = SpaceBeforePunctuationRegex().Replace(content, "$1");
            }

            content = content.TrimEnd(' ', '\t');
            cleanedLines.Add(indent + content);
        }

        return string.Join('\n', cleanedLines).Trim();
    }

    private static bool IsClosingCodeFence(string line, char fenceChar, int minLength)
    {
        var index = 0;
        while (index < line.Length && (line[index] == ' ' || line[index] == '\t'))
        {
            index++;
        }

        var count = 0;
        while (index < line.Length && line[index] == fenceChar)
        {
            count++;
            index++;
        }

        if (count < minLength)
        {
            return false;
        }

        while (index < line.Length)
        {
            if (line[index] != ' ' && line[index] != '\t')
            {
                return false;
            }

            index++;
        }

        return true;
    }
}
