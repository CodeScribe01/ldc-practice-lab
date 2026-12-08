using System.Globalization;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using LdcApp.Core.Formula;

namespace LdcApp.Api.Services.Generation;

/// <summary>One dataset of content/efficiency-material/excel-*.json.</summary>
public sealed record ExcelMaterial(
    string Id,
    string Title,
    IReadOnlyList<string> Headers,
    IReadOnlyList<IReadOnlyList<JsonNode?>> Rows,
    int CaseColumn,
    IReadOnlyList<int> NumericColumns,
    (int Numerator, int Denominator)? RatioPair)
{
    public static ExcelMaterial FromJson(JsonObject o)
    {
        var ratio = o["ratioPair"] as JsonArray;
        return new ExcelMaterial(
            o["id"]!.GetValue<string>(),
            o["title"]!.GetValue<string>(),
            (o["headers"] as JsonArray ?? []).Select(h => h!.GetValue<string>()).ToList(),
            (o["rows"] as JsonArray ?? []).Select(r => (IReadOnlyList<JsonNode?>)(r as JsonArray ?? []).Select(c => c?.DeepClone()).ToList()).ToList(),
            o["textColumnForCaseTasks"]?.GetValue<int>() ?? 1,
            (o["numericColumns"] as JsonArray ?? []).Select(c => c!.GetValue<int>()).ToList(),
            ratio is { Count: 2 } ? (ratio[0]!.GetValue<int>(), ratio[1]!.GetValue<int>()) : null);
    }
}

/// <summary>
/// Builds an English Excel-2013 efficiency paper (worksheet + 15 tasks). Model-paper marks follow the published 2025
/// pattern (ten 1-mark tasks, then 2 + 2 + 3 + 4 + 4); the questions are written by this app. Expected results of
/// calculation tasks are computed with the app's own formula engine, so they always agree with the evaluator, and each
/// model answer is checked against its own rubric before the paper is used.
/// Levels (<see cref="PaperLevels"/>): medium = basic formatting with SUM, AVERAGE, MAX/MIN and a text function;
/// hard = all formatting and page-setup tasks with ROUND, an absolute ($) reference and IF; extreme = the harder
/// formatting tasks with an absolute SUM range, nested IF and IF with AND/OR.
/// </summary>
public sealed partial class ExcelPaperBuilder
{
    private readonly ExcelMaterial m;
    private readonly Random rng;
    private readonly ConflictTracker conflicts = new();
    private readonly int n;
    private readonly int lastDataRow;
    private readonly string level;
    private readonly int colCalc;
    private readonly int colCase = -1;
    private readonly int colShare = -1;
    private readonly int colResult = -1;
    private readonly int colGrade = -1;
    private readonly int colCheck = -1;
    private readonly int lastCol;
    private readonly int rowTotal = -1;
    private readonly int rowAverage = -1;
    private readonly int rowStat = -1;
    /// <summary>Data column whose share of the column total is asked (hard/extreme).</summary>
    private readonly int shareCol;
    private readonly string statFunction;
    private readonly string caseFunction;
    private readonly string calcKind;
    private readonly string calcHeader;
    private readonly Dictionary<string, JsonObject> cells = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, double> colWidths = new(StringComparer.OrdinalIgnoreCase);
    /// <summary>Model answers of the calculation tasks built so far (later tasks may use their results).</summary>
    private readonly Dictionary<string, string> answers = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>A task family. Basic tasks are one click on the Home tab; the others need a dialog, the Page Layout tab or a value.</summary>
    private sealed record Candidate(string Skill, double Marks, Func<GenTask?> Make, bool Basic = false);

    public ExcelPaperBuilder(ExcelMaterial material, Random random, string level = PaperLevels.Standard)
    {
        m = material;
        rng = random;
        this.level = level;
        n = m.Rows.Count;
        lastDataRow = n + 1;
        colCalc = m.Headers.Count;
        switch (level)
        {
            case "hard":
                colShare = colCalc + 1;
                colResult = colCalc + 2;
                rowTotal = n + 2;
                rowStat = n + 3;
                break;
            case "extreme":
                colCase = colCalc + 1;
                colShare = colCalc + 2;
                colGrade = colCalc + 3;
                colCheck = colCalc + 4;
                break;
            default:
                colCase = colCalc + 1;
                rowTotal = n + 2;
                rowAverage = n + 3;
                rowStat = n + 4;
                break;
        }
        lastCol = new[] { colCalc, colCase, colShare, colResult, colGrade, colCheck }.Max();
        shareCol = Summable()[0];
        statFunction = rng.Pick(new[] { "MAX", "MIN" });
        caseFunction = rng.Pick(new[] { "UPPER", "PROPER", "LOWER" });

        if (m.RatioPair is { } rp)
        {
            calcKind = "ratio";
            string den = m.Headers[rp.Denominator].ToLowerInvariant();
            calcHeader = den.Contains("time", StringComparison.Ordinal) || den.Contains("hour", StringComparison.Ordinal) ? "Speed (km/h)"
                : den.Contains("fuel", StringComparison.Ordinal) || den.Contains("litre", StringComparison.Ordinal) ? "Mileage (km/l)"
                : $"{m.Headers[rp.Numerator]} per {m.Headers[rp.Denominator]}";
        }
        else if (PriceColumn() is not null)
        {
            calcKind = "product";
            calcHeader = "Amount";
        }
        else
        {
            calcKind = "sum";
            calcHeader = "Total";
        }

        // Preloaded worksheet
        for (int c = 0; c < m.Headers.Count; c++)
        {
            Set(c, 1, m.Headers[c]);
        }
        for (int r = 0; r < n; r++)
        {
            for (int c = 0; c < m.Headers.Count && c < m.Rows[r].Count; c++)
            {
                cells[Address.ToAddress(c, r + 1)] = new JsonObject { ["v"] = m.Rows[r][c]?.DeepClone() };
            }
        }
        Set(colCalc, 1, calcHeader);
        if (colCase >= 0)
        {
            Set(colCase, 1, $"{m.Headers[m.CaseColumn]} ({CaseName(caseFunction)})");
        }
        if (colShare >= 0)
        {
            Set(colShare, 1, $"{m.Headers[shareCol]} Share (%)");
        }
        if (colResult >= 0)
        {
            Set(colResult, 1, "Result");
        }
        if (colGrade >= 0)
        {
            Set(colGrade, 1, "Grade");
        }
        if (colCheck >= 0)
        {
            Set(colCheck, 1, "Check");
        }
        if (rowTotal >= 0)
        {
            Set(0, rowTotal, "Total");
        }
        if (rowAverage >= 0)
        {
            Set(0, rowAverage, "Average");
        }
        if (rowStat >= 0)
        {
            Set(0, rowStat, statFunction == "MAX" ? "Maximum" : "Minimum");
        }

        for (int c = 0; c <= lastCol; c++)
        {
            int longest = cells.Where(kv => CellAddress.Parse(kv.Key).Col == c).Select(kv => kv.Value["v"]?.ToString().Length ?? 0).DefaultIfEmpty(0).Max();
            if (longest > 9)
            {
                colWidths[Address.ColumnName(c)] = Math.Min(28, longest + 2);
            }
        }
    }

    private void Set(int col, int row1, string text) => cells[Address.ToAddress(col, row1 - 1)] = new JsonObject { ["v"] = text };

    private static string Col(int c) => Address.ColumnName(c);

    private static string CaseName(string f) => f switch { "UPPER" => "Upper Case", "LOWER" => "Lower Case", _ => "Proper Case" };

    private int? PriceColumn() => m.NumericColumns.Cast<int?>().FirstOrDefault(c => PriceRegex().IsMatch(m.Headers[c!.Value]));

    [GeneratedRegex("price|rate", RegexOptions.IgnoreCase)]
    private static partial Regex PriceRegex();

    [GeneratedRegex("%|rate|price|per ", RegexOptions.IgnoreCase)]
    private static partial Regex NotSummableRegex();

    // ------------------------------------------------------------------------------------------------
    // Worksheet JSON

    public JsonObject BuildSpreadsheet() => new()
    {
        ["sheets"] = new JsonArray(new JsonObject
        {
            ["name"] = "Sheet1",
            ["cells"] = new JsonObject(cells.OrderBy(kv => CellAddress.Parse(kv.Key).Row).ThenBy(kv => CellAddress.Parse(kv.Key).Col)
                .Select(kv => KeyValuePair.Create(kv.Key, (JsonNode?)kv.Value.DeepClone()))),
            ["colWidths"] = new JsonObject(colWidths.Select(kv => KeyValuePair.Create(kv.Key, (JsonNode?)kv.Value))),
            ["rowHeights"] = new JsonObject(),
            ["showGridlines"] = true,
            ["zoom"] = 100,
            ["page"] = new JsonObject
            {
                ["orientation"] = "portrait",
                ["size"] = "A4",
                ["margins"] = new JsonObject { ["top"] = 0.75, ["bottom"] = 0.75, ["left"] = 0.7, ["right"] = 0.7, ["header"] = 0.3, ["footer"] = 0.3 },
                ["header"] = new JsonObject { ["left"] = "", ["center"] = "", ["right"] = "" },
                ["footer"] = new JsonObject { ["left"] = "", ["center"] = "", ["right"] = "" },
            },
        }),
    };

    // ------------------------------------------------------------------------------------------------
    // Papers

    /// <summary>15 tasks: ten 1-mark formatting/page tasks, then 2 + 2 + 3 + 4 + 4 mark calculation tasks = 25.</summary>
    public List<JsonObject> BuildModelTasks()
    {
        var list = new List<GenTask>();
        var pool = OneMarkTasks().ToList();
        pool = level switch
        {
            "medium" => pool.Where(c => c.Basic).ToList(),
            "extreme" => pool.Where(c => !c.Basic).ToList(),
            _ => pool,
        };
        foreach (var c in rng.Shuffled(pool))
        {
            if (list.Count == 10)
            {
                break;
            }
            if (c.Make() is { } t)
            {
                list.Add(t);
            }
        }
        if (list.Count < 10)
        {
            throw new InvalidOperationException("Not enough conflict-free formatting tasks for this dataset.");
        }
        switch (level)
        {
            case "hard":
                list.Add(RowCalcTask(2, 1, 1));
                list.Add(TotalRowTask(2, 1, 1));
                list.Add(StatTask(3, 2, 1));
                list.Add(ShareTask(4, 2, 2));
                list.Add(IfTask(4, 2, 2));
                break;
            case "extreme":
                list.Add(CaseTask(2, 1, 1));
                list.Add(RowCalcTask(2, 1, 1));
                list.Add(ShareTask(3, 2, 1));
                list.Add(GradeTask(4, 2, 2));
                list.Add(AndOrTask(4, 2, 2));
                break;
            default:
                list.Add(CaseTask(2, 1, 1));
                list.Add(RowCalcTask(2, 1, 1));
                list.Add(StatTask(3, 2, 1));
                list.Add(AverageRowTask(4, 2, 2));
                list.Add(TotalRowTask(4, 2, 2));
                break;
        }
        return list.Select((t, i) => t.ToJson((i + 1).ToString(CultureInfo.InvariantCulture), i + 1)).ToList();
    }

    public List<JsonObject> BuildLessonTasks(string skill)
    {
        var calc = new List<Candidate>
        {
            new("excel.function.text", 2, () => CaseTask(2, 1, 1)),
            new(calcKind == "sum" ? "excel.function.sum" : "excel.formula.basic", 2, () => RowCalcTask(2, 1, 1)),
            new("excel.fillHandle", 2, () => RowCalcTask(2, 1, 1)),
            new(statFunction == "MAX" ? "excel.function.max" : "excel.function.min", 3, () => StatTask(3, 2, 1)),
            new("excel.function.average", 4, () => AverageRowTask(4, 2, 2)),
            new("excel.function.sum", 4, () => TotalRowTask(4, 2, 2)),
        };
        var all = OneMarkTasks().Concat(calc).ToList();
        var matching = rng.Shuffled(all.Where(c => c.Skill == skill));
        if (matching.Count == 0)
        {
            string prefix = skill == "excel.select.range" ? "excel.font" : string.Join('.', skill.Split('.').Take(2));
            matching = rng.Shuffled(all.Where(c => c.Skill.StartsWith(prefix, StringComparison.Ordinal)));
        }
        var tasks = new List<GenTask>();
        foreach (var c in matching)
        {
            if (tasks.Count == 3)
            {
                break;
            }
            if (c.Make() is { } t)
            {
                tasks.Add(t);
            }
        }
        return tasks.Select((t, i) => t.ToJson((i + 1).ToString(CultureInfo.InvariantCulture), i + 1)).ToList();
    }

    // ------------------------------------------------------------------------------------------------
    // Calculation tasks (formula marks + result marks, scored per check)

    private GenTask CaseTask(double marks, double formulaMarks, double valueMarks)
    {
        string src = Col(m.CaseColumn);
        string dst = Col(colCase);
        string range = $"{dst}2:{dst}{lastDataRow}";
        string formula = $"={caseFunction}({src}2)";
        return Calc(range, [formula], marks, formulaMarks, valueMarks, "excel.function.text", [caseFunction],
            $"In column {dst} ({range}), show the {m.Headers[m.CaseColumn]} of every row in {caseFunction switch { "UPPER" => "UPPER CASE", "LOWER" => "lower case", _ => "Proper Case" }} using a text function.",
            row => $"={caseFunction}({src}{row})");
    }

    private GenTask RowCalcTask(double marks, double formulaMarks, double valueMarks)
    {
        string dst = Col(colCalc);
        string range = $"{dst}2:{dst}{lastDataRow}";
        switch (calcKind)
        {
            case "ratio":
            {
                var (a, b) = m.RatioPair!.Value;
                string ca = Col(a), cb = Col(b);
                return Calc(range, [$"={ca}2/{cb}2", $"=({ca}2/{cb}2)", $"=ROUND({ca}2/{cb}2,2)", $"=ROUND({ca}2/{cb}2,1)"], marks, formulaMarks, valueMarks, "excel.formula.basic", [],
                    $"In column {dst} ({calcHeader}), calculate {m.Headers[a]} ÷ {m.Headers[b]} for every row ({range}) using a formula, and fill it down.",
                    row => $"={ca}{row}/{cb}{row}");
            }
            case "product":
            {
                int price = PriceColumn()!.Value;
                int qty = m.NumericColumns.First(c => c != price);
                string cq = Col(qty), cp = Col(price);
                return Calc(range, [$"={cq}2*{cp}2", $"={cp}2*{cq}2", $"=PRODUCT({cq}2:{cp}2)", $"=PRODUCT({cp}2:{cq}2)", $"=PRODUCT({cq}2,{cp}2)", $"=PRODUCT({cp}2,{cq}2)"],
                    marks, formulaMarks, valueMarks, "excel.formula.basic", [],
                    $"In column {dst} (Amount), calculate {m.Headers[qty]} × {m.Headers[price]} for every row ({range}) using a formula, and fill it down.",
                    row => $"={cq}{row}*{cp}{row}");
            }
            default:
            {
                var cols = m.NumericColumns.Select(Col).ToList();
                var patterns = SumPatterns(cols, "2");
                return Calc(range, patterns, marks, formulaMarks, valueMarks, "excel.function.sum", [],
                    $"In column {dst} (Total), calculate the total of {JoinNames(m.NumericColumns)} for every row ({range}) using a formula or the SUM function, and fill it down.",
                    row => SumPatterns(cols, row.ToString(CultureInfo.InvariantCulture))[0]);
            }
        }
    }

    private GenTask StatTask(double marks, double formulaMarks, double valueMarks)
    {
        var (first, last) = NumericSpan(m.NumericColumns);
        string range = $"{Col(first)}{rowStat}:{Col(last)}{rowStat}";
        string label = statFunction == "MAX" ? "maximum" : "minimum";
        return Calc(range, [$"={statFunction}({Col(first)}2:{Col(first)}{lastDataRow})"], marks, formulaMarks, valueMarks,
            statFunction == "MAX" ? "excel.function.max" : "excel.function.min", [statFunction],
            $"In row {rowStat} ({range}), find the {label} value of each numeric column using the {statFunction} function.",
            null, (col) => $"={statFunction}({col}2:{col}{lastDataRow})");
    }

    private GenTask AverageRowTask(double marks, double formulaMarks, double valueMarks)
    {
        var (first, last) = NumericSpan(m.NumericColumns);
        string range = $"{Col(first)}{rowAverage}:{Col(last)}{rowAverage}";
        string c0 = Col(first);
        return Calc(range, [$"=AVERAGE({c0}2:{c0}{lastDataRow})", $"=SUM({c0}2:{c0}{lastDataRow})/{n}"], marks, formulaMarks, valueMarks, "excel.function.average", [],
            $"In row {rowAverage} ({range}), calculate the average of each numeric column using the AVERAGE function.",
            null, col => $"=AVERAGE({col}2:{col}{lastDataRow})");
    }

    private GenTask TotalRowTask(double marks, double formulaMarks, double valueMarks)
    {
        var (first, last) = NumericSpan(Summable());
        string range = $"{Col(first)}{rowTotal}:{Col(last)}{rowTotal}";
        string c0 = Col(first);
        var rows = Enumerable.Range(2, n).Select(r => c0 + r.ToString(CultureInfo.InvariantCulture)).ToList();
        return Calc(range, [$"=SUM({c0}2:{c0}{lastDataRow})", "=" + string.Join('+', rows)], marks, formulaMarks, valueMarks, "excel.function.sum", [],
            $"In row {rowTotal} ({range}), calculate the column total{(first == last ? "" : "s")} of {JoinNames(Enumerable.Range(first, last - first + 1).ToList())} using the SUM function.",
            null, col => $"=SUM({col}2:{col}{lastDataRow})");
    }

    /// <summary>Numeric columns whose total makes sense (not rates, prices or percentages); all numeric columns if none.</summary>
    private List<int> Summable()
    {
        var summable = m.NumericColumns.Where(c => !NotSummableRegex().IsMatch(m.Headers[c])).ToList();
        return summable.Count > 0 ? summable : [.. m.NumericColumns];
    }

    // ------------------------------------------------------------------------------------------------
    // Hard / extreme calculation tasks

    /// <summary>Each row's share of a column total, in %, with ROUND and an absolute reference (to the Total row, or to a SUM range when there is none).</summary>
    private GenTask ShareTask(double marks, double formulaMarks, double valueMarks)
    {
        string c = Col(shareCol);
        string dst = Col(colShare);
        string range = $"{dst}2:{dst}{lastDataRow}";
        string header = m.Headers[shareCol];
        string sumAbs = $"SUM(${c}$2:${c}${lastDataRow})";
        string sumMixed = $"SUM({c}$2:{c}${lastDataRow})";
        bool totalCell = rowTotal >= 0;
        string[] denominators = totalCell ? [$"${c}${rowTotal}", $"{c}${rowTotal}", sumAbs, sumMixed] : [sumAbs, sumMixed];
        var patterns = (from d in denominators
                        from num in new[] { $"{c}2", $"${c}2" }
                        from body in new[] { $"{num}/{d}*100", $"{num}*100/{d}", $"100*{num}/{d}", $"({num}/{d})*100" }
                        select $"=ROUND({body},2)").ToList();
        string instruction = totalCell
            ? $"In column {dst} ({range}), calculate each row's {header} as a percentage of the {header} total in {c}{rowTotal} ({c}2 ÷ {c}{rowTotal} × 100), rounded to 2 decimal places with the ROUND function. Use an absolute reference ($) to {c}{rowTotal} so that the formula can be filled down."
            : $"In column {dst} ({range}), calculate each row's {header} as a percentage of the column total ({c}2 ÷ SUM({c}2:{c}{lastDataRow}) × 100), rounded to 2 decimal places with the ROUND function. Make the SUM range absolute ($) so that the formula can be filled down.";
        return Calc(range, patterns, marks, formulaMarks, valueMarks, "excel.reference.absolute", ["ROUND", .. totalCell ? Array.Empty<string>() : ["SUM"]], instruction,
            row => $"=ROUND({c}{row}/{denominators[0]}*100,2)");
    }

    /// <summary>A two-way IF on one numeric column.</summary>
    private GenTask IfTask(double marks, double formulaMarks, double valueMarks)
    {
        int col = m.NumericColumns.Where(x => x != shareCol).DefaultIfEmpty(shareCol).OrderByDescending(x => Values(x).Distinct().Count()).First();
        double t = TwoWayThreshold(Values(col));
        var (yes, no) = rng.Pick(new[] { ("High", "Low"), ("Above", "Below") });
        string c = Col(col);
        string dst = Col(colResult);
        string range = $"{dst}2:{dst}{lastDataRow}";
        string tt = Check.Num(t);
        return Calc(range, [], marks, formulaMarks, valueMarks, "excel.function.if", ["IF"],
            $"In column {dst} (Result, {range}), use the IF function to show \"{yes}\" when {m.Headers[col]} (column {c}) is {tt} or more, and \"{no}\" otherwise. Fill the formula down.",
            row => $"=IF({c}{row}>={tt},\"{yes}\",\"{no}\")");
    }

    /// <summary>Nested IF: grades A, B and C on one numeric column.</summary>
    private GenTask GradeTask(double marks, double formulaMarks, double valueMarks)
    {
        int col = m.NumericColumns.OrderByDescending(x => Values(x).Distinct().Count()).First();
        var (high, low) = GradeThresholds(Values(col));
        string c = Col(col);
        string dst = Col(colGrade);
        string range = $"{dst}2:{dst}{lastDataRow}";
        string th = Check.Num(high), tl = Check.Num(low);
        return Calc(range, [], marks, formulaMarks, valueMarks, "excel.function.if", ["IF"],
            $"In column {dst} (Grade, {range}), use nested IF functions on {m.Headers[col]} (column {c}): show \"A\" when it is {th} or more, \"B\" when it is {tl} or more (but less than {th}), and \"C\" otherwise. Fill the formula down.",
            row => $"=IF({c}{row}>={th},\"A\",IF({c}{row}>={tl},\"B\",\"C\"))");
    }

    /// <summary>IF with AND (both conditions) or OR (either condition) on two numeric columns.</summary>
    private GenTask AndOrTask(double marks, double formulaMarks, double valueMarks)
    {
        var cols = m.NumericColumns.OrderBy(x => x).Take(2).ToList();
        if (cols.Count < 2)
        {
            throw new InvalidOperationException("AND/OR tasks need two numeric columns.");
        }
        string op = rng.Pick(new[] { "AND", "OR" });
        var (t1, t2) = PairThresholds(Values(cols[0]), Values(cols[1]), op);
        string c1 = Col(cols[0]), c2 = Col(cols[1]);
        string dst = Col(colCheck);
        string range = $"{dst}2:{dst}{lastDataRow}";
        string a = Check.Num(t1), b = Check.Num(t2);
        string rule = op == "AND"
            ? $"only when {m.Headers[cols[0]]} (column {c1}) is at least {a} and {m.Headers[cols[1]]} (column {c2}) is at least {b}"
            : $"when {m.Headers[cols[0]]} (column {c1}) is at least {a} or {m.Headers[cols[1]]} (column {c2}) is at least {b} (either one is enough)";
        return Calc(range, [], marks, formulaMarks, valueMarks, "excel.function.if", ["IF", op],
            $"In column {dst} (Check, {range}), use IF with {op} to show \"Yes\" {rule}; otherwise show \"No\". Fill the formula down.",
            row => $"=IF({op}({c1}{row}>={a},{c2}{row}>={b}),\"Yes\",\"No\")");
    }

    private List<double> Values(int col) => m.Rows.Select(r => col < r.Count && r[col] is JsonValue v && v.TryGetValue<double>(out double d) ? d : double.NaN)
        .Where(d => !double.IsNaN(d)).ToList();

    /// <summary>Round-number thresholds across the range of the values (step chosen from the spread).</summary>
    private static List<double> Grid(List<double> v)
    {
        if (v.Count < 3)
        {
            throw new InvalidOperationException("Too few values for a condition task.");
        }
        double spread = v.Max() - v.Min();
        double step = spread <= 5 ? 0.5 : spread <= 20 ? 1 : spread <= 100 ? 5 : spread <= 500 ? 10 : spread <= 2000 ? 50 : spread <= 10000 ? 100 : 500;
        var grid = new List<double>();
        for (double t = Math.Ceiling(v.Min() / step) * step; t <= v.Max(); t += step)
        {
            grid.Add(Math.Round(t, 2));
        }
        return grid;
    }

    /// <summary>A round threshold that splits the rows as evenly as possible (at least one row on each side).</summary>
    private static double TwoWayThreshold(List<double> v)
    {
        var options = Grid(v).Select(t => (T: t, Above: v.Count(x => x >= t))).Where(o => o.Above >= 1 && o.Above <= v.Count - 1).ToList();
        if (options.Count == 0)
        {
            throw new InvalidOperationException("No threshold splits the rows.");
        }
        return options.OrderBy(o => Math.Abs(o.Above * 2 - v.Count)).ThenBy(o => o.T).First().T;
    }

    /// <summary>Two round thresholds giving three non-empty bands (A, B, C) as even as possible.</summary>
    private static (double High, double Low) GradeThresholds(List<double> v)
    {
        var grid = Grid(v);
        var options = (from hi in grid
                       from lo in grid
                       where lo < hi
                       let a = v.Count(x => x >= hi)
                       let b = v.Count(x => x >= lo && x < hi)
                       let c = v.Count - a - b
                       where a >= 1 && b >= 1 && c >= 1
                       select (hi, lo, Min: Math.Min(a, Math.Min(b, c)), Spread: Math.Abs(a - b) + Math.Abs(b - c))).ToList();
        if (options.Count == 0)
        {
            throw new InvalidOperationException("No thresholds give three grades.");
        }
        var best = options.OrderByDescending(o => o.Min).ThenBy(o => o.Spread).ThenByDescending(o => o.hi).ThenBy(o => o.lo).First();
        return (best.hi, best.lo);
    }

    /// <summary>
    /// Thresholds for two columns so that some rows give "Yes" and some "No", and at least one row meets exactly one
    /// condition (so AND and OR give different results there).
    /// </summary>
    private static (double A, double B) PairThresholds(List<double> x, List<double> y, string op)
    {
        int n = Math.Min(x.Count, y.Count);
        var options = (from a in Grid(x)
                       from b in Grid(y)
                       let first = Enumerable.Range(0, n).Select(i => x[i] >= a).ToList()
                       let second = Enumerable.Range(0, n).Select(i => y[i] >= b).ToList()
                       let yes = Enumerable.Range(0, n).Count(i => op == "AND" ? first[i] && second[i] : first[i] || second[i])
                       let oneOnly = Enumerable.Range(0, n).Count(i => first[i] != second[i])
                       where yes >= 1 && yes <= n - 1 && oneOnly >= 1
                       select (a, b, Balance: Math.Abs(yes * 2 - n), oneOnly)).ToList();
        if (options.Count == 0)
        {
            throw new InvalidOperationException($"No thresholds make the {op} condition meaningful.");
        }
        var best = options.OrderBy(o => o.Balance).ThenByDescending(o => o.oneOnly).ThenBy(o => o.a).ThenBy(o => o.b).First();
        return (best.a, best.b);
    }

    /// <summary>Contiguous run of numeric columns starting at the first one.</summary>
    private static (int First, int Last) NumericSpan(IReadOnlyList<int> cols)
    {
        var sorted = cols.OrderBy(c => c).ToList();
        int last = sorted[0];
        foreach (int c in sorted.Skip(1))
        {
            if (c != last + 1)
            {
                break;
            }
            last = c;
        }
        return (sorted[0], last);
    }

    private static List<string> SumPatterns(List<string> cols, string row)
    {
        var list = new List<string>
        {
            "=" + string.Join('+', cols.Select(c => c + row)),
            "=SUM(" + string.Join(',', cols.Select(c => c + row)) + ")",
        };
        bool contiguous = cols.Select(Address.ColumnIndex).Zip(cols.Skip(1).Select(Address.ColumnIndex)).All(p => p.Second == p.First + 1);
        if (contiguous)
        {
            list.Insert(0, $"=SUM({cols[0]}{row}:{cols[^1]}{row})");
        }
        if (cols.Count == 2)
        {
            list.Add($"={cols[1]}{row}+{cols[0]}{row}");
        }
        return list;
    }

    private string JoinNames(IReadOnlyList<int> cols)
    {
        var names = cols.Select(c => m.Headers[c]).ToList();
        return names.Count == 1 ? names[0] : string.Join(", ", names.Take(names.Count - 1)) + " and " + names[^1];
    }

    /// <summary>
    /// Builds a formula task: one formula check (structure, R1C1 pattern) and one value check whose expected results are
    /// computed by the formula engine from the canonical formula.
    /// </summary>
    private GenTask Calc(string range, List<string> patterns, double marks, double formulaMarks, double valueMarks, string skill, string[] functions,
        string instruction, Func<int, string>? perRow, Func<string, string>? perColumn = null)
    {
        var targets = Address.ExpandRange(range);
        if (!conflicts.TryReserve(targets.Select(a => $"{a}:content").ToArray()))
        {
            throw new InvalidOperationException("Calculation targets overlap.");
        }
        var inputs = new Dictionary<string, CellInput>(StringComparer.OrdinalIgnoreCase);
        foreach (var (address, cell) in cells)
        {
            inputs[address] = cell["v"] switch
            {
                JsonValue v when v.TryGetValue<double>(out double d) => CellInput.Value(CellValue.FromNumber(d)),
                JsonValue v when v.TryGetValue<string>(out string? s) => CellInput.Value(CellValue.FromText(s)),
                _ => CellInput.Value(CellValue.Empty),
            };
        }
        foreach (var (address, formula) in answers)
        {
            inputs[address] = CellInput.Formula(formula);
        }
        var mine = targets.ToDictionary(a => a, a =>
        {
            var p = CellAddress.Parse(a);
            return perColumn is not null ? perColumn(Col(p.Col)) : perRow!(p.Row + 1);
        }, StringComparer.OrdinalIgnoreCase);
        foreach (var (address, formula) in mine)
        {
            inputs[address] = CellInput.Formula(formula);
        }
        // The model answer must pass its own formula check in every cell.
        var accepted = patterns.Select(x => FormulaEngine.ToR1C1Pattern(x, targets[0])).ToHashSet(StringComparer.Ordinal);
        foreach (var (address, formula) in mine)
        {
            bool ok = patterns.Count == 0
                ? functions.All(f => FormulaEngine.FunctionsUsed(formula).Contains(f, StringComparer.OrdinalIgnoreCase))
                : accepted.Contains(FormulaEngine.ToR1C1Pattern(formula, address));
            if (!ok)
            {
                throw new InvalidOperationException($"The model answer {formula} in {address} does not pass its own check.");
            }
        }
        var values = FormulaEngine.EvaluateSheet(inputs);
        foreach (var (address, formula) in mine)
        {
            answers[address] = formula;
        }
        var expected = new JsonArray(targets.Select(a => values[a] switch
        {
            { IsNumber: true } v => (JsonNode)Math.Round(v.Number, 6),
            { IsText: true } v => v.Text,
            { IsBoolean: true } v => v.Boolean,
            var v => throw new InvalidOperationException($"Canonical formula for {a} evaluates to {v.ErrorCode}."),
        }).ToArray());

        var formulaCheck = Check.Make("formula", $"Formula in {range}", o =>
        {
            o["range"] = range;
            o["patterns"] = new JsonArray(patterns.Select(x => (JsonNode)x).ToArray());
            if (functions.Length > 0)
            {
                o["functions"] = new JsonArray(functions.Select(x => (JsonNode)x).ToArray());
            }
            o["marks"] = formulaMarks;
            o["answer"] = mine[targets[0]];
        });
        var valueCheck = Check.Make("value", $"Correct results in {range}", o =>
        {
            o["range"] = range;
            o["values"] = expected;
            o["marks"] = valueMarks;
        });
        return new GenTask(instruction, null, marks, skill, Check.Array(formulaCheck, valueCheck), "perCheck");
    }

    // ------------------------------------------------------------------------------------------------
    // One-mark formatting / page tasks

    private IEnumerable<Candidate> OneMarkTasks()
    {
        string lastCol = Col(this.lastCol);
        string lastOrig = Col(m.Headers.Count - 1);
        string header = $"A1:{lastCol}1";
        string table = $"A1:{lastOrig}{lastDataRow}";
        int k = rng.Next(2, lastDataRow + 1);
        int k2 = rng.Next(2, lastDataRow + 1);
        var textCols = Enumerable.Range(0, m.Headers.Count).Where(c => !m.NumericColumns.Contains(c)).ToList();
        int textCol = textCols.Count > 1 ? textCols[1] : textCols.FirstOrDefault();
        int numCol = rng.Pick(m.NumericColumns);
        string textRange = $"{Col(textCol)}2:{Col(textCol)}{lastDataRow}";
        string numRange = $"{Col(numCol)}2:{Col(numCol)}{lastDataRow}";
        var fill = rng.Pick(ColourChoice.Fill);
        var font = rng.Pick(ColourChoice.Font);

        yield return new("excel.font.bold", 1, () => Style(header, "bold", true, $"Make the heading row ({header}) bold.", "excel.font.bold"), Basic: true);
        yield return new("excel.fill", 1, () => Style(header, "fill", Check.Family(fill.Family), $"Fill the heading row ({header}) with {fill.En} colour.", "excel.fill"), Basic: true);
        yield return new("excel.font.color", 1, () => Style(header, "fontColor", Check.Family(font.Family), $"Change the font colour of the heading row ({header}) to {font.En}.", "excel.font.color"), Basic: true);
        int size = rng.Pick(new[] { 12, 14 });
        yield return new("excel.font.size", 1, () => Style(header, "fontSize", size, $"Set the font size of the heading row ({header}) to {size}.", "excel.font.size"), Basic: true);
        yield return new("excel.align.horizontal", 1, () => Style(header, "hAlign", "center", $"Centre-align the heading row ({header}).", "excel.align.horizontal"), Basic: true);
        yield return new("excel.align.vertical", 1, () => Style(header, "vAlign", "center", $"Middle-align the heading row ({header}) vertically.", "excel.align.vertical"), Basic: true);
        yield return new("excel.font.italic", 1, () => Style(textRange, "italic", true, $"Make the {m.Headers[textCol]} entries ({textRange}) italic.", "excel.font.italic"), Basic: true);
        yield return new("excel.font.underline", 1, () => Style($"A{k}", "underline", "single", $"Underline cell A{k}.", "excel.font.underline"), Basic: true);
        yield return new("excel.font.doubleUnderline", 1, () => Style($"{Col(textCol)}{k2}", "underline", "double", $"Apply a double underline to cell {Col(textCol)}{k2}.", "excel.font.doubleUnderline"));
        yield return new("excel.font.strike", 1, () => Style($"A{k}:{lastOrig}{k}", "strike", true, $"Apply strikethrough to row {k} of the table (A{k}:{lastOrig}{k}).", "excel.font.strike"));
        yield return new("excel.numberFormat", 1, () => Style(numRange, "numFmt", "0.00", $"Show the {m.Headers[numCol]} values ({numRange}) with two decimal places (Number format).", "excel.numberFormat"));
        yield return new("excel.align.horizontal", 1, () => Style(numRange, "hAlign", "center", $"Centre-align the {m.Headers[numCol]} values ({numRange}).", "excel.align.horizontal"));
        yield return new("excel.align.indent", 1, () => Style(textRange, "indent", 1, $"Increase the indent of {textRange} by one level.", "excel.align.indent"));
        yield return new("excel.borders", 1, () => Style(table, "borders", "thin", $"Apply All Borders to the table {table}.", "excel.borders", "borders"), Basic: true);
        yield return new("excel.borders", 1, () => Style(table, "outsideBorder", "thick", $"Apply a Thick Box Border around the table {table}.", "excel.borders", "borders"));
        yield return new("excel.font.superscript", 1, () => Style($"{Col(m.NumericColumns[0])}1", "sup", true, $"Make the text of cell {Col(m.NumericColumns[0])}1 superscript (Format Cells > Font > Effects).", "excel.font.superscript", "script"));
        string sheetName = rng.Pick(new[] { "Report", "Data", "Summary" });
        yield return new("excel.sheet.rename", 1, () => Sheet("name", sheetName, $"Rename the worksheet Sheet1 to \"{sheetName}\".", "excel.sheet.rename"), Basic: true);
        yield return new("excel.sheet.gridlines", 1, () => Sheet("showGridlines", false, "Hide the gridlines of the worksheet.", "excel.sheet.gridlines"));
        int zoom = rng.Pick(new[] { 80, 120, 150 });
        yield return new("excel.sheet.zoom", 1, () => Sheet("zoom", zoom, $"Set the zoom of the worksheet to {zoom}%.", "excel.sheet.zoom"), Basic: true);
        yield return new("excel.page.orientation", 1, () => Sheet("orientation", "landscape", "Set the page orientation of the worksheet to Landscape.", "excel.page.orientation"), Basic: true);
        yield return new("excel.page.margins", 1, () =>
            conflicts.TryReserve("sheet:margins")
                ? new GenTask("Set the top, bottom, left and right page margins to 1 inch.", null, 1, "excel.page.margins",
                    new JsonArray(new[] { "marginTop", "marginBottom", "marginLeft", "marginRight" }.Select(p =>
                        (JsonNode)Check.Make("sheet", $"{p} = 1 inch", o => { o["prop"] = p; o["value"] = 1.0; })).ToArray()))
                : null);
        string headerText = AsciiTitle();
        yield return new("excel.page.headerFooter", 1, () => Sheet("headerCenter", Check.Contains(headerText), $"Add the text \"{headerText}\" in the centre section of the page header.", "excel.page.headerFooter", "header"));
        yield return new("excel.page.pageNumber", 1, () => Sheet("pageNumber", "footer-center", "Insert the page number in the centre section of the page footer.", "excel.page.pageNumber", "footer"));
        string widthCol = Col(textCol);
        double current = colWidths.TryGetValue(widthCol, out double w) ? w : 8.43;
        int width = current >= 18 ? 30 : 20;
        yield return new("excel.dimensions", 1, () =>
            conflicts.TryReserve($"col:{widthCol}:width")
                ? new GenTask($"Set the width of column {widthCol} to {width}.", null, 1, "excel.dimensions",
                    Check.Array(Check.Make("colWidth", $"Column {widthCol} width", o => { o["range"] = widthCol; o["value"] = width; })))
                : null);
        int height = rng.Pick(new[] { 25, 30 });
        yield return new("excel.dimensions", 1, () =>
            conflicts.TryReserve("row:1:height")
                ? new GenTask($"Set the height of row 1 to {height}.", null, 1, "excel.dimensions",
                    Check.Array(Check.Make("rowHeight", "Row 1 height", o => { o["range"] = "1"; o["value"] = height; })))
                : null);
    }

    private string AsciiTitle()
    {
        string t = new(m.Title.Where(c => c is >= ' ' and <= '~').ToArray());
        t = string.Join(' ', t.Split(' ', StringSplitOptions.RemoveEmptyEntries));
        int paren = t.IndexOf('(', StringComparison.Ordinal);
        return (paren > 0 ? t[..paren] : t).Trim();
    }

    private GenTask? Style(string range, string prop, JsonNode value, string instruction, string skill, string? key = null)
    {
        var addresses = Address.ExpandRange(range);
        if (!conflicts.TryReserve(addresses.Select(a => $"{a}:{key ?? prop}").ToArray()))
        {
            return null;
        }
        return new GenTask(instruction, null, 1, skill, Check.Array(Check.Make("cellStyle", null, o =>
        {
            o["range"] = range;
            o["prop"] = prop;
            o["value"] = value;
        })));
    }

    private GenTask? Sheet(string prop, JsonNode value, string instruction, string skill, string? key = null)
    {
        if (!conflicts.TryReserve($"sheet:{key ?? prop}"))
        {
            return null;
        }
        return new GenTask(instruction, null, 1, skill, Check.Array(Check.Make("sheet", null, o =>
        {
            o["prop"] = prop;
            o["value"] = value;
        })));
    }
}
