using System.Globalization;
using System.Text;

namespace LdcApp.Core.Formula;

/// <summary>A1-style address helpers. Columns and rows are 0-based.</summary>
public static class Address
{
    public const int MaxCols = 16384; // A..XFD
    public const int MaxRows = 1048576;

    /// <summary>Largest range <see cref="ExpandRange"/> will materialise.</summary>
    public const int MaxExpandCells = 1_000_000;

    public static bool IsValidCol(int col) => col >= 0 && col < MaxCols;

    public static bool IsValidRow(int row) => row >= 0 && row < MaxRows;

    /// <summary>"A" -> 0, "xfd" -> 16383. Throws <see cref="ArgumentException"/> for invalid names.</summary>
    public static int ColumnIndex(string name)
    {
        if (string.IsNullOrEmpty(name) || name.Length > 3 || !name.All(char.IsAsciiLetter))
        {
            throw new ArgumentException($"Invalid column name: {name}", nameof(name));
        }

        var n = 0;
        foreach (var ch in name.ToUpperInvariant())
        {
            n = (n * 26) + (ch - 'A' + 1);
        }

        return n <= MaxCols ? n - 1 : throw new ArgumentException($"Column out of range: {name}", nameof(name));
    }

    /// <summary>0 -> "A", 16383 -> "XFD". Throws <see cref="ArgumentOutOfRangeException"/>.</summary>
    public static string ColumnName(int index)
    {
        if (!IsValidCol(index))
        {
            throw new ArgumentOutOfRangeException(nameof(index), index, "Invalid column index.");
        }

        var sb = new StringBuilder(3);
        var n = index + 1;
        while (n > 0)
        {
            var rem = (n - 1) % 26;
            sb.Insert(0, (char)('A' + rem));
            n = (n - 1) / 26;
        }

        return sb.ToString();
    }

    /// <summary>(1, 2) -> "B3"; optional absolute markers -> "$B$3".</summary>
    public static string ToAddress(int col, int row, bool colAbs = false, bool rowAbs = false)
    {
        if (!IsValidRow(row))
        {
            throw new ArgumentOutOfRangeException(nameof(row), row, "Invalid row index.");
        }

        return $"{(colAbs ? "$" : "")}{ColumnName(col)}{(rowAbs ? "$" : "")}{(row + 1).ToString(CultureInfo.InvariantCulture)}";
    }

    /// <summary>Parses an A1 address ("$B$3" -> col 1, row 2, both absolute). Throws <see cref="FormatException"/>.</summary>
    public static CellAddress ParseAddress(string text) => CellAddress.Parse(text);

    /// <summary>"A1:B2" -> ["A1","B1","A2","B2"] (row-major, no $ markers).</summary>
    public static IReadOnlyList<string> ExpandRange(string range)
    {
        var r = RangeAddress.Parse(range);
        if (r.CellCount > MaxExpandCells)
        {
            throw new ArgumentException($"Range too large to expand: {range}", nameof(range));
        }

        var list = new List<string>((int)r.CellCount);
        for (var row = r.Start.Row; row <= r.End.Row; row++)
        {
            for (var col = r.Start.Col; col <= r.End.Col; col++)
            {
                list.Add(ToAddress(col, row));
            }
        }

        return list;
    }

    /// <summary>Normalises an address to uppercase without $ markers ("$b$3" -> "B3").</summary>
    public static string NormalizeAddress(string text) => CellAddress.Parse(text).ToRelativeString();

    /// <summary>Numeric key that sorts in row-major order.</summary>
    internal static long CellKey(int col, int row) => ((long)row * MaxCols) + col;

    internal static (int Col, int Row) FromKey(long key) => ((int)(key % MaxCols), (int)(key / MaxCols));
}
