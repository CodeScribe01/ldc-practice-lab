using System.Text.Json;
using System.Text.Json.Serialization;

namespace LdcApp.Core.Formula;

/// <summary>JSON form of <see cref="CellValue"/>: null, number, string, boolean or { "error": "#CODE" }.</summary>
public sealed class CellValueJsonConverter : JsonConverter<CellValue>
{
    public override bool HandleNull => true;

    public override CellValue Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        switch (reader.TokenType)
        {
            case JsonTokenType.Null:
                return CellValue.Empty;
            case JsonTokenType.Number:
                return CellValue.FromNumber(reader.GetDouble());
            case JsonTokenType.String:
                return CellValue.FromText(reader.GetString()!);
            case JsonTokenType.True:
                return CellValue.FromBoolean(true);
            case JsonTokenType.False:
                return CellValue.FromBoolean(false);
            case JsonTokenType.StartObject:
                string? code = null;
                while (reader.Read() && reader.TokenType != JsonTokenType.EndObject)
                {
                    if (reader.TokenType != JsonTokenType.PropertyName)
                    {
                        throw new JsonException("Invalid cell value object.");
                    }

                    var property = reader.GetString();
                    reader.Read();
                    if (property == "error" && reader.TokenType == JsonTokenType.String)
                    {
                        code = reader.GetString();
                    }
                    else
                    {
                        reader.Skip();
                    }
                }

                return code is null ? throw new JsonException("Cell value object must have an \"error\" string.") : CellValue.FromError(code);
            default:
                throw new JsonException($"Unexpected token {reader.TokenType} for a cell value.");
        }
    }

    public override void Write(Utf8JsonWriter writer, CellValue value, JsonSerializerOptions options)
    {
        switch (value.Kind)
        {
            case CellValueKind.Number:
                writer.WriteNumberValue(value.Number);
                break;
            case CellValueKind.Text:
                writer.WriteStringValue(value.Text);
                break;
            case CellValueKind.Boolean:
                writer.WriteBooleanValue(value.Boolean);
                break;
            case CellValueKind.Error:
                writer.WriteStartObject();
                writer.WriteString("error", value.ErrorCode);
                writer.WriteEndObject();
                break;
            default:
                writer.WriteNullValue();
                break;
        }
    }
}
