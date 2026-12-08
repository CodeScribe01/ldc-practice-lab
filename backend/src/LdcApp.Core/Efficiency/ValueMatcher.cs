using System.Globalization;
using System.Text.Json.Nodes;

namespace LdcApp.Core.Efficiency;

/// <summary>Compares expected rubric values (JSON) with actual property values.</summary>
public static class ValueMatcher
{
    public static bool Matches(JsonNode? expected, object? actual, double? tolerance = null)
    {
        if (expected is null)
        {
            return actual is null || (actual is string s && (s.Length == 0 || s == "none")) || actual is false;
        }

        if (expected is JsonObject obj)
        {
            if (obj.TryGetPropertyValue("family", out var family) && family is not null)
            {
                return actual is string color && ColorFamily.Is(color, family.GetValue<string>());
            }
            if (obj.TryGetPropertyValue("contains", out var contains) && contains is not null)
            {
                return actual is string text && Normalize(text).Contains(Normalize(contains.GetValue<string>()), StringComparison.OrdinalIgnoreCase);
            }
            if (obj.TryGetPropertyValue("min", out var min) && min is not null)
            {
                double? a = ToDouble(actual);
                double max = obj.TryGetPropertyValue("max", out var mx) && mx is not null ? mx.GetValue<double>() : double.MaxValue;
                return a is not null && a >= min.GetValue<double>() - 1e-9 && a <= max + 1e-9;
            }
            if (obj.TryGetPropertyValue("anyOf", out var anyOf) && anyOf is JsonArray arr)
            {
                return arr.Any(option => Matches(option, actual, tolerance));
            }
            return false;
        }

        if (expected is JsonValue v)
        {
            if (v.TryGetValue<bool>(out bool b))
            {
                return actual is bool ab ? ab == b : (!b && actual is null);
            }
            if (v.TryGetValue<double>(out double d))
            {
                double? a = ToDouble(actual);
                return a is not null && Math.Abs(a.Value - d) <= (tolerance ?? 0.01) + 1e-9;
            }
            if (v.TryGetValue<string>(out string? s))
            {
                if (actual is null)
                {
                    return s is "none" or "" or "auto";
                }
                string a = Convert.ToString(actual, CultureInfo.InvariantCulture) ?? "";
                if (s.StartsWith('#') && a.StartsWith('#'))
                {
                    return string.Equals(s, a, StringComparison.OrdinalIgnoreCase);
                }
                return string.Equals(Normalize(s), Normalize(a), StringComparison.OrdinalIgnoreCase);
            }
        }
        return false;
    }

    public static string Describe(JsonNode? expected) => expected switch
    {
        null => "none",
        JsonObject o when o.ContainsKey("family") => $"{o["family"]} colour",
        JsonObject o when o.ContainsKey("contains") => $"contains \"{o["contains"]}\"",
        JsonObject o when o.ContainsKey("anyOf") => "one of " + o["anyOf"]!.ToJsonString(),
        _ => expected.ToJsonString().Trim('"'),
    };

    public static string DescribeActual(object? actual) => actual switch
    {
        null => "none",
        bool b => b ? "yes" : "no",
        double d => d.ToString("0.##", CultureInfo.InvariantCulture),
        _ => Convert.ToString(actual, CultureInfo.InvariantCulture) ?? "",
    };

    public static double? ToDouble(object? value) => value switch
    {
        double d => d,
        int i => i,
        long l => l,
        float f => f,
        decimal m => (double)m,
        string s when double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out double p) => p,
        _ => null,
    };

    private static string Normalize(string s) => string.Join(' ', s.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
}

/// <summary>
/// Colour families so that "make the text red" accepts any of Office's reds (Red #FF0000, Dark Red #C00000, ...).
/// </summary>
public static class ColorFamily
{
    public static bool Is(string hex, string family)
    {
        if (!TryParse(hex, out double r, out double g, out double b))
        {
            return false;
        }
        double max = Math.Max(r, Math.Max(g, b));
        double min = Math.Min(r, Math.Min(g, b));
        double l = (max + min) / 2;
        double delta = max - min;
        double s = delta == 0 ? 0 : delta / (1 - Math.Abs(2 * l - 1));
        double h = 0;
        if (delta > 0)
        {
            if (max == r)
            {
                h = 60 * (((g - b) / delta) % 6);
            }
            else if (max == g)
            {
                h = 60 * (((b - r) / delta) + 2);
            }
            else
            {
                h = 60 * (((r - g) / delta) + 4);
            }
        }
        if (h < 0)
        {
            h += 360;
        }

        bool chromatic = s >= 0.35 && l >= 0.12 && l <= 0.9;
        return family.ToLowerInvariant() switch
        {
            "black" => l < 0.15,
            "white" => l > 0.95,
            "grey" or "gray" => s < 0.15 && l >= 0.15 && l <= 0.95,
            "red" => chromatic && (h >= 340 || h < 12),
            // Office's standard "Orange" is #FFC000 (hue 45.2°), so orange runs to 50°.
            "orange" => chromatic && h >= 12 && h < 50,
            "yellow" => chromatic && h >= 50 && h < 70,
            "green" => chromatic && h >= 70 && h < 170,
            "blue" => chromatic && h >= 170 && h < 260,
            "purple" => chromatic && h >= 260 && h < 320,
            "pink" => chromatic && h >= 320 && h < 340,
            _ => false,
        };
    }

    private static bool TryParse(string hex, out double r, out double g, out double b)
    {
        r = g = b = 0;
        string h = hex.TrimStart('#');
        if (h.Length != 6 || !int.TryParse(h, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int value))
        {
            return false;
        }
        r = ((value >> 16) & 0xFF) / 255.0;
        g = ((value >> 8) & 0xFF) / 255.0;
        b = (value & 0xFF) / 255.0;
        return true;
    }
}
