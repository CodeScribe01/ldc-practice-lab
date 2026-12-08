using System.Globalization;
using System.Text.Json.Nodes;
using LdcApp.Core.Efficiency.Word;
using LdcApp.Core.Formula;

namespace LdcApp.Core.Efficiency.Excel;

/// <summary>
/// Evaluates a submitted workbook against the preloaded sheet and the task rubric.
///
/// * Formula tasks are checked structurally (the formula's Excel R1C1 form must match an accepted pattern, so a
///   correctly filled-down formula matches in every row) AND by the value our own formula engine computes.
///   A number typed directly into a formula cell earns neither the formula nor the result marks.
/// * Changing preloaded table content (other than cells a task asks you to fill) voids every table task
///   (official rule). Formatting nobody asked for voids table tasks under the default policy.
/// </summary>
public static class ExcelEvaluator
{
    public const string EngineVersion = "excel-eval-1.0";

    private static readonly HashSet<string> TableCheckKinds = ["cellStyle", "formula", "value", "cellText"];

    public static EfficiencyEvaluation Evaluate(
        WorkbookModel template, WorkbookModel submitted, IReadOnlyList<EfficiencyTaskSpec> tasks, EvaluationPolicy? policy = null)
    {
        policy ??= EvaluationPolicy.Default;
        var issues = new List<IntegrityIssue>();
        var tSheet = template.Sheets[0];
        var fSheet = submitted.Sheets.Count > 0 ? submitted.Sheets[0] : new SheetModel();
        var values = fSheet.Evaluate();

        // Cells that tasks ask the candidate to fill or edit.
        var editable = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var styleAllowed = new Dictionary<string, HashSet<string>>(StringComparer.OrdinalIgnoreCase);
        foreach (var check in tasks.SelectMany(t => t.Checks))
        {
            if (check.Kind is "formula" or "value" or "cellText")
            {
                foreach (string a in ExpandRange(check.Range, tSheet))
                {
                    editable.Add(a);
                }
            }
            if (check.Kind == "cellStyle")
            {
                foreach (string a in ExpandRange(check.Range, tSheet))
                {
                    var set = styleAllowed.TryGetValue(a, out var s) ? s : styleAllowed[a] = [];
                    foreach (string p in RelatedStyleProps(check.Prop ?? ""))
                    {
                        set.Add(p);
                    }
                }
                // Outside/all borders also touch the neighbouring cells' facing sides.
                if (check.Prop is "borders" or "outsideBorder")
                {
                    foreach (string a in Neighbours(ExpandRange(check.Range, tSheet)))
                    {
                        var set = styleAllowed.TryGetValue(a, out var s) ? s : styleAllowed[a] = [];
                        set.UnionWith(["borderTop", "borderBottom", "borderLeft", "borderRight"]);
                    }
                }
            }
        }
        // Cells the candidate fills may receive any formatting needed to match the paper (e.g. inherited from the fill handle).
        foreach (string a in editable)
        {
            var set = styleAllowed.TryGetValue(a, out var s) ? s : styleAllowed[a] = [];
            set.Add("*");
        }

        // 1. Content integrity of the preloaded table.
        string? modified = null;
        foreach (var tc in tSheet.Cells.Values.Where(c => c.HasContent))
        {
            if (editable.Contains(tc.Address))
            {
                continue;
            }
            var fc = fSheet.Cell(tc.Address);
            if (fc.ContentKey != tc.ContentKey)
            {
                modified = $"cell {tc.Address} was changed from \"{Show(tc)}\" to \"{Show(fc)}\".";
                issues.Add(new IntegrityIssue(tc.Address, "content-changed", "The preloaded table was modified: " + modified));
                break;
            }
        }
        string? strayEdit = null;
        foreach (var fc in fSheet.Cells.Values.Where(c => c.HasContent))
        {
            if (!editable.Contains(fc.Address) && !tSheet.Cell(fc.Address).HasContent)
            {
                strayEdit = $"cell {fc.Address} was filled (\"{Show(fc)}\") although no task asked for it.";
                issues.Add(new IntegrityIssue(fc.Address, "unrequested-edit", strayEdit));
                break;
            }
        }

        // 2. Unrequested formatting.
        string? strayFormat = null;
        var addresses = tSheet.Cells.Keys.Concat(fSheet.Cells.Keys).Distinct(StringComparer.OrdinalIgnoreCase);
        foreach (string a in addresses)
        {
            var ts = tSheet.Cell(a).Style;
            var fs = fSheet.Cell(a).Style;
            foreach (string prop in CellStyle.PropNames)
            {
                if (SameValue(ts.Get(prop), fs.Get(prop)))
                {
                    continue;
                }
                if (styleAllowed.TryGetValue(a, out var allowed) && (allowed.Contains("*") || allowed.Contains(prop)))
                {
                    continue;
                }
                strayFormat = $"{prop} of cell {a} was changed to {ValueMatcher.DescribeActual(fs.Get(prop))}.";
                issues.Add(new IntegrityIssue(a, "unrequested-formatting", "Formatting not asked for: " + strayFormat));
                break;
            }
            if (strayFormat is not null)
            {
                break;
            }
        }
        foreach (string issue in SheetLevelChanges(tSheet, fSheet, tasks))
        {
            issues.Add(new IntegrityIssue("sheet", "unrequested-formatting", issue));
        }

        // 3. Tasks.
        var results = new List<TaskEvaluation>();
        foreach (var task in tasks.OrderBy(t => t.Order))
        {
            bool tableTask = task.Checks.Any(c => TableCheckKinds.Contains(c.Kind));
            string? voidReason = null;
            if (tableTask && modified is not null)
            {
                voidReason = "Content changed — the preloaded table was modified: " + modified;
            }
            else if (tableTask && policy.UnrequestedFormatting == "void-block-tasks" && (strayFormat ?? strayEdit) is { } stray)
            {
                voidReason = "Formatting/editing not asked for — " + stray;
            }
            var checks = task.Checks.Select(c => EvaluateCheck(c, tSheet, fSheet, values)).ToList();
            results.Add(WordEvaluator.Score(task, checks, voidReason));
        }

        return new EfficiencyEvaluation(
            Math.Round(results.Sum(r => r.MarksAwarded), 4),
            tasks.Sum(t => t.Marks),
            results,
            issues,
            EngineVersion);
    }

    private static CheckResult EvaluateCheck(RubricCheck check, SheetModel tSheet, SheetModel fSheet, Dictionary<string, CellValue> values)
    {
        string label = check.Label ?? $"{check.Range ?? check.Prop}: {check.Kind}";
        switch (check.Kind)
        {
            case "cellStyle":
            {
                var cells = ExpandRange(check.Range, tSheet);
                string expected = ValueMatcher.Describe(check.Value);
                if (check.Prop == "outsideBorder")
                {
                    return OutsideBorder(check, label, cells, fSheet);
                }
                int ok = 0;
                string actual = "";
                foreach (string a in cells)
                {
                    object? v = check.Prop == "borders" ? AllBorders(fSheet, a) : fSheet.Cell(a).Style.Get(check.Prop ?? "");
                    if (check.Prop == "fontColor" && v is null)
                    {
                        v = "#000000";
                    }
                    if (ValueMatcher.Matches(check.Value, v, check.Tolerance))
                    {
                        ok++;
                    }
                    else
                    {
                        actual = ValueMatcher.DescribeActual(v);
                    }
                }
                bool pass = cells.Count > 0 && ok == cells.Count;
                return new CheckResult(label, pass, expected, pass ? expected : actual,
                    pass ? null : ok == 0 ? "Not applied to the required cells." : $"Applied to only {ok} of {cells.Count} cells — range selection mistake.");
            }
            case "formula":
            {
                var cells = ExpandRange(check.Range, tSheet);
                var patterns = (check.Patterns ?? (check.Pattern is null ? [] : [check.Pattern]))
                    .Select(p => (Raw: p, R1C1: FormulaEngine.ToR1C1Pattern(p, cells[0]))).ToList();
                int ok = 0, missing = 0, wrongFunction = 0, absolute = 0, wrongRefs = 0, parseErrors = 0;
                bool firstOk = false;
                for (int i = 0; i < cells.Count; i++)
                {
                    var cell = fSheet.Cell(cells[i]);
                    if (cell.Formula is null)
                    {
                        missing++;
                        continue;
                    }
                    if (!FormulaEngine.TryParse(cell.Formula, out _))
                    {
                        parseErrors++;
                        continue;
                    }
                    string actual = FormulaEngine.ToR1C1Pattern(cell.Formula, cells[i]);
                    bool match = patterns.Count == 0
                        ? (check.Functions ?? []).All(f => FormulaEngine.FunctionsUsed(cell.Formula).Contains(f, StringComparer.OrdinalIgnoreCase))
                        : patterns.Any(p => p.R1C1 == actual);
                    if (match)
                    {
                        ok++;
                        if (i == 0)
                        {
                            firstOk = true;
                        }
                        continue;
                    }
                    var used = FormulaEngine.FunctionsUsed(cell.Formula);
                    if (check.Functions is { Count: > 0 } fns && !fns.All(f => used.Contains(f, StringComparer.OrdinalIgnoreCase)))
                    {
                        wrongFunction++;
                    }
                    else if (cell.Formula.Contains('$') && patterns.Any(p => StripAbsolute(p.R1C1, actual)))
                    {
                        absolute++;
                    }
                    else
                    {
                        wrongRefs++;
                    }
                }
                bool pass = cells.Count > 0 && ok == cells.Count;
                string? problem = null;
                if (!pass)
                {
                    if (missing == cells.Count)
                    {
                        problem = "No formula — the value was typed directly (formula marks are not given for typed values).";
                    }
                    else if (firstOk && missing > 0)
                    {
                        problem = $"Fill handle: the formula was not filled down to all {cells.Count} cells ({missing} without a formula).";
                    }
                    else if (absolute > 0)
                    {
                        problem = "Wrong cell references: absolute ($) references stopped the formula adjusting when filled.";
                    }
                    else if (wrongFunction > 0)
                    {
                        problem = $"Wrong function used (expected {string.Join("/", check.Functions ?? [])}).";
                    }
                    else if (parseErrors > 0)
                    {
                        problem = "The formula could not be read.";
                    }
                    else if (missing > 0)
                    {
                        problem = $"{missing} of {cells.Count} cells have no formula (typed as a value or left empty).";
                    }
                    else
                    {
                        problem = "Wrong cell references in the formula.";
                    }
                }
                string sample = fSheet.Cell(cells[0]).Formula ?? "(no formula)";
                string expectedFormula = patterns.Count > 0 ? patterns[0].Raw + " (filled down)"
                    : check.Answer is { } answer ? $"{answer} (filled down), or another formula using {string.Join(", ", check.Functions ?? [])} with the same results"
                    : "formula using " + string.Join(", ", check.Functions ?? []);
                return new CheckResult(label, pass, expectedFormula,
                    $"{ok}/{cells.Count} cells correct; {cells[0]}: {sample}", problem);
            }
            case "value":
            {
                var cells = ExpandRange(check.Range, tSheet);
                bool requireFormula = check.Prop != "anyInput";
                int ok = 0;
                string firstWrong = "";
                for (int i = 0; i < cells.Count; i++)
                {
                    var cell = fSheet.Cell(cells[i]);
                    var expected = check.Values is { } vals && i < vals.Count ? vals[i] : check.Value;
                    var actual = values.TryGetValue(cells[i], out var v) ? v : CellValue.Empty;
                    bool good = (!requireFormula || cell.Formula is not null) && ValueEquals(expected, actual, check.Tolerance ?? 0.01);
                    if (good)
                    {
                        ok++;
                    }
                    else if (firstWrong.Length == 0)
                    {
                        firstWrong = $"{cells[i]} = {Display(actual)} (expected {expected?.ToJsonString().Trim('"')})";
                    }
                }
                bool pass = cells.Count > 0 && ok == cells.Count;
                return new CheckResult(label, pass, "correct calculated results", pass ? "all correct" : firstWrong,
                    pass ? null : requireFormula && cells.All(a => fSheet.Cell(a).Formula is null)
                        ? "No formula — result marks need the value to be calculated by a formula."
                        : $"Calculated result is wrong in {cells.Count - ok} of {cells.Count} cells.");
            }
            case "cellText":
            {
                var cells = ExpandRange(check.Range, tSheet);
                var cell = fSheet.Cell(cells[0]);
                string actual = values.TryGetValue(cells[0], out var v) ? Display(v) : "";
                bool pass = ValueMatcher.Matches(check.Value, actual, check.Tolerance) || (check.Value is JsonValue jv && jv.TryGetValue<string>(out var s) && string.Equals(s.Trim(), actual.Trim(), StringComparison.Ordinal));
                return new CheckResult(label, pass, ValueMatcher.Describe(check.Value), actual, pass ? null : cell.HasContent ? "Different text." : "Not entered.");
            }
            case "sheet":
            {
                object? actual = SheetProp(fSheet, check.Prop ?? "");
                bool pass = ValueMatcher.Matches(check.Value, actual, check.Tolerance ?? DefaultTolerance(check.Prop));
                return new CheckResult(label, pass, ValueMatcher.Describe(check.Value), ValueMatcher.DescribeActual(actual), pass ? null : "Not applied.");
            }
            case "colWidth":
            case "rowHeight":
            {
                var keys = DimensionKeys(check.Range ?? "", check.Kind == "colWidth");
                int ok = 0;
                string actual = "";
                foreach (string k in keys)
                {
                    double v = check.Kind == "colWidth" ? fSheet.ColWidth(k) : fSheet.RowHeight(int.Parse(k, CultureInfo.InvariantCulture));
                    actual = v.ToString("0.##", CultureInfo.InvariantCulture);
                    if (ValueMatcher.Matches(check.Value, v, check.Tolerance ?? 0.3))
                    {
                        ok++;
                    }
                }
                bool pass = keys.Count > 0 && ok == keys.Count;
                return new CheckResult(label, pass, ValueMatcher.Describe(check.Value), actual, pass ? null : "Not applied.");
            }
            default:
                return new CheckResult(label, false, "", "", $"Unknown check kind '{check.Kind}'.");
        }
    }

    private static CheckResult OutsideBorder(RubricCheck check, string label, List<string> cells, SheetModel sheet)
    {
        var parsed = cells.Select(CellAddress.Parse).ToList();
        int minC = parsed.Min(a => a.Col), maxC = parsed.Max(a => a.Col), minR = parsed.Min(a => a.Row), maxR = parsed.Max(a => a.Row);
        int ok = 0, total = 0;
        for (int c = minC; c <= maxC; c++)
        {
            total += 2;
            if (ValueMatcher.Matches(check.Value, EffectiveBorder(sheet, c, minR, "top"), null)) ok++;
            if (ValueMatcher.Matches(check.Value, EffectiveBorder(sheet, c, maxR, "bottom"), null)) ok++;
        }
        for (int r = minR; r <= maxR; r++)
        {
            total += 2;
            if (ValueMatcher.Matches(check.Value, EffectiveBorder(sheet, minC, r, "left"), null)) ok++;
            if (ValueMatcher.Matches(check.Value, EffectiveBorder(sheet, maxC, r, "right"), null)) ok++;
        }
        bool pass = ok == total;
        return new CheckResult(label, pass, "outside border " + ValueMatcher.Describe(check.Value), $"{ok}/{total} edges", pass ? null : ok == 0 ? "Not applied." : "Border applied to a different range — range selection mistake.");
    }

    private static string? EffectiveBorder(SheetModel sheet, int col, int row, string side)
    {
        var own = sheet.Cell(Address.ToAddress(col, row)).Style;
        string? value = side switch
        {
            "top" => own.BorderTop,
            "bottom" => own.BorderBottom,
            "left" => own.BorderLeft,
            _ => own.BorderRight,
        };
        if (value is not null)
        {
            return value;
        }
        return side switch
        {
            "top" when row > 0 => sheet.Cell(Address.ToAddress(col, row - 1)).Style.BorderBottom,
            "bottom" => sheet.Cell(Address.ToAddress(col, row + 1)).Style.BorderTop,
            "left" when col > 0 => sheet.Cell(Address.ToAddress(col - 1, row)).Style.BorderRight,
            "right" => sheet.Cell(Address.ToAddress(col + 1, row)).Style.BorderLeft,
            _ => null,
        };
    }

    private static string? AllBorders(SheetModel sheet, string address)
    {
        var a = CellAddress.Parse(address);
        string?[] sides = ["top", "bottom", "left", "right"];
        var styles = sides.Select(s => EffectiveBorder(sheet, a.Col, a.Row, s!)).ToList();
        return styles.All(s => s is not null) && styles.Distinct().Count() == 1 ? styles[0] : styles.All(s => s is not null) ? "mixed" : null;
    }

    private static bool ValueEquals(JsonNode? expected, CellValue actual, double tolerance)
    {
        if (expected is JsonValue jv)
        {
            if (jv.TryGetValue<double>(out double d))
            {
                return actual.IsNumber && Math.Abs(actual.Number - d) <= tolerance;
            }
            if (jv.TryGetValue<string>(out string? s))
            {
                return actual.IsText && actual.Text == s;
            }
            if (jv.TryGetValue<bool>(out bool b))
            {
                return actual.IsBoolean && actual.Boolean == b;
            }
        }
        return false;
    }

    private static IEnumerable<string> SheetLevelChanges(SheetModel t, SheetModel f, IReadOnlyList<EfficiencyTaskSpec> tasks)
    {
        var asked = tasks.SelectMany(x => x.Checks).Where(c => c.Kind is "sheet" or "colWidth" or "rowHeight")
            .Select(c => c.Kind == "sheet" ? c.Prop ?? "" : c.Kind).ToHashSet();
        foreach (string prop in new[] { "name", "showGridlines", "zoom", "orientation", "marginTop", "marginBottom", "marginLeft", "marginRight", "headerCenter", "footerCenter" })
        {
            if (!SameValue(SheetProp(t, prop), SheetProp(f, prop)) && !asked.Contains(prop) &&
                !(prop.StartsWith("margin", StringComparison.Ordinal) && asked.Any(a => a.StartsWith("margin", StringComparison.Ordinal))) &&
                !(prop.StartsWith("header", StringComparison.Ordinal) || prop.StartsWith("footer", StringComparison.Ordinal)) || (prop is "headerCenter" or "footerCenter" && !SameValue(SheetProp(t, prop), SheetProp(f, prop)) && !asked.Any(a => a.StartsWith("header", StringComparison.Ordinal) || a.StartsWith("footer", StringComparison.Ordinal) || a == "pageNumber")))
            {
                if (!SameValue(SheetProp(t, prop), SheetProp(f, prop)))
                {
                    yield return $"Sheet setting '{prop}' was changed without a task asking for it.";
                }
            }
        }
        bool widthsChanged = t.ColWidths.Count != f.ColWidths.Count || t.ColWidths.Any(kv => Math.Abs(f.ColWidth(kv.Key) - kv.Value) > 0.01);
        if (widthsChanged && !asked.Contains("colWidth"))
        {
            yield return "Column widths were changed (flagged only).";
        }
    }

    private static object? SheetProp(SheetModel s, string prop) => prop switch
    {
        "name" => s.Name,
        "showGridlines" => s.ShowGridlines,
        "zoom" => s.Zoom,
        "orientation" => s.Orientation,
        "paperSize" => s.PaperSize,
        "marginTop" => s.MarginTop,
        "marginBottom" => s.MarginBottom,
        "marginLeft" => s.MarginLeft,
        "marginRight" => s.MarginRight,
        "marginHeader" => s.MarginHeader,
        "marginFooter" => s.MarginFooter,
        "headerLeft" => s.Header[0],
        "headerCenter" => s.Header[1],
        "headerRight" => s.Header[2],
        "footerLeft" => s.Footer[0],
        "footerCenter" => s.Footer[1],
        "footerRight" => s.Footer[2],
        "pageNumber" => s.PageNumberLocation(),
        _ => null,
    };

    private static double? DefaultTolerance(string? prop) => prop?.StartsWith("margin", StringComparison.Ordinal) == true ? 0.05 : null;

    private static IEnumerable<string> RelatedStyleProps(string prop) => prop switch
    {
        "sub" or "sup" or "subscript" or "superscript" => ["sub", "sup"],
        "borders" or "outsideBorder" => ["borderTop", "borderBottom", "borderLeft", "borderRight"],
        "color" => ["fontColor"],
        "hAlign" => ["hAlign", "indent"],
        "indent" => ["indent", "hAlign"],
        _ => [prop],
    };

    /// <summary>Expands "A1:E1", "F2:F7", a whole column "B" or a whole row "1" (limited to the template's used range).</summary>
    public static List<string> ExpandRange(string? range, SheetModel template)
    {
        if (string.IsNullOrWhiteSpace(range))
        {
            return [];
        }
        range = range.Replace("$", "", StringComparison.Ordinal).ToUpperInvariant();
        var used = template.UsedRange() ?? (0, 0, 0, 0);
        if (range.All(char.IsDigit) || (range.Contains(':') && range.Split(':').All(p => p.All(char.IsDigit))))
        {
            var parts = range.Split(':');
            int r1 = int.Parse(parts[0], CultureInfo.InvariantCulture) - 1;
            int r2 = int.Parse(parts[^1], CultureInfo.InvariantCulture) - 1;
            return Address.ExpandRange($"{Address.ToAddress(used.MinCol, r1)}:{Address.ToAddress(used.MaxCol, r2)}").ToList();
        }
        if (range.All(char.IsLetter) || (range.Contains(':') && range.Split(':').All(p => p.All(char.IsLetter))))
        {
            var parts = range.Split(':');
            int c1 = Address.ColumnIndex(parts[0]);
            int c2 = Address.ColumnIndex(parts[^1]);
            return Address.ExpandRange($"{Address.ToAddress(c1, used.MinRow)}:{Address.ToAddress(c2, used.MaxRow)}").ToList();
        }
        return Address.ExpandRange(range).ToList();
    }

    private static List<string> DimensionKeys(string range, bool columns)
    {
        var parts = range.Replace("$", "", StringComparison.Ordinal).ToUpperInvariant().Split(':');
        if (columns)
        {
            int c1 = Address.ColumnIndex(parts[0]);
            int c2 = Address.ColumnIndex(parts[^1]);
            return Enumerable.Range(c1, c2 - c1 + 1).Select(Address.ColumnName).ToList();
        }
        int r1 = int.Parse(parts[0], CultureInfo.InvariantCulture);
        int r2 = int.Parse(parts[^1], CultureInfo.InvariantCulture);
        return Enumerable.Range(r1, r2 - r1 + 1).Select(r => r.ToString(CultureInfo.InvariantCulture)).ToList();
    }

    private static IEnumerable<string> Neighbours(List<string> cells)
    {
        foreach (string a in cells)
        {
            var p = CellAddress.Parse(a);
            if (p.Row > 0) yield return Address.ToAddress(p.Col, p.Row - 1);
            yield return Address.ToAddress(p.Col, p.Row + 1);
            if (p.Col > 0) yield return Address.ToAddress(p.Col - 1, p.Row);
            yield return Address.ToAddress(p.Col + 1, p.Row);
        }
    }

    private static bool StripAbsolute(string expectedR1C1, string actualR1C1) =>
        // An absolute reference like R2C4 instead of RC[-2]: same shape apart from the reference style.
        System.Text.RegularExpressions.Regex.Replace(expectedR1C1, @"R(\[-?\d+\]|\d+)?C(\[-?\d+\]|\d+)?", "REF") ==
        System.Text.RegularExpressions.Regex.Replace(actualR1C1, @"R(\[-?\d+\]|\d+)?C(\[-?\d+\]|\d+)?", "REF");

    private static bool SameValue(object? a, object? b)
    {
        if (a is null || b is null)
        {
            return (a is null || a is false || (a is string sa && (sa.Length == 0 || sa == "none"))) &&
                   (b is null || b is false || (b is string sb && (sb.Length == 0 || sb == "none")));
        }
        if (ValueMatcher.ToDouble(a) is double x && ValueMatcher.ToDouble(b) is double y)
        {
            return Math.Abs(x - y) < 0.01;
        }
        return string.Equals(Convert.ToString(a, CultureInfo.InvariantCulture), Convert.ToString(b, CultureInfo.InvariantCulture), StringComparison.OrdinalIgnoreCase);
    }

    private static string Show(CellModel c) => c.Formula ?? (c.Value.IsEmpty ? "" : Display(c.Value));

    private static string Display(CellValue v) => v.Kind switch
    {
        CellValueKind.Empty => "",
        CellValueKind.Number => v.Number.ToString("0.##########", CultureInfo.InvariantCulture),
        CellValueKind.Text => v.Text,
        CellValueKind.Boolean => v.Boolean ? "TRUE" : "FALSE",
        _ => v.ErrorCode,
    };
}
