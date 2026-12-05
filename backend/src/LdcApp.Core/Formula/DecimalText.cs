using System.Globalization;
using System.Numerics;
using System.Text;

namespace LdcApp.Core.Formula;

/// <summary>
/// |x| = 0.D x 10^PointPos: <see cref="PointPos"/> digits of <see cref="Value"/> come before the
/// decimal point. An empty digit string means zero.
/// </summary>
internal readonly record struct Digits(string Value, int PointPos)
{
    public static readonly Digits Zero = new(string.Empty, 0);

    public bool IsZero => Value.Length == 0;
}

/// <summary>
/// Decimal-digit helpers shared by ROUND, number formatting and number -> text conversion.
/// Like Excel, numbers are first reduced to 15 significant digits; further rounding is done on
/// that digit string (half away from zero), so ROUND(2.675, 2) = 2.68.
/// </summary>
internal static class DecimalText
{
    /// <summary>
    /// Decomposes |x| into <paramref name="sig"/> significant decimal digits (x must be finite),
    /// correctly rounded from the exact binary value with exact ties rounded up. This matches
    /// JavaScript's Number.prototype.toExponential used by the TypeScript engine; .NET's "E" format
    /// is not used because it rounds exact ties to even.
    /// </summary>
    public static Digits Decompose(double x, int sig = 15)
    {
        var a = Math.Abs(x);
        if (a == 0)
        {
            return Digits.Zero;
        }

        // a = mantissa * 2^exp2 exactly.
        var bits = BitConverter.DoubleToInt64Bits(a);
        var biased = (int)((bits >> 52) & 0x7FF);
        var mantissa = bits & 0xFFFFFFFFFFFFFL;
        if (biased == 0)
        {
            biased = 1; // subnormal
        }
        else
        {
            mantissa |= 1L << 52;
        }

        var exp2 = biased - 1075;
        var num = exp2 >= 0 ? new BigInteger(mantissa) << exp2 : new BigInteger(mantissa);
        var den = exp2 >= 0 ? BigInteger.One : BigInteger.One << -exp2;

        // Find exp10 so that a / 10^(exp10 - sig + 1) lies in [10^(sig-1), 10^sig).
        var exp10 = (int)Math.Floor(Math.Log10(a));
        var lower = BigInteger.Pow(10, sig - 1);
        var upper = lower * 10;
        while (true)
        {
            var shift = exp10 - sig + 1;
            var (n, d) = shift >= 0 ? (num, den * BigInteger.Pow(10, shift)) : (num * BigInteger.Pow(10, -shift), den);
            var q = BigInteger.DivRem(n, d, out var rem);
            if (q >= upper)
            {
                exp10++;
                continue;
            }

            if (q < lower)
            {
                exp10--;
                continue;
            }

            if (rem * 2 >= d)
            {
                q += 1;
                if (q == upper)
                {
                    q = lower;
                    exp10++;
                }
            }

            return StripTrailingZeros(new Digits(q.ToString(CultureInfo.InvariantCulture), exp10 + 1));
        }
    }

    public static Digits StripTrailingZeros(Digits d)
    {
        var value = d.Value.TrimEnd('0');
        return value.Length == 0 ? Digits.Zero : new Digits(value, d.PointPos);
    }

    /// <summary>Keeps the first <paramref name="keep"/> digits, rounding half away from zero.</summary>
    public static Digits RoundAt(Digits d, int keep)
    {
        var (digits, pointPos) = (d.Value, d.PointPos);
        if (keep >= digits.Length)
        {
            return d;
        }

        if (keep < 0)
        {
            return Digits.Zero;
        }

        var roundUp = digits[keep] >= '5';
        if (keep == 0)
        {
            return roundUp ? new Digits("1", pointPos + 1) : Digits.Zero;
        }

        var head = digits[..keep].ToCharArray();
        if (roundUp)
        {
            var i = head.Length - 1;
            while (i >= 0 && head[i] == '9')
            {
                head[i] = '0';
                i--;
            }

            if (i < 0)
            {
                return StripTrailingZeros(new Digits("1" + new string(head), pointPos + 1));
            }

            head[i]++;
        }

        return StripTrailingZeros(new Digits(new string(head), pointPos));
    }

    /// <summary>Rounds to <paramref name="places"/> decimal places (negative = tens, hundreds, ...).</summary>
    public static Digits RoundToPlaces(Digits d, int places) => RoundAt(d, (int)Math.Clamp((long)d.PointPos + places, int.MinValue, int.MaxValue));

    /// <summary>Plain decimal rendering ("0.00123", "1500").</summary>
    public static string RenderPlain(Digits d)
    {
        var (digits, pointPos) = (d.Value, d.PointPos);
        if (digits.Length == 0)
        {
            return "0";
        }

        if (pointPos <= 0)
        {
            return "0." + new string('0', -pointPos) + digits;
        }

        if (pointPos >= digits.Length)
        {
            return digits + new string('0', pointPos - digits.Length);
        }

        return digits[..pointPos] + "." + digits[pointPos..];
    }

    /// <summary>Scientific rendering in Excel style ("1.23457E+11", "1E-10").</summary>
    public static string RenderScientific(Digits d)
    {
        if (d.IsZero)
        {
            return "0";
        }

        var exp = d.PointPos - 1;
        var mantissa = d.Value.Length > 1 ? $"{d.Value[0]}.{d.Value[1..]}" : d.Value;
        var absExp = Math.Abs(exp).ToString("00", CultureInfo.InvariantCulture);
        return $"{mantissa}E{(exp < 0 ? '-' : '+')}{absExp}";
    }

    /// <summary>Renders with exactly <paramref name="places"/> decimals; the integer part may be grouped with commas.</summary>
    public static string RenderFixed(Digits d, int places, bool group)
    {
        var (digits, pointPos) = (d.Value, d.PointPos);
        var intPart = new StringBuilder();
        for (var i = 0; i < pointPos; i++)
        {
            intPart.Append(i < digits.Length ? digits[i] : '0');
        }

        if (intPart.Length == 0)
        {
            intPart.Append('0');
        }

        if (group)
        {
            for (var i = intPart.Length - 3; i > 0; i -= 3)
            {
                intPart.Insert(i, ',');
            }
        }

        if (places <= 0)
        {
            return intPart.ToString();
        }

        intPart.Append('.');
        for (var i = 0; i < places; i++)
        {
            var idx = pointPos + i;
            intPart.Append(idx >= 0 && idx < digits.Length ? digits[idx] : '0');
        }

        return intPart.ToString();
    }

    /// <summary>Converts a digit string back to a double (exact decimal parse).</summary>
    public static double ToDouble(Digits d) =>
        d.IsZero
            ? 0
            : double.Parse($"{d.Value}e{(d.PointPos - d.Value.Length).ToString(CultureInfo.InvariantCulture)}", NumberStyles.Float, CultureInfo.InvariantCulture);

    /// <summary>
    /// Excel-style number -> text (used by &amp;, text functions and formula printing): up to 15
    /// significant digits, trailing zeros removed, scientific outside 1e-9 &lt;= |x| &lt; 1e15.
    /// </summary>
    public static string NumberToText(double x)
    {
        if (x == 0)
        {
            return "0";
        }

        if (!double.IsFinite(x))
        {
            return x.ToString(CultureInfo.InvariantCulture);
        }

        var d = Decompose(x, 15);
        var exp = d.PointPos - 1;
        var body = exp >= 15 || exp < -9 ? RenderScientific(d) : RenderPlain(d);
        return x < 0 ? "-" + body : body;
    }

    /// <summary>True when two numbers are equal at 15 significant digits (Excel comparison semantics).</summary>
    public static bool EqualAt15Digits(double a, double b)
    {
        if (a == b)
        {
            return true;
        }

        if ((a < 0) != (b < 0))
        {
            return false;
        }

        return Decompose(a, 15) == Decompose(b, 15);
    }
}
