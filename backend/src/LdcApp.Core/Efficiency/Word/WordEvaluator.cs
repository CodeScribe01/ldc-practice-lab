using System.Globalization;
using System.Text.Json.Nodes;

namespace LdcApp.Core.Efficiency.Word;

/// <summary>
/// Evaluates a submitted Word-simulator document against the preloaded template and the paper's task rubric.
///
/// Official rules implemented (docs/official-exam-spec.md, section ख):
/// * if the pre-typed content of a paragraph/table is changed or deleted beyond what a task asks for, no task on
///   that paragraph/table earns marks ("content integrity");
/// * formatting/editing that no task asks for earns no marks; by default every task on the affected paragraph/table
///   is voided (configurable through <see cref="EvaluationPolicy.UnrequestedFormatting"/>).
/// </summary>
public static class WordEvaluator
{
    public const string EngineVersion = "word-eval-1.0";

    private static readonly string[] RunPropNames =
        ["bold", "italic", "underline", "strike", "subscript", "superscript", "shadow", "highlight", "fontSize", "color", "fontFamily"];

    private static readonly string[] ParaPropNames =
        ["align", "indentLeft", "indentRight", "firstLine", "lineSpacing", "spaceBefore", "spaceAfter", "shading"];

    public static EfficiencyEvaluation Evaluate(
        WordDocument template,
        WordDocument submitted,
        IReadOnlyList<EfficiencyTaskSpec> tasks,
        EvaluationPolicy? policy = null)
    {
        policy ??= EvaluationPolicy.Default;
        var issues = new List<IntegrityIssue>();
        var replaceRules = CollectReplaceRules(template, tasks);

        // 1. Match blocks by id and check content integrity.
        var finalById = new Dictionary<string, List<WordBlock>>();
        var orphanBlocks = new List<(int Index, WordBlock Block)>();
        for (int i = 0; i < submitted.Blocks.Count; i++)
        {
            var b = submitted.Blocks[i];
            if (string.IsNullOrEmpty(b.BlockId))
            {
                orphanBlocks.Add((i, b));
                continue;
            }
            if (!finalById.TryGetValue(b.BlockId, out var list))
            {
                finalById[b.BlockId] = list = [];
            }
            list.Add(b);
        }

        var modified = new Dictionary<string, string>();
        var pairs = new Dictionary<string, (WordBlock Template, WordBlock Final)>();
        foreach (var tb in template.Blocks)
        {
            string id = tb.BlockId ?? "";
            string label = BlockLabel(template, id);
            if (!finalById.TryGetValue(id, out var candidates) || candidates.Count == 0)
            {
                modified[id] = $"{label} was deleted.";
                issues.Add(new IntegrityIssue(id, "deleted", modified[id]));
                continue;
            }
            if (candidates.Count > 1)
            {
                modified[id] = $"{label} was split into {candidates.Count} parts (Enter was pressed inside it).";
                issues.Add(new IntegrityIssue(id, "split", modified[id]));
                continue;
            }
            var fb = candidates[0];
            string? problem = CompareContent(tb, fb, RulesFor(replaceRules, id));
            if (problem is not null)
            {
                modified[id] = $"{label}: {problem}";
                issues.Add(new IntegrityIssue(id, "content-changed", modified[id]));
                continue;
            }
            pairs[id] = (tb, fb);
        }

        foreach (var (index, block) in orphanBlocks)
        {
            string text = block is ParagraphBlock p ? p.Text.Trim() : "(table)";
            string? previousId = PreviousBlockId(submitted, index);
            if (text.Length == 0)
            {
                issues.Add(new IntegrityIssue(previousId ?? "document", "empty-paragraph-inserted",
                    $"An empty paragraph was inserted{(previousId is null ? "" : " after " + BlockLabel(template, previousId))}."));
            }
            else if (previousId is not null && !modified.ContainsKey(previousId))
            {
                modified[previousId] = $"{BlockLabel(template, previousId)}: new text was inserted after it (\"{Shorten(text)}\").";
                pairs.Remove(previousId);
                issues.Add(new IntegrityIssue(previousId, "content-inserted", modified[previousId]));
            }
        }

        // 2. Formatting differences on intact blocks, and which of them tasks allow.
        var allowance = new Allowance();
        foreach (var task in tasks)
        {
            foreach (var check in task.Checks)
            {
                allowance.Register(template, check);
            }
        }

        var unrequested = new Dictionary<string, string>();
        foreach (var (id, pair) in pairs)
        {
            string? stray = FindUnrequestedFormatting(id, pair.Template, pair.Final, RulesFor(replaceRules, id), allowance);
            if (stray is not null)
            {
                unrequested[id] = $"{BlockLabel(template, id)}: {stray}";
                issues.Add(new IntegrityIssue(id, "unrequested-formatting", unrequested[id]));
            }
        }
        foreach (string pageChange in FindUnrequestedPageChanges(template, submitted, allowance))
        {
            issues.Add(new IntegrityIssue("page", "unrequested-formatting", pageChange));
        }

        // 3. Evaluate tasks.
        var results = new List<TaskEvaluation>();
        foreach (var task in tasks.OrderBy(t => t.Order))
        {
            var blocks = TargetBlocks(template, task);
            string? voidReason = null;
            foreach (string b in blocks)
            {
                if (modified.TryGetValue(b, out string? why))
                {
                    voidReason = "Content changed — " + why;
                    break;
                }
                if (policy.UnrequestedFormatting == "void-block-tasks" && unrequested.TryGetValue(b, out string? stray))
                {
                    voidReason = "Formatting not asked for — " + stray;
                    break;
                }
            }

            var checkResults = task.Checks
                .Select(c => EvaluateCheck(c, template, submitted, finalById, replaceRules))
                .ToList();
            results.Add(Score(task, checkResults, voidReason));
        }

        double total = Math.Round(results.Sum(r => r.MarksAwarded), 4);
        double max = tasks.Sum(t => t.Marks);
        return new EfficiencyEvaluation(total, max, results, issues, EngineVersion);
    }

    internal static TaskEvaluation Score(EfficiencyTaskSpec task, List<CheckResult> checks, string? voidReason)
    {
        if (voidReason is not null)
        {
            return new TaskEvaluation(task.Code, task.Order, task.Skill, task.Marks, 0, TaskOutcome.Voided, voidReason, checks);
        }
        int passed = checks.Count(c => c.Passed);
        double awarded;
        switch (task.Scoring)
        {
            case "proportional":
                awarded = checks.Count == 0 ? 0 : Math.Round(task.Marks * passed / checks.Count, 2);
                break;
            case "perCheck":
                awarded = task.Checks.Zip(checks).Where(p => p.Second.Passed).Sum(p => p.First.Marks ?? 0);
                break;
            default:
                awarded = checks.Count > 0 && passed == checks.Count ? task.Marks : 0;
                break;
        }
        var outcome = awarded >= task.Marks - 1e-9 && awarded > 0 ? TaskOutcome.Correct
            : awarded > 0 ? TaskOutcome.Partial
            : TaskOutcome.Incorrect;
        return new TaskEvaluation(task.Code, task.Order, task.Skill, task.Marks, awarded, outcome, null, checks);
    }

    // ----------------------------------------------------------------------------------------------------------
    // Content integrity

    private sealed record ReplaceRule(string? Block, string Find, string Replace);

    private static List<ReplaceRule> CollectReplaceRules(WordDocument template, IReadOnlyList<EfficiencyTaskSpec> tasks)
    {
        var rules = new List<ReplaceRule>();
        foreach (var task in tasks)
        {
            foreach (var check in task.Checks.Where(c => c.Kind == "replace" && !string.IsNullOrEmpty(c.Find)))
            {
                rules.Add(new ReplaceRule(check.Target?.Block, check.Find!, check.Replace ?? ""));
            }
        }
        return rules;
    }

    private static List<(string Find, string Replace)> RulesFor(List<ReplaceRule> rules, string blockId) =>
        rules.Where(r => r.Block is null || r.Block == blockId).Select(r => (r.Find, r.Replace)).ToList();

    private static string? CompareContent(WordBlock template, WordBlock final, List<(string Find, string Replace)> rules)
    {
        if (template is ParagraphBlock tp)
        {
            if (final is not ParagraphBlock fp)
            {
                return "was replaced by a different kind of content.";
            }
            return MapChars(tp.Text, fp.Text, rules) is null ? DescribeTextChange(tp.Text, fp.Text) : null;
        }
        if (template is TableBlock tt)
        {
            if (final is not TableBlock ft)
            {
                return "was replaced by a different kind of content.";
            }
            if (tt.Rows.Count != ft.Rows.Count)
            {
                return $"row count changed from {tt.Rows.Count} to {ft.Rows.Count}.";
            }
            for (int r = 0; r < tt.Rows.Count; r++)
            {
                if (tt.Rows[r].Count != ft.Rows[r].Count)
                {
                    return $"row {r + 1} now has {ft.Rows[r].Count} cells instead of {tt.Rows[r].Count}.";
                }
                for (int c = 0; c < tt.Rows[r].Count; c++)
                {
                    string a = tt.Rows[r][c].Text;
                    string b = ft.Rows[r][c].Text;
                    if (MapChars(a, b, rules) is null)
                    {
                        return $"cell (row {r + 1}, column {c + 1}) text changed: {DescribeTextChange(a, b)}";
                    }
                }
            }
            return null;
        }
        return null;
    }

    private static string DescribeTextChange(string expected, string actual)
    {
        int i = 0;
        while (i < expected.Length && i < actual.Length && expected[i] == actual[i])
        {
            i++;
        }
        int start = Math.Max(0, i - 12);
        string exp = Shorten(expected.Substring(start, Math.Min(30, expected.Length - start)));
        string act = Shorten(actual.Substring(Math.Min(start, actual.Length), Math.Min(30, Math.Max(0, actual.Length - start))));
        return $"text differs from the original near \"{exp}\" (now \"{act}\").";
    }

    /// <summary>
    /// Maps every character of <paramref name="final"/> to the template character it came from, allowing any subset
    /// of occurrences of the replace rules to have been applied. Returns null when the final text cannot be produced
    /// from the template that way (i.e. the content was modified).
    /// </summary>
    internal static int[]? MapChars(string template, string final, List<(string Find, string Replace)> rules)
    {
        if (template == final)
        {
            return Enumerable.Range(0, final.Length).ToArray();
        }
        if (rules.Count == 0)
        {
            return null;
        }

        var parent = new Dictionary<(int, int), (int, int, int)>();
        var stack = new Stack<(int I, int J)>();
        stack.Push((0, 0));
        parent[(0, 0)] = (-1, -1, -1);
        while (stack.Count > 0)
        {
            var (i, j) = stack.Pop();
            if (i == template.Length && j == final.Length)
            {
                var map = new int[final.Length];
                var cur = (i, j);
                while (cur != (0, 0))
                {
                    var (pi, pj, kind) = parent[cur];
                    if (kind == -2)
                    {
                        map[pj] = pi;
                    }
                    else
                    {
                        for (int q = pj; q < cur.j; q++)
                        {
                            map[q] = pi;
                        }
                    }
                    cur = (pi, pj);
                }
                return map;
            }
            for (int r = rules.Count - 1; r >= 0; r--)
            {
                var (find, replace) = rules[r];
                if (find.Length > 0 &&
                    string.CompareOrdinal(template, i, find, 0, find.Length) == 0 && i + find.Length <= template.Length &&
                    j + replace.Length <= final.Length && string.CompareOrdinal(final, j, replace, 0, replace.Length) == 0)
                {
                    var next = (i + find.Length, j + replace.Length);
                    if (parent.TryAdd(next, (i, j, r)))
                    {
                        stack.Push(next);
                    }
                }
            }
            if (i < template.Length && j < final.Length && template[i] == final[j])
            {
                var next = (i + 1, j + 1);
                if (parent.TryAdd(next, (i, j, -2)))
                {
                    stack.Push(next);
                }
            }
        }
        return null;
    }

    // ----------------------------------------------------------------------------------------------------------
    // Unrequested formatting

    private sealed class Allowance
    {
        // key: paragraph key "blockId|row|col|p" -> char index -> allowed run props ("*" = any)
        public Dictionary<string, Dictionary<int, HashSet<string>>> Run { get; } = [];
        public Dictionary<string, HashSet<string>> Para { get; } = [];
        public Dictionary<string, HashSet<string>> Cell { get; } = [];
        public Dictionary<string, HashSet<string>> Table { get; } = [];
        public HashSet<string> Page { get; } = [];

        public void Register(WordDocument template, RubricCheck check)
        {
            string prop = check.Prop ?? "";
            switch (check.Kind)
            {
                case "run":
                    foreach (var (key, paragraph) in ResolveParagraphs(template, check.Target))
                    {
                        var chars = Run.TryGetValue(key, out var d) ? d : Run[key] = [];
                        foreach (int idx in TargetChars(paragraph.Text, check.Target))
                        {
                            var set = chars.TryGetValue(idx, out var s) ? s : chars[idx] = [];
                            foreach (string p in RelatedRunProps(prop))
                            {
                                set.Add(p);
                            }
                        }
                    }
                    break;
                case "para":
                    foreach (var (key, _) in ResolveParagraphs(template, check.Target))
                    {
                        (Para.TryGetValue(key, out var s) ? s : Para[key] = []).Add(prop);
                    }
                    break;
                case "cell":
                    foreach (var key in ResolveCellKeys(template, check.Target))
                    {
                        (Cell.TryGetValue(key, out var s) ? s : Cell[key] = []).Add(prop);
                    }
                    break;
                case "table":
                    if (check.Target?.Block is { } tb)
                    {
                        (Table.TryGetValue(tb, out var s) ? s : Table[tb] = []).Add(prop);
                        if (prop.StartsWith("border", StringComparison.Ordinal))
                        {
                            Table[tb].UnionWith(["borderStyle", "borderScope", "borderColor"]);
                        }
                    }
                    break;
                case "page":
                    Page.Add(prop);
                    if (prop.StartsWith("border", StringComparison.Ordinal))
                    {
                        Page.UnionWith(["borderStyle", "borderColor", "borderWidth"]);
                    }
                    if (prop.StartsWith("margin", StringComparison.Ordinal))
                    {
                        Page.UnionWith(["marginTop", "marginBottom", "marginLeft", "marginRight"]);
                    }
                    break;
                case "header":
                case "footer":
                case "pageNumber":
                    Page.Add(check.Kind);
                    break;
            }
        }

        private static IEnumerable<string> RelatedRunProps(string prop) => prop switch
        {
            "clear" => ["*"],
            "subscript" or "superscript" => ["subscript", "superscript"],
            _ => [prop],
        };
    }

    private static string? FindUnrequestedFormatting(
        string id, WordBlock template, WordBlock final, List<(string Find, string Replace)> rules, Allowance allowance)
    {
        var pairs = new List<(string Key, ParagraphBlock T, ParagraphBlock F)>();
        if (template is ParagraphBlock tp && final is ParagraphBlock fp)
        {
            pairs.Add((ParagraphKey(id, -1, -1, -1), tp, fp));
        }
        else if (template is TableBlock tt && final is TableBlock ft)
        {
            foreach (string prop in DiffTableProps(tt.Props, ft.Props))
            {
                if (!(allowance.Table.TryGetValue(id, out var allowed) && allowed.Contains(prop)))
                {
                    return $"table {prop} changed to {ValueMatcher.DescribeActual(TableProp(ft.Props, prop))}.";
                }
            }
            for (int r = 0; r < tt.Rows.Count; r++)
            {
                for (int c = 0; c < tt.Rows[r].Count; c++)
                {
                    var tc = tt.Rows[r][c];
                    var fc = ft.Rows[r][c];
                    string cellKey = $"{id}|{r}|{c}";
                    foreach (string prop in DiffCellProps(tc, fc))
                    {
                        if (!(allowance.Cell.TryGetValue(cellKey, out var allowed) && allowed.Contains(prop)))
                        {
                            return $"cell (row {r + 1}, column {c + 1}) {prop} changed.";
                        }
                    }
                    for (int p = 0; p < Math.Min(tc.Paragraphs.Count, fc.Paragraphs.Count); p++)
                    {
                        pairs.Add((ParagraphKey(id, r, c, p), tc.Paragraphs[p], fc.Paragraphs[p]));
                    }
                }
            }
        }

        foreach (var (key, t, f) in pairs)
        {
            foreach (string prop in DiffParaProps(t.Props, f.Props))
            {
                if (!(allowance.Para.TryGetValue(key, out var allowed) && allowed.Contains(prop)))
                {
                    return $"paragraph {prop} changed to {ValueMatcher.DescribeActual(ParaProp(f.Props, prop))}.";
                }
            }
            var map = MapChars(t.Text, f.Text, rules);
            if (map is null)
            {
                continue;
            }
            var tProps = t.CharProps();
            var fProps = f.CharProps();
            string fText = f.Text;
            allowance.Run.TryGetValue(key, out var allowedChars);
            for (int j = 0; j < fProps.Count; j++)
            {
                if (char.IsWhiteSpace(fText[j]))
                {
                    continue;
                }
                int ti = map[j];
                if (ti < 0 || ti >= tProps.Count)
                {
                    continue;
                }
                foreach (string prop in DiffRunProps(tProps[ti], fProps[j]))
                {
                    HashSet<string>? allowed = null;
                    allowedChars?.TryGetValue(ti, out allowed);
                    if (allowed is null || !(allowed.Contains("*") || allowed.Contains(prop)))
                    {
                        return $"{prop} was applied to \"{Shorten(WordAround(fText, j))}\".";
                    }
                }
            }
        }
        return null;
    }

    private static IEnumerable<string> FindUnrequestedPageChanges(WordDocument t, WordDocument f, Allowance allowance)
    {
        foreach (string prop in new[] { "size", "orientation", "marginTop", "marginBottom", "marginLeft", "marginRight", "color", "borderStyle", "borderColor" })
        {
            object? a = PageProp(t, prop);
            object? b = PageProp(f, prop);
            if (!SameValue(a, b) && !allowance.Page.Contains(prop))
            {
                yield return $"Page {prop} was changed to {ValueMatcher.DescribeActual(b)} without a task asking for it.";
            }
        }
        if ((t.Header.Text != f.Header.Text || t.Header.Align != f.Header.Align) && !allowance.Page.Contains("header"))
        {
            yield return "The header was changed without a task asking for it.";
        }
        if ((t.Footer.Text != f.Footer.Text || t.Footer.Align != f.Footer.Align) && !allowance.Page.Contains("footer"))
        {
            yield return "The footer was changed without a task asking for it.";
        }
        if (!Equals(t.PageNumber, f.PageNumber) && !allowance.Page.Contains("pageNumber"))
        {
            yield return "Page numbers were changed without a task asking for it.";
        }
    }

    private static IEnumerable<string> DiffRunProps(RunProps a, RunProps b)
    {
        foreach (string p in RunPropNames)
        {
            if (!SameValue(RunProp(a, p, null), RunProp(b, p, null)))
            {
                yield return p;
            }
        }
    }

    private static IEnumerable<string> DiffParaProps(ParaProps a, ParaProps b)
    {
        foreach (string p in ParaPropNames)
        {
            if (!SameValue(ParaProp(a, p), ParaProp(b, p)))
            {
                yield return p;
            }
        }
    }

    private static IEnumerable<string> DiffTableProps(TableProps a, TableProps b)
    {
        foreach (string p in new[] { "align", "borderStyle", "borderScope", "borderColor" })
        {
            if (!SameValue(TableProp(a, p), TableProp(b, p)))
            {
                yield return p;
            }
        }
    }

    private static IEnumerable<string> DiffCellProps(TableCellData a, TableCellData b)
    {
        if (!SameValue(a.Background, b.Background))
        {
            yield return "background";
        }
        if (!SameValue(a.VAlign, b.VAlign))
        {
            yield return "vAlign";
        }
    }

    private static bool SameValue(object? a, object? b)
    {
        if (a is null || b is null)
        {
            return IsEmptyValue(a) && IsEmptyValue(b);
        }
        if (ValueMatcher.ToDouble(a) is double x && ValueMatcher.ToDouble(b) is double y)
        {
            return Math.Abs(x - y) < 0.01;
        }
        return string.Equals(Convert.ToString(a, CultureInfo.InvariantCulture), Convert.ToString(b, CultureInfo.InvariantCulture), StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsEmptyValue(object? v) => v is null || v is false || (v is string s && (s.Length == 0 || s == "none"));

    // ----------------------------------------------------------------------------------------------------------
    // Check evaluation

    private static CheckResult EvaluateCheck(
        RubricCheck check, WordDocument template, WordDocument final,
        Dictionary<string, List<WordBlock>> finalById, List<ReplaceRule> replaceRules)
    {
        string label = check.Label ?? DefaultLabel(check);
        string expected = ValueMatcher.Describe(check.Value);
        switch (check.Kind)
        {
            case "run":
            {
                int total = 0, satisfied = 0;
                var wrong = new Dictionary<string, int>();
                foreach (var (key, tParagraph) in ResolveParagraphs(template, check.Target))
                {
                    var fParagraph = FindFinalParagraph(finalById, key);
                    if (fParagraph is null)
                    {
                        return new CheckResult(label, false, expected, "content missing", "The target text no longer exists.");
                    }
                    var props = fParagraph.CharProps();
                    string text = fParagraph.Text;
                    var map = MapChars(tParagraph.Text, text, RulesFor(replaceRules, key.Split('|')[0]))
                              ?? Enumerable.Range(0, text.Length).ToArray();
                    var targetSet = TargetChars(tParagraph.Text, check.Target).ToHashSet();
                    for (int j = 0; j < text.Length; j++)
                    {
                        if (char.IsWhiteSpace(text[j]) || map[j] < 0 || !targetSet.Contains(map[j]))
                        {
                            continue;
                        }
                        total++;
                        object? actual = RunProp(props[j], check.Prop ?? "", final);
                        if (ValueMatcher.Matches(check.Value, actual, check.Tolerance))
                        {
                            satisfied++;
                        }
                        else
                        {
                            string a = ValueMatcher.DescribeActual(actual);
                            wrong[a] = wrong.GetValueOrDefault(a) + 1;
                        }
                    }
                }
                if (total == 0)
                {
                    return new CheckResult(label, false, expected, "target not found", "The target text was not found in the document.");
                }
                bool pass = satisfied == total;
                string actualText = pass ? expected : wrong.OrderByDescending(kv => kv.Value).First().Key;
                string? problem = pass ? null
                    : satisfied == 0 ? "Not applied to the target."
                    : $"Applied to only part of the target ({satisfied} of {total} characters) — check your selection.";
                return new CheckResult(label, pass, expected, actualText, problem);
            }
            case "para":
            {
                var targets = ResolveParagraphs(template, check.Target).ToList();
                int ok = 0;
                string actual = "";
                foreach (var (key, _) in targets)
                {
                    var f = FindFinalParagraph(finalById, key);
                    object? value = f is null ? null : ParaProp(f.Props, check.Prop ?? "");
                    actual = ValueMatcher.DescribeActual(value);
                    if (f is not null && ValueMatcher.Matches(check.Value, value, check.Tolerance ?? DefaultTolerance(check.Prop)))
                    {
                        ok++;
                    }
                }
                bool pass = targets.Count > 0 && ok == targets.Count;
                return new CheckResult(label, pass, expected, pass ? expected : actual,
                    pass ? null : ok > 0 ? $"Applied to only {ok} of {targets.Count} paragraphs." : "Not applied.");
            }
            case "cell":
            {
                var keys = ResolveCellKeys(template, check.Target).ToList();
                int ok = 0;
                string actual = "";
                foreach (string key in keys)
                {
                    var parts = key.Split('|');
                    var cell = FindFinalCell(finalById, parts[0], int.Parse(parts[1], CultureInfo.InvariantCulture), int.Parse(parts[2], CultureInfo.InvariantCulture));
                    object? value = cell is null ? null : check.Prop == "vAlign" ? cell.VAlign : cell.Background;
                    actual = ValueMatcher.DescribeActual(value);
                    if (cell is not null && ValueMatcher.Matches(check.Value, value, check.Tolerance))
                    {
                        ok++;
                    }
                }
                bool pass = keys.Count > 0 && ok == keys.Count;
                return new CheckResult(label, pass, expected, pass ? expected : actual,
                    pass ? null : ok > 0 ? $"Applied to only {ok} of {keys.Count} cells — check your selection." : "Not applied.");
            }
            case "table":
            {
                var table = check.Target?.Block is { } id && finalById.TryGetValue(id, out var l) ? l.FirstOrDefault() as TableBlock : null;
                object? value = table is null ? null : TableProp(table.Props, check.Prop ?? "");
                bool pass = table is not null && ValueMatcher.Matches(check.Value, value, check.Tolerance);
                return new CheckResult(label, pass, expected, ValueMatcher.DescribeActual(value), pass ? null : "Not applied.");
            }
            case "page":
            {
                object? value = PageProp(final, check.Prop ?? "");
                bool pass = ValueMatcher.Matches(check.Value, value, check.Tolerance ?? DefaultTolerance(check.Prop));
                return new CheckResult(label, pass, expected, ValueMatcher.DescribeActual(value), pass ? null : "Not applied.");
            }
            case "header":
            case "footer":
            {
                var hf = check.Kind == "header" ? final.Header : final.Footer;
                object? value = check.Prop == "align" ? hf.Align : hf.Text;
                bool pass = ValueMatcher.Matches(check.Value, value, check.Tolerance);
                return new CheckResult(label, pass, expected, ValueMatcher.DescribeActual(value), pass ? null : "Not applied.");
            }
            case "pageNumber":
            {
                object? value = final.PageNumber is null ? null
                    : check.Prop == "align" ? final.PageNumber.Align
                    : check.Prop == "position" ? final.PageNumber.Position
                    : true;
                bool pass = ValueMatcher.Matches(check.Value, value, check.Tolerance);
                return new CheckResult(label, pass, expected, ValueMatcher.DescribeActual(value), pass ? null : "Not applied.");
            }
            case "replace":
            {
                string find = check.Find ?? "";
                string replace = check.Replace ?? "";
                var blockIds = check.Target?.Block is { } b ? [b] : template.Blocks.Select(x => x.BlockId ?? "").ToList();
                bool pass = true;
                int remaining = 0;
                foreach (string id in blockIds)
                {
                    var tb = template.Blocks.FirstOrDefault(x => x.BlockId == id);
                    var fb = finalById.TryGetValue(id, out var fl) ? fl.FirstOrDefault() : null;
                    if (tb is null || fb is null)
                    {
                        pass = false;
                        continue;
                    }
                    var others = RulesFor(replaceRules, id).Where(r => r.Find != find).ToList();
                    foreach (var (tText, fText) in TextPairs(tb, fb))
                    {
                        string expectedText = tText.Replace(find, replace, StringComparison.Ordinal);
                        if (MapChars(expectedText, fText, others) is null)
                        {
                            pass = false;
                            remaining += CountOccurrences(fText, find);
                        }
                    }
                }
                return new CheckResult(label, pass, $"every \"{find}\" replaced with \"{replace}\"",
                    pass ? "done" : remaining > 0 ? $"{remaining} occurrence(s) of \"{find}\" not replaced" : "text does not match",
                    pass ? null : "Replace all occurrences exactly (Ctrl+H → Replace All).");
            }
            default:
                return new CheckResult(label, false, expected, "unsupported check", $"Unknown check kind '{check.Kind}'.");
        }
    }

    private static IEnumerable<(string Template, string Final)> TextPairs(WordBlock template, WordBlock final)
    {
        if (template is ParagraphBlock tp && final is ParagraphBlock fp)
        {
            yield return (tp.Text, fp.Text);
        }
        else if (template is TableBlock tt && final is TableBlock ft)
        {
            for (int r = 0; r < Math.Min(tt.Rows.Count, ft.Rows.Count); r++)
            {
                for (int c = 0; c < Math.Min(tt.Rows[r].Count, ft.Rows[r].Count); c++)
                {
                    yield return (tt.Rows[r][c].Text, ft.Rows[r][c].Text);
                }
            }
        }
    }

    private static int CountOccurrences(string text, string find)
    {
        if (find.Length == 0)
        {
            return 0;
        }
        int count = 0;
        int idx = 0;
        while ((idx = text.IndexOf(find, idx, StringComparison.Ordinal)) >= 0)
        {
            count++;
            idx += find.Length;
        }
        return count;
    }

    private static double? DefaultTolerance(string? prop) => prop switch
    {
        "indentLeft" or "indentRight" or "firstLine" => 1.5,
        "marginTop" or "marginBottom" or "marginLeft" or "marginRight" => 1.5,
        "spaceBefore" or "spaceAfter" => 0.5,
        "lineSpacing" => 0.02,
        _ => null,
    };

    private static string DefaultLabel(RubricCheck c)
    {
        string where = c.Target?.Block ?? c.Target?.Scope ?? c.Kind;
        if (c.Target?.Text is { } t)
        {
            where += $" \"{t}\"";
        }
        return c.Kind == "replace" ? $"Replace \"{c.Find}\" with \"{c.Replace}\"" : $"{where}: {c.Prop} = {ValueMatcher.Describe(c.Value)}";
    }

    // ----------------------------------------------------------------------------------------------------------
    // Target resolution

    private static string ParagraphKey(string blockId, int row, int col, int p) => $"{blockId}|{row}|{col}|{p}";

    /// <summary>Resolves a check target to template paragraphs with stable keys.</summary>
    private static IEnumerable<(string Key, ParagraphBlock Paragraph)> ResolveParagraphs(WordDocument template, CheckTarget? target)
    {
        IEnumerable<WordBlock> blocks = target?.Block is { } id
            ? template.Blocks.Where(b => b.BlockId == id)
            : target?.Scope == "paragraphs"
                ? template.Blocks.OfType<ParagraphBlock>()
                : template.Blocks;

        foreach (var block in blocks)
        {
            string bid = block.BlockId ?? "";
            if (block is ParagraphBlock p)
            {
                yield return (ParagraphKey(bid, -1, -1, -1), p);
            }
            else if (block is TableBlock t)
            {
                for (int r = 0; r < t.Rows.Count; r++)
                {
                    if (target?.Rows is { } rows && !rows.Contains(r))
                    {
                        continue;
                    }
                    for (int c = 0; c < t.Rows[r].Count; c++)
                    {
                        if (target?.Cols is { } cols && !cols.Contains(c))
                        {
                            continue;
                        }
                        for (int k = 0; k < t.Rows[r][c].Paragraphs.Count; k++)
                        {
                            yield return (ParagraphKey(bid, r, c, k), t.Rows[r][c].Paragraphs[k]);
                        }
                    }
                }
            }
        }
    }

    private static IEnumerable<string> ResolveCellKeys(WordDocument template, CheckTarget? target)
    {
        foreach (var t in template.Blocks.OfType<TableBlock>().Where(b => target?.Block is null || b.BlockId == target.Block))
        {
            for (int r = 0; r < t.Rows.Count; r++)
            {
                if (target?.Rows is { } rows && !rows.Contains(r))
                {
                    continue;
                }
                for (int c = 0; c < t.Rows[r].Count; c++)
                {
                    if (target?.Cols is { } cols && !cols.Contains(c))
                    {
                        continue;
                    }
                    yield return $"{t.BlockId}|{r}|{c}";
                }
            }
        }
    }

    /// <summary>Character indexes (in template text) covered by a target's text/occurrence filter.</summary>
    private static IEnumerable<int> TargetChars(string text, CheckTarget? target)
    {
        if (string.IsNullOrEmpty(target?.Text))
        {
            for (int i = 0; i < text.Length; i++)
            {
                yield return i;
            }
            yield break;
        }
        string find = target.Text;
        int occurrence = 0;
        int wanted = int.TryParse(target.Occurrence, NumberStyles.Integer, CultureInfo.InvariantCulture, out int n) ? n : 0;
        int idx = 0;
        while ((idx = text.IndexOf(find, idx, StringComparison.Ordinal)) >= 0)
        {
            occurrence++;
            if (wanted == 0 || wanted == occurrence)
            {
                for (int k = 0; k < find.Length; k++)
                {
                    yield return idx + k;
                }
            }
            idx += find.Length;
        }
    }

    private static HashSet<string> TargetBlocks(WordDocument template, EfficiencyTaskSpec task)
    {
        var set = new HashSet<string>();
        foreach (var c in task.Checks)
        {
            if (c.Kind is "page" or "header" or "footer" or "pageNumber")
            {
                continue;
            }
            if (c.Target?.Block is { } b)
            {
                set.Add(b);
            }
            else if (c.Kind is "run" or "para" or "replace")
            {
                foreach (var block in template.Blocks)
                {
                    if (c.Target?.Scope == "paragraphs" && block is not ParagraphBlock)
                    {
                        continue;
                    }
                    set.Add(block.BlockId ?? "");
                }
            }
        }
        return set;
    }

    private static ParagraphBlock? FindFinalParagraph(Dictionary<string, List<WordBlock>> finalById, string key)
    {
        var parts = key.Split('|');
        if (!finalById.TryGetValue(parts[0], out var list) || list.Count == 0)
        {
            return null;
        }
        int row = int.Parse(parts[1], CultureInfo.InvariantCulture);
        if (row < 0)
        {
            return list[0] as ParagraphBlock;
        }
        int col = int.Parse(parts[2], CultureInfo.InvariantCulture);
        int p = int.Parse(parts[3], CultureInfo.InvariantCulture);
        var cell = FindFinalCell(finalById, parts[0], row, col);
        return cell is not null && p < cell.Paragraphs.Count ? cell.Paragraphs[p] : null;
    }

    private static TableCellData? FindFinalCell(Dictionary<string, List<WordBlock>> finalById, string blockId, int row, int col)
    {
        if (!finalById.TryGetValue(blockId, out var list) || list.FirstOrDefault() is not TableBlock t)
        {
            return null;
        }
        return row < t.Rows.Count && col < t.Rows[row].Count ? t.Rows[row][col] : null;
    }

    // ----------------------------------------------------------------------------------------------------------
    // Property access

    private static object? RunProp(RunProps p, string prop, WordDocument? doc) => prop switch
    {
        "bold" => p.Bold,
        "italic" => p.Italic,
        "underline" => p.Underline,
        "strike" => p.Strike,
        "subscript" => p.Subscript,
        "superscript" => p.Superscript,
        "shadow" => p.Shadow,
        "highlight" => p.Highlight,
        "fontSize" => p.FontSize ?? doc?.DefaultFontSize,
        "color" => p.Color,
        "fontFamily" => p.FontFamily ?? doc?.DefaultFontFamily,
        "clear" => !(p.Bold || p.Italic || p.Underline != "none" || p.Strike != "none" || p.Subscript || p.Superscript || p.Shadow || p.Highlight is not null || p.Color is not null),
        _ => null,
    };

    private static object? ParaProp(ParaProps p, string prop) => prop switch
    {
        "align" => p.Align,
        "indentLeft" => p.IndentLeft,
        "indentRight" => p.IndentRight,
        "firstLine" => p.FirstLine,
        "lineSpacing" => p.LineSpacing,
        "spaceBefore" => p.SpaceBefore,
        "spaceAfter" => p.SpaceAfter,
        "shading" => p.Shading,
        _ => null,
    };

    private static object? TableProp(TableProps p, string prop) => prop switch
    {
        "align" => p.Align,
        "borderStyle" => p.BorderStyle,
        "borderScope" => p.BorderScope,
        "borderColor" => p.BorderColor,
        _ => null,
    };

    private static object? PageProp(WordDocument d, string prop) => prop switch
    {
        "size" => d.Page.Size,
        "orientation" => d.Page.Orientation,
        "marginTop" => d.Page.MarginTop,
        "marginBottom" => d.Page.MarginBottom,
        "marginLeft" => d.Page.MarginLeft,
        "marginRight" => d.Page.MarginRight,
        "color" => d.Page.Color,
        "borderStyle" => d.Page.BorderStyle,
        "borderColor" => d.Page.BorderColor,
        _ => null,
    };

    // ----------------------------------------------------------------------------------------------------------
    // Labels

    private static string BlockLabel(WordDocument template, string id)
    {
        int paragraphNo = 0;
        int tableNo = 0;
        foreach (var b in template.Blocks)
        {
            if (b is ParagraphBlock)
            {
                paragraphNo++;
                if (b.BlockId == id)
                {
                    return $"Paragraph {paragraphNo}";
                }
            }
            else
            {
                tableNo++;
                if (b.BlockId == id)
                {
                    return tableNo == 1 ? "The table" : $"Table {tableNo}";
                }
            }
        }
        return id;
    }

    private static string? PreviousBlockId(WordDocument doc, int index)
    {
        for (int i = index - 1; i >= 0; i--)
        {
            if (!string.IsNullOrEmpty(doc.Blocks[i].BlockId))
            {
                return doc.Blocks[i].BlockId;
            }
        }
        return null;
    }

    private static string WordAround(string text, int index)
    {
        int s = index;
        while (s > 0 && !char.IsWhiteSpace(text[s - 1]))
        {
            s--;
        }
        int e = index;
        while (e < text.Length && !char.IsWhiteSpace(text[e]))
        {
            e++;
        }
        return text[s..e];
    }

    private static string Shorten(string s) => s.Length <= 40 ? s : s[..40] + "…";
}
