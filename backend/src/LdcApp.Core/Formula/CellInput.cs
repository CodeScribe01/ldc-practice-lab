using System.Text.Json.Serialization;

namespace LdcApp.Core.Formula;

/// <summary>Cell input as stored by the sheet: a constant <see cref="V"/> or a formula <see cref="F"/> (with leading "=").</summary>
public sealed record CellInput
{
    [JsonPropertyName("v")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public CellValue V { get; init; }

    [JsonPropertyName("f")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? F { get; init; }

    public static CellInput Value(CellValue value) => new() { V = value };

    public static CellInput Formula(string formula) => new() { F = formula };
}
