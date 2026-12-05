using System.Text.RegularExpressions;

namespace LdcApp.Core.Formula;

/// <summary>A cell address with 0-based column/row and absolute ($) markers.</summary>
public readonly record struct CellAddress(int Col, int Row, bool ColAbs = false, bool RowAbs = false)
{
    private static readonly Regex CellPattern = new(@"^(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,7})\z", RegexOptions.CultureInvariant);

    /// <summary>Parses "B3", "$B$3", "b$3"... Returns false when invalid or out of bounds.</summary>
    public static bool TryParse(string? text, out CellAddress address)
    {
        address = default;
        if (text is null)
        {
            return false;
        }

        var m = CellPattern.Match(text.Trim());
        if (!m.Success)
        {
            return false;
        }

        var n = 0;
        foreach (var ch in m.Groups[2].Value.ToUpperInvariant())
        {
            n = (n * 26) + (ch - 'A' + 1);
        }

        var col = n - 1;
        var row = int.Parse(m.Groups[4].Value, System.Globalization.CultureInfo.InvariantCulture) - 1;
        if (!Address.IsValidCol(col) || !Address.IsValidRow(row))
        {
            return false;
        }

        address = new CellAddress(col, row, m.Groups[1].Value == "$", m.Groups[3].Value == "$");
        return true;
    }

    /// <summary>Parses an A1 address; throws <see cref="FormatException"/> when invalid.</summary>
    public static CellAddress Parse(string text) =>
        TryParse(text, out var a) ? a : throw new FormatException($"Invalid cell address: {text}");

    /// <summary>A1 text including absolute markers, e.g. "$B3".</summary>
    public override string ToString() => Address.ToAddress(Col, Row, ColAbs, RowAbs);

    /// <summary>A1 text without $ markers, e.g. "B3".</summary>
    public string ToRelativeString() => Address.ToAddress(Col, Row);
}

/// <summary>A rectangular range whose corners are normalised to top-left / bottom-right.</summary>
public readonly record struct RangeAddress(CellAddress Start, CellAddress End)
{
    /// <summary>Orders the corners; each coordinate keeps its own absolute marker (as Excel does).</summary>
    public static RangeAddress Normalize(CellAddress a, CellAddress b)
    {
        var (c1, c1Abs, c2, c2Abs) = a.Col <= b.Col ? (a.Col, a.ColAbs, b.Col, b.ColAbs) : (b.Col, b.ColAbs, a.Col, a.ColAbs);
        var (r1, r1Abs, r2, r2Abs) = a.Row <= b.Row ? (a.Row, a.RowAbs, b.Row, b.RowAbs) : (b.Row, b.RowAbs, a.Row, a.RowAbs);
        return new RangeAddress(new CellAddress(c1, r1, c1Abs, r1Abs), new CellAddress(c2, r2, c2Abs, r2Abs));
    }

    /// <summary>Parses "A1:B3" (any corner order) or a single cell "A1"; throws <see cref="FormatException"/>.</summary>
    public static RangeAddress Parse(string text)
    {
        if (!TryParse(text, out var range))
        {
            throw new FormatException($"Invalid range: {text}");
        }

        return range;
    }

    public static bool TryParse(string? text, out RangeAddress range)
    {
        range = default;
        if (text is null)
        {
            return false;
        }

        var parts = text.Split(':');
        if (parts.Length > 2 || !CellAddress.TryParse(parts[0], out var start))
        {
            return false;
        }

        var end = start;
        if (parts.Length == 2 && !CellAddress.TryParse(parts[1], out end))
        {
            return false;
        }

        range = Normalize(start, end);
        return true;
    }

    public long CellCount => (long)(End.Col - Start.Col + 1) * (End.Row - Start.Row + 1);

    public bool Contains(int col, int row) => col >= Start.Col && col <= End.Col && row >= Start.Row && row <= End.Row;

    public override string ToString() => $"{Start}:{End}";
}
