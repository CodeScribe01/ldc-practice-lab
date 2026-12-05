using System.Globalization;
using System.Text.RegularExpressions;

namespace LdcApp.Core.Formula;

/// <summary>
/// Numeric text recognition shared by cell-input coercion and formula arithmetic ("12"+1).
/// Accepts optional surrounding whitespace, a leading sign, thousands separators (western
/// "1,234,567" or Indian "12,34,567"), decimals, an exponent and a trailing "%".
/// </summary>
public static class NumericText
{
    private static readonly Regex NumericPattern = new(
        @"^([+-])?([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,2}(?:,[0-9]{2})+,[0-9]{3}|[0-9]+)?(?:\.([0-9]*))?(?:[eE]([+-]?[0-9]+))?(%)?\z",
        RegexOptions.CultureInvariant);

    private static readonly char[] Whitespace = [' ', '\t', '\r', '\n'];

    internal static string TrimWhitespace(string s) => s.Trim(Whitespace);

    /// <summary>Returns the number represented by <paramref name="text"/>, or null if it is not numeric.</summary>
    public static double? Parse(string text)
    {
        var m = NumericPattern.Match(TrimWhitespace(text));
        if (!m.Success)
        {
            return null;
        }

        var sign = m.Groups[1].Value;
        var intPart = m.Groups[2].Value.Replace(",", string.Empty, StringComparison.Ordinal);
        var frac = m.Groups[3].Value;
        if (intPart.Length == 0 && frac.Length == 0)
        {
            return null;
        }

        var exp = m.Groups[4].Success ? m.Groups[4].Value : "0";
        var literal = $"{sign}{(intPart.Length == 0 ? "0" : intPart)}.{frac}0e{exp}";
        var value = double.Parse(literal, NumberStyles.Float, CultureInfo.InvariantCulture);
        if (!double.IsFinite(value))
        {
            return null;
        }

        if (m.Groups[5].Success)
        {
            value /= 100;
        }

        return value == 0 ? 0 : value;
    }
}
