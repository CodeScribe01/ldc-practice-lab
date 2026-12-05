using LdcApp.Core.Typing;

namespace LdcApp.Core.Tests.Typing;

/// <summary>Focused behaviour tests for TypingEvaluator / TypingAligner (the shared vectors cover the full outputs).</summary>
public class TypingEvaluatorTests
{
    private static TypingEvaluation English(string passage, string typed, double elapsedSeconds = 60) =>
        TypingEvaluator.Evaluate(new TypingEvaluationInput(passage, typed, TypingLanguage.English, TypingScoringRules.EnglishOfficial2026, elapsedSeconds));

    private static TypingEvaluation Hindi(string passage, string typed, double elapsedSeconds = 60) =>
        TypingEvaluator.Evaluate(new TypingEvaluationInput(passage, typed, TypingLanguage.Hindi, TypingScoringRules.HindiOfficial2026, elapsedSeconds));

    [Fact]
    public void ExactMatch_ScoresEveryWord()
    {
        var e = English("the quick brown fox", "the quick brown fox");

        Assert.Equal(4, e.CorrectWords);
        Assert.Equal(0.2, e.Marks);
        Assert.Equal(100, e.AccuracyPercent);
        Assert.Equal(4, e.GrossWpm);
        Assert.Equal(4, e.NetWpm);
        Assert.All(e.Operations, op => Assert.Equal(AlignmentKind.Correct, op.Kind));
        Assert.Empty(e.ErrorCounts);
        Assert.Equal(TypingEvaluator.EngineVersion, e.EngineVersion);
    }

    [Theory]
    [InlineData("The", "the", TypingErrorType.Case)]
    [InlineData("India,", "India", TypingErrorType.Punctuation)]
    [InlineData("India,", "india", TypingErrorType.Punctuation)]
    [InlineData("book", "boook", TypingErrorType.RepeatedKeystroke)]
    [InlineData("book", "bok", TypingErrorType.Spelling)]
    public void ClassifiesEnglishSubstitutions(string expected, string typed, TypingErrorType error) =>
        Assert.Equal(error, TypingEvaluator.ClassifySubstitution(expected, typed, TypingLanguage.English));

    [Theory]
    [InlineData("dh", "dk", TypingErrorType.Matra)] // की typed as का
    [InlineData("gSA", "gS", TypingErrorType.Punctuation)] // है। without the purna viram
    [InlineData("D;k", "d;k", TypingErrorType.Spelling)] // क्या typed with a full क
    [InlineData("djuk", "djjuk", TypingErrorType.RepeatedKeystroke)]
    [InlineData("The", "the", TypingErrorType.Spelling)] // DevLys keys are case-sensitive: no case errors in Hindi
    public void ClassifiesHindiSubstitutions(string expected, string typed, TypingErrorType error) =>
        Assert.Equal(error, TypingEvaluator.ClassifySubstitution(expected, typed, TypingLanguage.Hindi));

    [Fact]
    public void MergedWords_CountEachPassageWordAsIncorrect()
    {
        var e = English("to be or not", "tobe or not");

        var op = e.Operations[0];
        Assert.Equal(AlignmentKind.SpacingMerged, op.Kind);
        Assert.Equal(TypingErrorType.Spacing, op.Error);
        Assert.Equal((0, 2, 0, 1), (op.RefIndex, op.RefCount, op.TypedIndex, op.TypedCount));
        Assert.Equal("to be", op.Expected);
        Assert.Equal(2, e.IncorrectWords);
        Assert.Equal(1, e.SpacingErrors);
        Assert.Equal(2, e.CorrectWords);
    }

    [Fact]
    public void SplitWord_IsOneSpacingError()
    {
        var e = English("today is fine", "to day is fine");

        var op = e.Operations[0];
        Assert.Equal(AlignmentKind.SpacingSplit, op.Kind);
        Assert.Equal((0, 1, 0, 2), (op.RefIndex, op.RefCount, op.TypedIndex, op.TypedCount));
        Assert.Equal("to day", op.Typed);
        Assert.Equal(1, e.IncorrectWords);
        Assert.Equal(1, e.SpacingErrors);
        Assert.Equal(2, e.CorrectWords);
    }

    [Fact]
    public void StoppingEarly_LeavesTheRestNotAttempted()
    {
        var e = English("one two three four five six", "one two three");

        Assert.Equal(
            [AlignmentKind.Correct, AlignmentKind.Correct, AlignmentKind.Correct, AlignmentKind.NotAttempted, AlignmentKind.NotAttempted, AlignmentKind.NotAttempted],
            e.Operations.Select(o => o.Kind));
        Assert.Equal(3, e.NotAttemptedWords);
        Assert.Equal(0, e.MissedWords);
        Assert.Equal(100, e.AccuracyPercent);
    }

    [Fact]
    public void SkippedWord_IsMissed()
    {
        var e = English("one two three four", "one three four");

        Assert.Equal(1, e.MissedWords);
        Assert.Equal(3, e.CorrectWords);
        var missed = Assert.Single(e.Operations, o => o.Kind == AlignmentKind.Missed);
        Assert.Equal(("two", TypingErrorType.Omission), (missed.Expected, missed.Error));
    }

    [Fact]
    public void RepeatOfAnEarlierPhrase_IsMarkedRepeatedWord()
    {
        // The candidate's eye jumped back and "on a" was typed again after "computer".
        var e = English("the test on a computer is easy", "the test on a computer on a is easy");

        Assert.Equal(7, e.CorrectWords);
        Assert.Equal(2, e.ExtraWords);
        Assert.Equal(2, e.RepeatedWords);
        Assert.Equal(2, e.ErrorCounts[TypingErrorType.RepeatedWord]);
    }

    [Fact]
    public void WordTypedTwiceInARow_IsARepeatedWord()
    {
        // On a tie the aligner makes the FIRST copy the extra one; it must still be recognised as a repeat.
        var e = English("the cat sat", "the cat cat sat");

        var extra = Assert.Single(e.Operations, o => o.Kind == AlignmentKind.Extra);
        Assert.Equal(TypingErrorType.RepeatedWord, extra.Error);
        Assert.Equal(3, e.CorrectWords);
        Assert.Equal(1, e.ExtraWords);
        Assert.Equal(1, e.RepeatedWords);
        Assert.Equal(0.15, e.Marks);
    }

    [Fact]
    public void WordTypedThreeTimesInARow_FlagsBothExtraCopies()
    {
        var e = English("the cat sat", "the cat cat cat sat");

        Assert.Equal(3, e.CorrectWords);
        Assert.Equal(2, e.ExtraWords);
        Assert.Equal(2, e.RepeatedWords);
        Assert.All(e.Operations.Where(o => o.Kind == AlignmentKind.Extra), o => Assert.Equal(TypingErrorType.RepeatedWord, o.Error));
        Assert.Equal(0.15, e.Marks);
    }

    [Theory]
    [InlineData("the test on a computer is easy", "the test on a computer on a computer is easy", 3)] // phrase typed twice
    [InlineData("the test on a computer is easy", "the test on a on a on a computer is easy", 4)] // phrase typed three times
    [InlineData("the test on a computer is easy", "the test on a computer on a cmputer is easy", 0)] // second copy differs: not a repeat
    public void PhraseTypedAgainInARow_IsRepeated(string passage, string typed, int repeated)
    {
        var e = English(passage, typed);

        Assert.Equal(7, e.CorrectWords);
        Assert.Equal(repeated, e.RepeatedWords);
        Assert.Equal(0.35, e.Marks);
    }

    [Fact]
    public void ExtraWordsThatAreNotRepeats_StayExtraWords()
    {
        var e = English("the test on a computer is easy", "the test on a new computer is very easy");

        Assert.Equal(2, e.ExtraWords);
        Assert.Equal(0, e.RepeatedWords);
        Assert.Equal(2, e.ErrorCounts[TypingErrorType.ExtraWord]);
    }

    [Fact]
    public void HindiRephAnusvaraOrder_IsNormalised()
    {
        // कर्मों से typed with the anusvara key before the reph key.
        var e = Hindi("deksZa ls", "deksaZ ls");

        Assert.Equal(2, e.CorrectWords);
        Assert.Equal("deksZa", e.Operations[0].Typed);
    }

    [Fact]
    public void Marks_AreCappedAtMaxMarks()
    {
        var e = TypingEvaluator.Evaluate(new TypingEvaluationInput("a b c d e", "a b c d e", TypingLanguage.English, new TypingScoringRules(1, 3, 2), 60));

        Assert.Equal(3, e.Marks);
        Assert.True(e.Qualified);
    }

    [Fact]
    public void Rounding_IsBankersRounding()
    {
        var e = TypingEvaluator.Evaluate(new TypingEvaluationInput("one two three", "one", TypingLanguage.English, new TypingScoringRules(0.03125, 25, 9), 240));

        Assert.Equal(0.0312, e.Marks); // 0.03125 -> 312.5 -> 312
        Assert.Equal(0.2, e.NetWpm); // 1 word in 4 minutes = 0.25 -> 0.2
        Assert.Equal(0.2, e.GrossWpm);
    }

    [Theory]
    [InlineData(144, 9.0, true)]
    [InlineData(143, 8.9375, false)]
    public void HindiOfficialRules_QualifyAt144CorrectWords(int typedWords, double marks, bool qualified)
    {
        var passage = string.Join(' ', Enumerable.Repeat("dk;Z", 150));
        var e = Hindi(passage, string.Join(' ', Enumerable.Repeat("dk;Z", typedWords)), 600);

        Assert.Equal(typedWords, e.CorrectWords);
        Assert.Equal(marks, e.Marks);
        Assert.Equal(qualified, e.Qualified);
    }

    [Fact]
    public void EmptyAttempt_LeavesEveryWordNotAttempted()
    {
        var e = English("one two three", "   ");

        Assert.Equal(0, e.TypedWords);
        Assert.Equal(3, e.NotAttemptedWords);
        Assert.Equal(0, e.Marks);
        Assert.Equal(0, e.AccuracyPercent);
        Assert.Equal(0, e.GrossWpm);
        Assert.False(e.Qualified);
    }

    [Fact]
    public void TypingMoreWordsThanThePassage_AlignsEveryTypedWord()
    {
        // 120 typed words against 3 passage words: the band widens to m - n + 10 so all of them are aligned.
        var e = English("one two three", string.Join(' ', Enumerable.Repeat("one two three", 40)));

        Assert.Equal(120, e.TypedWords);
        Assert.Equal(3, e.CorrectWords);
        Assert.Equal(117, e.ExtraWords);
        Assert.Equal(120, e.Operations.Sum(o => o.TypedCount));
    }

    [Fact]
    public void ExtraSpaces_CountWhitespaceBeyondSingleSeparators()
    {
        Assert.Equal(0, TypingEvaluator.CountExtraSpaces("a b c"));
        Assert.Equal(2, TypingEvaluator.CountExtraSpaces("  a b c"));
        Assert.Equal(1, TypingEvaluator.CountExtraSpaces("a  b"));
        Assert.Equal(1, TypingEvaluator.CountExtraSpaces("a\r\nb"));
        Assert.Equal(0, TypingEvaluator.CountExtraSpaces("a b   ")); // trailing whitespace is not counted
    }

    [Fact]
    public void Tokenize_SplitsOnDotNetWhitespaceOnly()
    {
        var text = $"a{(char)0xA0}b{(char)0x85}c{(char)0x3000}d";
        Assert.Equal(["a", "b", "c", "d"], TypingEvaluator.Tokenize(text));

        // Zero-width characters (BOM, ZWSP) are not separators, unlike JavaScript's \s for U+FEFF.
        Assert.Single(TypingEvaluator.Tokenize($"a{(char)0xFEFF}b{(char)0x200B}c"));
    }

    [Fact]
    public void SubstitutionCost_PrefersSimilarWords()
    {
        Assert.Equal(0, TypingAligner.SubstitutionCost("word", "word"));
        Assert.Equal(0.625, TypingAligner.SubstitutionCost("word", "ward")); // 0.5 + 0.5 * 1/4
        Assert.Equal(1, TypingAligner.SubstitutionCost("abc", "xyz"));
        Assert.Equal(3, TypingAligner.Levenshtein("kitten", "sitting"));
    }
}
