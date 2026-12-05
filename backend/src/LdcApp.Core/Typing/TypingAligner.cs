namespace LdcApp.Core.Typing;

/// <summary>
/// Token-level alignment of typed words against passage words using banded dynamic programming.
///
/// Costs: exact match 0; substitution 0.5 + 0.5 × normalised Levenshtein distance (so similar words are
/// preferred as substitutions); missed passage word 1; extra typed word 1; spacing merge/split 1.
/// Passage words after the last aligned typed word are "not attempted" at zero cost (semi-global alignment),
/// because candidates type from the start of the passage and stop when time runs out.
///
/// IMPORTANT: the TypeScript port (frontend/src/engines/typing/aligner.ts) must stay identical; both are
/// checked against shared/test-vectors/typing-cases.json.
/// </summary>
public static class TypingAligner
{
    public const int Band = 80;
    public const int MaxMergeParts = 3;
    private const double Epsilon = 1e-9;

    private enum Step : byte
    {
        None,
        Diagonal,
        Merge2,
        Merge3,
        Split2,
        Split3,
        Delete,
        Insert,
    }

    public static IReadOnlyList<AlignmentOp> Align(IReadOnlyList<string> passage, IReadOnlyList<string> typed)
    {
        int n = passage.Count;
        int m = typed.Count;
        var ops = new List<AlignmentOp>();

        if (m == 0)
        {
            for (int i = 0; i < n; i++)
            {
                ops.Add(new AlignmentOp(AlignmentKind.NotAttempted, TypingErrorType.None, i, 1, m, 0, passage[i], ""));
            }
            return ops;
        }

        // Widen the band when more words were typed than the passage has, so every typed word can be aligned.
        int band = Math.Max(Band, m - n + 10);

        // Only cells with |i - j| <= band are computed. Back-pointers are stored for those cells only (at most
        // min(2 × band + 1, m + 1) per row) and costs only for the last MaxMergeParts + 1 rows, which is all a cell
        // reads (rows i-3..i). Cells outside the band read as +∞, exactly as in a full (n+1)×(m+1) matrix.
        int width = Math.Min(2 * band + 1, m + 1);
        var step = new Step[(n + 1) * width];
        var rows = new double[MaxMergeParts + 1][];
        for (int r = 0; r < rows.Length; r++)
        {
            rows[r] = new double[m + 1];
        }
        var lastColumn = new double[n + 1];

        double Cost(int i, int j) => rows[i % rows.Length][j];

        Step StepAt(int i, int j)
        {
            int from = Math.Max(0, i - band);
            return j < from || j > Math.Min(m, i + band) ? Step.None : step[i * width + j - from];
        }

        for (int i = 0; i <= n; i++)
        {
            var row = rows[i % rows.Length];
            Array.Fill(row, double.PositiveInfinity);
            if (i == 0)
            {
                row[0] = 0;
            }
            int jFrom = Math.Max(0, i - band);
            int jTo = Math.Min(m, i + band);
            for (int j = jFrom; j <= jTo; j++)
            {
                if (i == 0 && j == 0)
                {
                    continue;
                }

                double best = double.PositiveInfinity;
                Step bestStep = Step.None;

                void Consider(double candidate, Step s)
                {
                    if (candidate < best - Epsilon)
                    {
                        best = candidate;
                        bestStep = s;
                    }
                }

                if (i > 0 && j > 0 && !double.IsInfinity(Cost(i - 1, j - 1)))
                {
                    Consider(Cost(i - 1, j - 1) + SubstitutionCost(passage[i - 1], typed[j - 1]), Step.Diagonal);
                }
                if (j > 0)
                {
                    for (int k = 2; k <= MaxMergeParts; k++)
                    {
                        if (i - k >= 0 && !double.IsInfinity(Cost(i - k, j - 1)) && ConcatEquals(passage, i - k, k, typed[j - 1]))
                        {
                            Consider(Cost(i - k, j - 1) + 1, k == 2 ? Step.Merge2 : Step.Merge3);
                        }
                    }
                }
                if (i > 0)
                {
                    for (int k = 2; k <= MaxMergeParts; k++)
                    {
                        if (j - k >= 0 && !double.IsInfinity(Cost(i - 1, j - k)) && ConcatEquals(typed, j - k, k, passage[i - 1]))
                        {
                            Consider(Cost(i - 1, j - k) + 1, k == 2 ? Step.Split2 : Step.Split3);
                        }
                    }
                }
                if (i > 0 && !double.IsInfinity(Cost(i - 1, j)))
                {
                    Consider(Cost(i - 1, j) + 1, Step.Delete);
                }
                if (j > 0 && !double.IsInfinity(row[j - 1]))
                {
                    Consider(row[j - 1] + 1, Step.Insert);
                }

                row[j] = best;
                step[i * width + j - jFrom] = bestStep;
            }
            lastColumn[i] = row[m];
        }

        // Semi-global end: all typed words consumed, any passage prefix.
        int endI = 0;
        double endCost = double.PositiveInfinity;
        for (int i = 0; i <= n; i++)
        {
            if (lastColumn[i] < endCost - Epsilon)
            {
                endCost = lastColumn[i];
                endI = i;
            }
        }

        var reversed = new List<AlignmentOp>();
        int ci = endI;
        int cj = m;
        while (ci > 0 || cj > 0)
        {
            switch (StepAt(ci, cj))
            {
                case Step.Diagonal:
                {
                    string e = passage[ci - 1];
                    string t = typed[cj - 1];
                    bool ok = string.Equals(e, t, StringComparison.Ordinal);
                    reversed.Add(new AlignmentOp(ok ? AlignmentKind.Correct : AlignmentKind.Incorrect, TypingErrorType.None, ci - 1, 1, cj - 1, 1, e, t));
                    ci--;
                    cj--;
                    break;
                }
                case Step.Merge2:
                case Step.Merge3:
                {
                    int k = StepAt(ci, cj) == Step.Merge2 ? 2 : 3;
                    reversed.Add(new AlignmentOp(AlignmentKind.SpacingMerged, TypingErrorType.Spacing, ci - k, k, cj - 1, 1,
                        string.Join(' ', Slice(passage, ci - k, k)), typed[cj - 1]));
                    ci -= k;
                    cj--;
                    break;
                }
                case Step.Split2:
                case Step.Split3:
                {
                    int k = StepAt(ci, cj) == Step.Split2 ? 2 : 3;
                    reversed.Add(new AlignmentOp(AlignmentKind.SpacingSplit, TypingErrorType.Spacing, ci - 1, 1, cj - k, k,
                        passage[ci - 1], string.Join(' ', Slice(typed, cj - k, k))));
                    ci--;
                    cj -= k;
                    break;
                }
                case Step.Delete:
                    reversed.Add(new AlignmentOp(AlignmentKind.Missed, TypingErrorType.Omission, ci - 1, 1, cj, 0, passage[ci - 1], ""));
                    ci--;
                    break;
                case Step.Insert:
                    reversed.Add(new AlignmentOp(AlignmentKind.Extra, TypingErrorType.ExtraWord, ci, 0, cj - 1, 1, "", typed[cj - 1]));
                    cj--;
                    break;
                default:
                    throw new InvalidOperationException($"Alignment backtrack failed at ({ci},{cj}).");
            }
        }

        reversed.Reverse();
        ops.AddRange(reversed);
        for (int i = endI; i < n; i++)
        {
            ops.Add(new AlignmentOp(AlignmentKind.NotAttempted, TypingErrorType.None, i, 1, m, 0, passage[i], ""));
        }
        return ops;
    }

    public static double SubstitutionCost(string expected, string typed)
    {
        if (string.Equals(expected, typed, StringComparison.Ordinal))
        {
            return 0;
        }
        int max = Math.Max(expected.Length, typed.Length);
        double normalised = max == 0 ? 0 : (double)Levenshtein(expected, typed) / max;
        return 0.5 + 0.5 * normalised;
    }

    public static int Levenshtein(string a, string b)
    {
        if (a.Length == 0)
        {
            return b.Length;
        }
        if (b.Length == 0)
        {
            return a.Length;
        }
        var prev = new int[b.Length + 1];
        var curr = new int[b.Length + 1];
        for (int j = 0; j <= b.Length; j++)
        {
            prev[j] = j;
        }
        for (int i = 1; i <= a.Length; i++)
        {
            curr[0] = i;
            for (int j = 1; j <= b.Length; j++)
            {
                int sub = prev[j - 1] + (a[i - 1] == b[j - 1] ? 0 : 1);
                curr[j] = Math.Min(sub, Math.Min(prev[j] + 1, curr[j - 1] + 1));
            }
            (prev, curr) = (curr, prev);
        }
        return prev[b.Length];
    }

    private static bool ConcatEquals(IReadOnlyList<string> parts, int start, int count, string whole)
    {
        int total = 0;
        for (int k = 0; k < count; k++)
        {
            total += parts[start + k].Length;
        }
        if (total != whole.Length)
        {
            return false;
        }
        int offset = 0;
        for (int k = 0; k < count; k++)
        {
            string p = parts[start + k];
            if (string.CompareOrdinal(whole, offset, p, 0, p.Length) != 0)
            {
                return false;
            }
            offset += p.Length;
        }
        return true;
    }

    private static IEnumerable<string> Slice(IReadOnlyList<string> list, int start, int count)
    {
        for (int k = 0; k < count; k++)
        {
            yield return list[start + k];
        }
    }
}
