using System.Globalization;

namespace LdcApp.Core.Formula;

/// <summary>Fill-handle shifting and position-independent R1C1 patterns.</summary>
public static class FormulaTransforms
{
    private static readonly ErrorExpr RefError = new(ErrorCodes.Ref);

    private static CellAddress? ShiftAddress(CellAddress a, int dRow, int dCol)
    {
        var col = a.ColAbs ? a.Col : a.Col + dCol;
        var row = a.RowAbs ? a.Row : a.Row + dRow;
        return Address.IsValidCol(col) && Address.IsValidRow(row) ? a with { Col = col, Row = row } : null;
    }

    /// <summary>Moves relative reference parts by (dRow, dCol); out-of-bounds references become #REF!.</summary>
    public static Expr Shift(Expr e, int dRow, int dCol)
    {
        Expr S(Expr x) => Shift(x, dRow, dCol);
        switch (e)
        {
            case RefExpr r:
                return ShiftAddress(r.Address, dRow, dCol) is { } address ? new RefExpr(address) : RefError;
            case RangeExpr range:
                if (ShiftAddress(range.Start, dRow, dCol) is { } start && ShiftAddress(range.End, dRow, dCol) is { } end)
                {
                    var normalized = RangeAddress.Normalize(start, end);
                    return new RangeExpr(normalized.Start, normalized.End);
                }

                return RefError;
            case UnaryExpr u:
                return u with { Operand = S(u.Operand) };
            case PercentExpr p:
                return p with { Operand = S(p.Operand) };
            case BinaryExpr b:
                return b with { Left = S(b.Left), Right = S(b.Right) };
            case ParenExpr p:
                return p with { Inner = S(p.Inner) };
            case FuncExpr f:
                return f with { Args = f.Args.Select(S).ToArray() };
            default:
                return e;
        }
    }

    /// <summary>
    /// Adjusts a formula as Excel does when it is copied/filled by (dRow, dCol): relative parts move,
    /// absolute ($) parts stay. Returns normalised text with a leading "=". Throws <see cref="FormulaParseException"/>.
    /// </summary>
    public static string ShiftFormula(string formula, int dRow, int dCol) =>
        FormulaPrinter.PrintFormula(Shift(FormulaParser.Parse(formula), dRow, dCol));

    /// <summary>
    /// Canonical R1C1 text of a formula placed at <paramref name="hostAddress"/>, e.g. "=D2/E2" at F2 -> "=RC[-2]/RC[-1]".
    /// Identical for formulas that differ only in position, whitespace or case. Throws <see cref="FormulaParseException"/>.
    /// </summary>
    public static string ToR1C1Pattern(string formula, string hostAddress)
    {
        var host = CellAddress.Parse(hostAddress);
        return FormulaPrinter.PrintFormula(
            FormulaParser.Parse(formula),
            a => R1C1Part('R', a.Row, a.RowAbs, host.Row) + R1C1Part('C', a.Col, a.ColAbs, host.Col));
    }

    private static string R1C1Part(char prefix, int value, bool abs, int host)
    {
        if (abs)
        {
            return prefix + (value + 1).ToString(CultureInfo.InvariantCulture);
        }

        var offset = value - host;
        return offset == 0 ? prefix.ToString() : $"{prefix}[{offset.ToString(CultureInfo.InvariantCulture)}]";
    }
}
