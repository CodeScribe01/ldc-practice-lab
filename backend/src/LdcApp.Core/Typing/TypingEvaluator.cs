using System.Text;

namespace LdcApp.Core.Typing;

/// <summary>
/// Evaluates a typing attempt. Official marks = correct words × marks-per-word (capped at max marks).
/// Hindi text is compared as the raw DevLys 010 keystroke string (see docs/official-exam-spec.md): two
/// words that look identical on screen but were typed with different keys are different words.
/// </summary>
public static class TypingEvaluator
{
    public const string EngineVersion = "typing-dp-1.0";

    private const string EnglishPunctuation = "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~";

    // DevLys 010 / Remington keys that produce punctuation: A=। ]=, \=? &=- -=. !=! ^=‘ *=’ (=; @=/
    private const string DevLysPunctuation = "A]\\&-!^*(@";

    // DevLys 010 keys that produce vowel signs (matras) and nasal marks: ा ी ि ु ू े ै ं ृ ॅ (ो = ks, ौ = kS)
    private const string DevLysMatras = "khfqwsSa`W";

    public static IReadOnlyList<string> Tokenize(string text) =>
        text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);

    /// <summary>
    /// DevLys 010: the reph key (Z) and the anusvara key (a) draw the same glyphs in either order, so "aZ" is compared
    /// as "Za". Mirrors normalizeDevlysWord in frontend/src/engines/devlys.
    /// </summary>
    public static string NormalizeDevlys(string text) => text.Replace("aZ", "Za", StringComparison.Ordinal);

    public static TypingEvaluation Evaluate(TypingEvaluationInput input)
    {
        bool hindi = input.Language == TypingLanguage.Hindi;
        var passage = Tokenize(hindi ? NormalizeDevlys(input.Passage) : input.Passage);
        var typed = Tokenize(hindi ? NormalizeDevlys(input.Typed) : input.Typed);
        var rawOps = TypingAligner.Align(passage, typed);
        var ops = Classify(rawOps, passage, typed, input.Language);

        int correct = 0, incorrect = 0, missed = 0, extra = 0, repeated = 0, spacing = 0, notAttempted = 0;
        var errorCounts = new Dictionary<TypingErrorType, int>();
        foreach (var op in ops)
        {
            switch (op.Kind)
            {
                case AlignmentKind.Correct:
                    correct++;
                    break;
                case AlignmentKind.Incorrect:
                    incorrect++;
                    break;
                case AlignmentKind.Missed:
                    missed++;
                    break;
                case AlignmentKind.Extra:
                    extra++;
                    if (op.Error == TypingErrorType.RepeatedWord)
                    {
                        repeated++;
                    }
                    break;
                case AlignmentKind.SpacingMerged:
                case AlignmentKind.SpacingSplit:
                    spacing++;
                    incorrect += op.RefCount;
                    break;
                case AlignmentKind.NotAttempted:
                    notAttempted++;
                    break;
            }
            if (op.Error != TypingErrorType.None)
            {
                errorCounts[op.Error] = errorCounts.GetValueOrDefault(op.Error) + 1;
            }
        }

        var rules = input.Rules;
        double marks = Math.Min(rules.MaxMarks, Math.Round(correct * rules.MarksPerWord, 4));
        int judged = correct + incorrect + missed + extra;
        double accuracy = judged == 0 ? 0 : Math.Round(100.0 * correct / judged, 2);
        double minutes = Math.Max(input.ElapsedSeconds, 1) / 60.0;
        double gross = typed.Count == 0 ? 0 : Math.Round(typed.Count / minutes, 1);
        double net = correct == 0 ? 0 : Math.Round(correct / minutes, 1);

        return new TypingEvaluation(
            PassageWords: passage.Count,
            TypedWords: typed.Count,
            CorrectWords: correct,
            IncorrectWords: incorrect,
            MissedWords: missed,
            ExtraWords: extra,
            RepeatedWords: repeated,
            SpacingErrors: spacing,
            NotAttemptedWords: notAttempted,
            ExtraSpaces: CountExtraSpaces(input.Typed),
            Marks: marks,
            MaxMarks: rules.MaxMarks,
            QualifyingMarks: rules.QualifyingMarks,
            Qualified: marks >= rules.QualifyingMarks - 1e-9,
            AccuracyPercent: accuracy,
            GrossWpm: gross,
            NetWpm: net,
            ElapsedSeconds: Math.Round(input.ElapsedSeconds, 1),
            ErrorCounts: errorCounts,
            Operations: ops,
            EngineVersion: EngineVersion);
    }

    /// <summary>Adds error sub-types (case, punctuation, matra, repeated keystroke, repeated word).</summary>
    public static IReadOnlyList<AlignmentOp> Classify(
        IReadOnlyList<AlignmentOp> ops, IReadOnlyList<string> passage, IReadOnlyList<string> typed, TypingLanguage language)
    {
        var result = new List<AlignmentOp>(ops.Count);
        for (int k = 0; k < ops.Count; k++)
        {
            var op = ops[k];
            if (op.Kind == AlignmentKind.Incorrect)
            {
                result.Add(op with { Error = ClassifySubstitution(op.Expected, op.Typed, language) });
            }
            else if (op.Kind == AlignmentKind.Extra)
            {
                // A word typed twice in a row is a repeat whichever copy the aligner made the extra one (on a tie it
                // makes the FIRST copy extra, so the next typed word has to be checked as well as the previous one).
                bool repeatedWord =
                    (op.TypedIndex > 0 && typed[op.TypedIndex - 1] == op.Typed) ||
                    (op.TypedIndex + 1 < typed.Count && typed[op.TypedIndex + 1] == op.Typed) ||
                    (op.RefIndex > 0 && passage[op.RefIndex - 1] == op.Typed);
                result.Add(op with { Error = repeatedWord ? TypingErrorType.RepeatedWord : TypingErrorType.ExtraWord });
            }
            else
            {
                result.Add(op);
            }
        }
        MarkRepeatedRuns(result, passage, typed);
        return result;
    }

    /// <summary>How far (in words) a repeated phrase is looked for, in the passage and in the typed text.</summary>
    private const int RepeatWindow = 120;

    /// <summary>
    /// A run of ≥2 extra words is a repeated line/phrase when it repeats the typed words right next to it (a phrase
    /// typed two or more times in a row, whichever copy the aligner made extra) or reproduces a passage segment that
    /// starts at or before the point where the run was inserted (an earlier line typed again).
    /// </summary>
    private static void MarkRepeatedRuns(List<AlignmentOp> ops, IReadOnlyList<string> passage, IReadOnlyList<string> typed)
    {
        int k = 0;
        while (k < ops.Count)
        {
            if (ops[k].Kind != AlignmentKind.Extra)
            {
                k++;
                continue;
            }
            int start = k;
            while (k < ops.Count && ops[k].Kind == AlignmentKind.Extra)
            {
                k++;
            }
            int length = k - start;
            if (length < 2)
            {
                continue;
            }
            if (RepeatsNeighbours(typed, ops[start].TypedIndex, length) || ReproducesPassage(passage, ops, start, length))
            {
                for (int q = start; q < k; q++)
                {
                    ops[q] = ops[q] with { Error = TypingErrorType.RepeatedWord };
                }
            }
        }
    }

    /// <summary>
    /// True when typed[start..start+length) equals the typed words p positions later or earlier for some period
    /// 1 ≤ p ≤ min(length, RepeatWindow), e.g. the extra "A B" in "A B A B" (either copy) or "A B A B" in "A B A B A B".
    /// </summary>
    private static bool RepeatsNeighbours(IReadOnlyList<string> typed, int start, int length)
    {
        int maxPeriod = Math.Min(length, RepeatWindow);
        for (int p = 1; p <= maxPeriod; p++)
        {
            if (ShiftedEquals(typed, start, length, p) || ShiftedEquals(typed, start, length, -p))
            {
                return true;
            }
        }
        return false;
    }

    private static bool ShiftedEquals(IReadOnlyList<string> typed, int start, int length, int shift)
    {
        if (start + shift < 0 || start + length + shift > typed.Count)
        {
            return false;
        }
        for (int q = 0; q < length; q++)
        {
            if (typed[start + q] != typed[start + q + shift])
            {
                return false;
            }
        }
        return true;
    }

    /// <summary>True when the run equals a passage segment starting within RepeatWindow words before (or at) its insertion point.</summary>
    private static bool ReproducesPassage(IReadOnlyList<string> passage, List<AlignmentOp> ops, int start, int length)
    {
        int refPosition = ops[start].RefIndex;
        for (int s = Math.Max(0, refPosition - RepeatWindow); s <= refPosition && s + length <= passage.Count; s++)
        {
            bool same = true;
            for (int q = 0; q < length && same; q++)
            {
                same = passage[s + q] == ops[start + q].Typed;
            }
            if (same)
            {
                return true;
            }
        }
        return false;
    }

    public static TypingErrorType ClassifySubstitution(string expected, string typed, TypingLanguage language)
    {
        if (language == TypingLanguage.English && string.Equals(expected, typed, StringComparison.OrdinalIgnoreCase))
        {
            return TypingErrorType.Case;
        }
        string punctuation = language == TypingLanguage.English ? EnglishPunctuation : DevLysPunctuation;
        string e1 = Strip(expected, punctuation);
        string t1 = Strip(typed, punctuation);
        if (e1 == t1 || (language == TypingLanguage.English && string.Equals(e1, t1, StringComparison.OrdinalIgnoreCase) && e1.Length > 0))
        {
            return TypingErrorType.Punctuation;
        }
        if (typed.Length > expected.Length && CollapseRuns(typed) == CollapseRuns(expected))
        {
            return TypingErrorType.RepeatedKeystroke;
        }
        if (language == TypingLanguage.Hindi && Strip(expected, DevLysMatras) == Strip(typed, DevLysMatras))
        {
            return TypingErrorType.Matra;
        }
        return TypingErrorType.Spelling;
    }

    private static string Strip(string value, string remove)
    {
        var sb = new StringBuilder(value.Length);
        foreach (char c in value)
        {
            if (remove.IndexOf(c) < 0)
            {
                sb.Append(c);
            }
        }
        return sb.ToString();
    }

    private static string CollapseRuns(string value)
    {
        var sb = new StringBuilder(value.Length);
        foreach (char c in value)
        {
            if (sb.Length == 0 || sb[^1] != c)
            {
                sb.Append(c);
            }
        }
        return sb.ToString();
    }

    /// <summary>Whitespace beyond a single separator between words (informational only, never affects marks).</summary>
    public static int CountExtraSpaces(string typed)
    {
        int extra = 0;
        int run = 0;
        bool seenWord = false;
        foreach (char c in typed)
        {
            if (char.IsWhiteSpace(c))
            {
                run++;
            }
            else
            {
                if (run > 0)
                {
                    extra += seenWord ? run - 1 : run;
                }
                run = 0;
                seenWord = true;
            }
        }
        return extra;
    }
}
