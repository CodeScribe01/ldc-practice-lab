using System.Diagnostics.CodeAnalysis;

namespace LdcApp.Core.Formula;

/// <summary>
/// Entry point for the Excel 2013-compatible formula engine (single sheet, A1 references).
/// Mirrors frontend/src/engines/formula; both are verified against shared/test-vectors/formula-cases.json.
/// </summary>
public static class FormulaEngine
{
    // ---------- sheets ----------

    /// <summary>
    /// Evaluates every cell. Input keys are A1 addresses (any case, $ allowed); the result is keyed by
    /// normalised addresses ("B3") and contains every input cell. Cycles yield #CIRC!, unparsable formulas #NAME?.
    /// </summary>
    public static IReadOnlyDictionary<string, CellValue> EvaluateSheet(IReadOnlyDictionary<string, CellInput> cells) =>
        SheetEvaluator.Evaluate(cells);

    // ---------- parsing ----------

    /// <summary>True if the formula (with or without "=") parses; otherwise <paramref name="error"/> describes the problem.</summary>
    public static bool TryParse(string formula, out string? error)
    {
        if (FormulaParser.TryParse(formula, out _, out var exception))
        {
            error = null;
            return true;
        }

        error = exception.Message;
        return false;
    }

    /// <summary>Parses a formula (with or without "=") into an AST. Throws <see cref="FormulaParseException"/>.</summary>
    public static Expr ParseFormula(string formula) => FormulaParser.Parse(formula);

    /// <summary>Non-throwing parse returning the AST or the structured parse error (message + position).</summary>
    public static bool TryParseFormula(string formula, [NotNullWhen(true)] out Expr? ast, [NotNullWhen(false)] out FormulaParseException? error) =>
        FormulaParser.TryParse(formula, out ast, out error);

    // ---------- formula transforms / analysis ----------

    /// <summary>Excel fill-handle/copy adjustment; out-of-bounds references become #REF!. Throws <see cref="FormulaParseException"/>.</summary>
    public static string ShiftFormula(string formula, int dRow, int dCol) => FormulaTransforms.ShiftFormula(formula, dRow, dCol);

    /// <summary>Canonical position-independent R1C1 text, e.g. "=D2/E2" at F2 -> "=RC[-2]/RC[-1]". Throws <see cref="FormulaParseException"/>.</summary>
    public static string ToR1C1Pattern(string formula, string hostAddress) => FormulaTransforms.ToR1C1Pattern(formula, hostAddress);

    /// <summary>Uppercase function names used (nested included), unique, in order of appearance. Throws <see cref="FormulaParseException"/>.</summary>
    public static IReadOnlyList<string> FunctionsUsed(string formula) => FormulaAnalysis.FunctionsUsed(formula);

    /// <summary>Referenced cells/ranges as normalised A1 text without $ ("D2", "B2:E2"). Throws <see cref="FormulaParseException"/>.</summary>
    public static IReadOnlyList<string> ReferencedRanges(string formula) => FormulaAnalysis.ReferencedRanges(formula);

    // ---------- input / display ----------

    /// <summary>Interprets typed cell text like Excel ("" -> empty, "=.." -> formula, "'x" -> text, TRUE, numbers, ...).</summary>
    public static CellInput CoerceInput(string raw) => InputCoercion.Coerce(raw);

    /// <summary>Display text for a value under a number format (null/unknown -> General).</summary>
    public static string FormatValue(CellValue value, string? numFmt) => ValueFormatter.Format(value, numFmt ?? "General");

    // ---------- addresses ----------

    /// <summary>"$B$3" -> (Col 1, Row 2, ColAbs, RowAbs). Throws <see cref="FormatException"/>.</summary>
    public static CellAddress ParseAddress(string address) => CellAddress.Parse(address);

    /// <summary>(1, 2) -> "B3".</summary>
    public static string ToAddress(int col, int row) => Address.ToAddress(col, row);

    /// <summary>0 -> "A", 16383 -> "XFD".</summary>
    public static string ColumnName(int index) => Address.ColumnName(index);

    /// <summary>"A" -> 0, "XFD" -> 16383.</summary>
    public static int ColumnIndex(string name) => Address.ColumnIndex(name);

    /// <summary>"A1:B2" -> ["A1","B1","A2","B2"] (row-major).</summary>
    public static IReadOnlyList<string> ExpandRange(string range) => Address.ExpandRange(range);
}
