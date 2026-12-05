namespace LdcApp.Core.Formula;

/// <summary>Result of evaluating a reference or range: the referenced block of cells.</summary>
public sealed class RangeValue
{
    public RangeValue(int rows, int cols, IReadOnlyList<CellValue> values, CellValue topLeft)
    {
        Rows = rows;
        Cols = cols;
        Values = values;
        TopLeft = topLeft;
    }

    public int Rows { get; }

    public int Cols { get; }

    /// <summary>Non-empty cell values in row-major order.</summary>
    public IReadOnlyList<CellValue> Values { get; }

    /// <summary>Value of the top-left cell (empty when blank).</summary>
    public CellValue TopLeft { get; }

    public bool IsSingleCell => Rows == 1 && Cols == 1;
}

/// <summary>Anything an expression can evaluate to: a scalar, or a reference/range that stays a reference until a scalar is needed.</summary>
public readonly struct EvalResult
{
    private EvalResult(CellValue scalar, RangeValue? range)
    {
        Scalar = scalar;
        Range = range;
    }

    public CellValue Scalar { get; }

    public RangeValue? Range { get; }

    public bool IsRange => Range is not null;

    public static implicit operator EvalResult(CellValue value) => new(value, null);

    public static implicit operator EvalResult(RangeValue range) => new(default, range);

    /// <summary>Dereferences a range in a scalar context: a single cell yields its value, larger ranges #VALUE!.</summary>
    public CellValue ToScalar() => Range is null ? Scalar : Range.IsSingleCell ? Range.TopLeft : ValueOps.ValueError;
}

/// <summary>Excel coercion and comparison rules. Coercions return either the converted value or an error value.</summary>
public static class ValueOps
{
    public static readonly CellValue ValueError = CellValue.FromError(ErrorCodes.Value);

    /// <summary>Normalises arithmetic results: -0 -> 0, NaN/Infinity -> #NUM!.</summary>
    public static CellValue NumberResult(double n) =>
        !double.IsFinite(n) ? CellValue.FromError(ErrorCodes.Num) : CellValue.FromNumber(n == 0 ? 0 : n);

    /// <summary>Arithmetic coercion: empty -> 0, booleans -> 1/0, numeric text -> number, other text -> #VALUE!.</summary>
    public static CellValue ToNumber(CellValue v) => v.Kind switch
    {
        CellValueKind.Empty => CellValue.FromNumber(0),
        CellValueKind.Number => v,
        CellValueKind.Boolean => CellValue.FromNumber(v.Boolean ? 1 : 0),
        CellValueKind.Text => NumericText.Parse(v.Text) is { } n ? CellValue.FromNumber(n) : ValueError,
        _ => v,
    };

    /// <summary>Text coercion: empty -> "", numbers in Excel's 15-digit form, booleans -> TRUE/FALSE.</summary>
    public static CellValue ToText(CellValue v) => v.Kind switch
    {
        CellValueKind.Empty => CellValue.FromText(string.Empty),
        CellValueKind.Number => CellValue.FromText(DecimalText.NumberToText(v.Number)),
        CellValueKind.Boolean => CellValue.FromText(v.Boolean ? "TRUE" : "FALSE"),
        _ => v,
    };

    /// <summary>Logical coercion: numbers (non-zero), booleans, "TRUE"/"FALSE" text, empty -> FALSE; other text -> #VALUE!.</summary>
    public static CellValue ToBoolean(CellValue v) => v.Kind switch
    {
        CellValueKind.Empty => CellValue.FromBoolean(false),
        CellValueKind.Number => CellValue.FromBoolean(v.Number != 0),
        CellValueKind.Text => NumericText.TrimWhitespace(v.Text).ToUpperInvariant() switch
        {
            "TRUE" => CellValue.FromBoolean(true),
            "FALSE" => CellValue.FromBoolean(false),
            _ => ValueError,
        },
        _ => v,
    };

    /// <summary>
    /// Excel comparison of two non-error scalars: numbers &lt; text &lt; booleans, text is
    /// case-insensitive, an empty cell acts as 0 / "" / FALSE depending on the other side.
    /// Returns -1, 0 or 1.
    /// </summary>
    public static int Compare(CellValue a, CellValue b)
    {
        if (a.IsError || b.IsError)
        {
            throw new ArgumentException("Compare called with an error value.");
        }

        if (a.IsEmpty && b.IsEmpty)
        {
            return 0;
        }

        var x = a.IsEmpty ? EmptyLike(b) : a;
        var y = b.IsEmpty ? EmptyLike(a) : b;
        var rankDiff = TypeRank(x) - TypeRank(y);
        if (rankDiff != 0)
        {
            return Math.Sign(rankDiff);
        }

        switch (x.Kind)
        {
            case CellValueKind.Number:
                return DecimalText.EqualAt15Digits(x.Number, y.Number) ? 0 : x.Number < y.Number ? -1 : 1;
            case CellValueKind.Text:
                return Math.Sign(string.CompareOrdinal(x.Text.ToLowerInvariant(), y.Text.ToLowerInvariant()));
            default:
                return x.Boolean == y.Boolean ? 0 : x.Boolean ? 1 : -1;
        }
    }

    private static int TypeRank(CellValue v) => v.Kind switch
    {
        CellValueKind.Number => 0,
        CellValueKind.Text => 1,
        _ => 2,
    };

    private static CellValue EmptyLike(CellValue other) => other.Kind switch
    {
        CellValueKind.Text => CellValue.FromText(string.Empty),
        CellValueKind.Boolean => CellValue.FromBoolean(false),
        _ => CellValue.FromNumber(0),
    };
}
