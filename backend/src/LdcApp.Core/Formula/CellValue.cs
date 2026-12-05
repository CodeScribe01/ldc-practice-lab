using System.Globalization;
using System.Text.Json.Serialization;

namespace LdcApp.Core.Formula;

public enum CellValueKind
{
    Empty,
    Number,
    Text,
    Boolean,
    Error,
}

/// <summary>Error codes produced by the engine (Excel 2013 codes plus #CIRC! for circular references).</summary>
public static class ErrorCodes
{
    public const string Null = "#NULL!";
    public const string Div0 = "#DIV/0!";
    public const string Value = "#VALUE!";
    public const string Ref = "#REF!";
    public const string Name = "#NAME?";
    public const string Num = "#NUM!";
    public const string NA = "#N/A";
    public const string Circ = "#CIRC!";

    /// <summary>Error codes that may be typed as literals inside a formula (#CIRC! is engine-only).</summary>
    public static readonly IReadOnlyList<string> Literals = [Null, Div0, Value, Ref, Name, Num, NA];
}

/// <summary>
/// A cell value: empty, number, text, boolean or error. <c>default(CellValue)</c> is empty.
/// Serialises to JSON as null / number / string / bool / { "error": "#CODE" }.
/// </summary>
[JsonConverter(typeof(CellValueJsonConverter))]
public readonly struct CellValue : IEquatable<CellValue>
{
    private readonly double _number;
    private readonly string? _text; // text value or error code
    private readonly bool _boolean;

    private CellValue(CellValueKind kind, double number = 0, string? text = null, bool boolean = false)
    {
        Kind = kind;
        _number = number;
        _text = text;
        _boolean = boolean;
    }

    public CellValueKind Kind { get; }

    public static CellValue Empty => default;

    public static CellValue FromNumber(double value) => new(CellValueKind.Number, number: value);

    public static CellValue FromText(string value) => new(CellValueKind.Text, text: value ?? throw new ArgumentNullException(nameof(value)));

    public static CellValue FromBoolean(bool value) => new(CellValueKind.Boolean, boolean: value);

    public static CellValue FromError(string code) => new(CellValueKind.Error, text: code ?? throw new ArgumentNullException(nameof(code)));

    public static implicit operator CellValue(double value) => FromNumber(value);

    public static implicit operator CellValue(bool value) => FromBoolean(value);

    public static implicit operator CellValue(string? value) => value is null ? Empty : FromText(value);

    public bool IsEmpty => Kind == CellValueKind.Empty;
    public bool IsNumber => Kind == CellValueKind.Number;
    public bool IsText => Kind == CellValueKind.Text;
    public bool IsBoolean => Kind == CellValueKind.Boolean;
    public bool IsError => Kind == CellValueKind.Error;

    public double Number => IsNumber ? _number : throw new InvalidOperationException($"Value is {Kind}, not Number.");

    public string Text => IsText ? _text! : throw new InvalidOperationException($"Value is {Kind}, not Text.");

    public bool Boolean => IsBoolean ? _boolean : throw new InvalidOperationException($"Value is {Kind}, not Boolean.");

    public string ErrorCode => IsError ? _text! : throw new InvalidOperationException($"Value is {Kind}, not Error.");

    public bool Equals(CellValue other) =>
        Kind == other.Kind && Kind switch
        {
            CellValueKind.Number => _number.Equals(other._number),
            CellValueKind.Text or CellValueKind.Error => string.Equals(_text, other._text, StringComparison.Ordinal),
            CellValueKind.Boolean => _boolean == other._boolean,
            _ => true,
        };

    public override bool Equals(object? obj) => obj is CellValue other && Equals(other);

    public override int GetHashCode() => Kind switch
    {
        CellValueKind.Number => HashCode.Combine(Kind, _number),
        CellValueKind.Text or CellValueKind.Error => HashCode.Combine(Kind, _text),
        CellValueKind.Boolean => HashCode.Combine(Kind, _boolean),
        _ => 0,
    };

    public static bool operator ==(CellValue left, CellValue right) => left.Equals(right);

    public static bool operator !=(CellValue left, CellValue right) => !left.Equals(right);

    /// <summary>Debug-friendly text; use <see cref="ValueFormatter.Format"/> for display text.</summary>
    public override string ToString() => Kind switch
    {
        CellValueKind.Number => _number.ToString("R", CultureInfo.InvariantCulture),
        CellValueKind.Text => _text!,
        CellValueKind.Boolean => _boolean ? "TRUE" : "FALSE",
        CellValueKind.Error => _text!,
        _ => string.Empty,
    };
}
