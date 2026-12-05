using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using LdcApp.Core.Typing;

namespace LdcApp.Core.Tests.Typing;

/// <summary>
/// Runs every case of shared/test-vectors/typing-cases.json (the TypeScript port in frontend/src/engines/typing runs
/// the same file). The expected values are this engine's output: with REGENERATE_TYPING_VECTORS=1 the file is
/// rewritten from its inputs before the cases run; otherwise every case must match exactly, operations included.
/// </summary>
public class TypingVectorTests
{
    public static TheoryData<int, string> Cases => TypingVectors.Rows();

    [Fact]
    public void HasRequiredCases()
    {
        var names = TypingVectors.Cases.EnumerateArray().Select(c => c.GetProperty("name").GetString()).ToList();
        Assert.True(names.Count >= 40, $"only {names.Count} cases");
        Assert.Equal(names.Count, names.Distinct().Count());
    }

    [Theory]
    [MemberData(nameof(Cases))]
    public void MatchesStoredExpectation(int index, string name)
    {
        var c = TypingVectors.Cases[index];
        var actual = TypingVectors.ToJson(TypingEvaluator.Evaluate(TypingVectors.ToInput(c.GetProperty("input"))));
        var expected = JsonNode.Parse(c.GetProperty("expected").GetRawText());
        TypingVectors.AssertJsonEqual(expected, JsonNode.Parse(actual.ToJsonString()), name);
    }
}

/// <summary>Loads (and on request regenerates) shared/test-vectors/typing-cases.json.</summary>
internal static class TypingVectors
{
    public const string RegenerateVariable = "REGENERATE_TYPING_VECTORS";

    private static readonly JsonSerializerOptions Compact = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    private static readonly Lazy<JsonElement> RootLazy = new(Load);

    public static JsonElement Cases => RootLazy.Value.GetProperty("cases");

    public static TheoryData<int, string> Rows()
    {
        var data = new TheoryData<int, string>();
        var i = 0;
        foreach (var c in Cases.EnumerateArray())
        {
            data.Add(i++, c.GetProperty("name").GetString()!);
        }

        return data;
    }

    /// <summary>
    /// The source file in shared/test-vectors (regeneration has to write the source, not a copy), found by walking up
    /// from this source file's directory, then from the test assembly (which may be built outside the repository with
    /// --artifacts-path). Falls back to a TestVectors copy next to the assembly if one is linked in later.
    /// </summary>
    public static string LocateFile([System.Runtime.CompilerServices.CallerFilePath] string sourceFile = "")
    {
        foreach (var start in new[] { Path.GetDirectoryName(sourceFile), AppContext.BaseDirectory })
        {
            for (var dir = string.IsNullOrEmpty(start) ? null : new DirectoryInfo(start); dir is not null; dir = dir.Parent)
            {
                var candidate = Path.Combine(dir.FullName, "shared", "test-vectors", "typing-cases.json");
                if (File.Exists(candidate))
                {
                    return candidate;
                }
            }
        }

        var copy = Path.Combine(AppContext.BaseDirectory, "TestVectors", "typing-cases.json");
        return File.Exists(copy) ? copy : throw new FileNotFoundException($"shared/test-vectors/typing-cases.json not found above {AppContext.BaseDirectory}");
    }

    private static JsonElement Load()
    {
        var path = LocateFile();
        var text = File.ReadAllText(path);
        if (Environment.GetEnvironmentVariable(RegenerateVariable) == "1")
        {
            text = Regenerate(text);
            File.WriteAllText(path, text, new UTF8Encoding(false));
        }

        using var doc = JsonDocument.Parse(text);
        return doc.RootElement.Clone();
    }

    public static TypingEvaluationInput ToInput(JsonElement input) => new(
        input.GetProperty("passage").GetString()!,
        input.GetProperty("typed").GetString()!,
        input.GetProperty("language").GetString() switch
        {
            "en" => TypingLanguage.English,
            "hi" => TypingLanguage.Hindi,
            var other => throw new InvalidDataException($"unknown language '{other}'"),
        },
        new TypingScoringRules(
            input.GetProperty("marksPerWord").GetDouble(),
            input.GetProperty("maxMarks").GetDouble(),
            input.GetProperty("qualifyingMarks").GetDouble()),
        input.GetProperty("elapsedSeconds").GetDouble());

    private static string Camel(Enum value) => JsonNamingPolicy.CamelCase.ConvertName(value.ToString());

    /// <summary>The evaluation as the camelCase JSON both engines agree on (enum members as camelCase names).</summary>
    public static JsonObject ToJson(TypingEvaluation e) => new()
    {
        ["passageWords"] = e.PassageWords,
        ["typedWords"] = e.TypedWords,
        ["correctWords"] = e.CorrectWords,
        ["incorrectWords"] = e.IncorrectWords,
        ["missedWords"] = e.MissedWords,
        ["extraWords"] = e.ExtraWords,
        ["repeatedWords"] = e.RepeatedWords,
        ["spacingErrors"] = e.SpacingErrors,
        ["notAttemptedWords"] = e.NotAttemptedWords,
        ["extraSpaces"] = e.ExtraSpaces,
        ["marks"] = e.Marks,
        ["maxMarks"] = e.MaxMarks,
        ["qualifyingMarks"] = e.QualifyingMarks,
        ["qualified"] = e.Qualified,
        ["accuracyPercent"] = e.AccuracyPercent,
        ["grossWpm"] = e.GrossWpm,
        ["netWpm"] = e.NetWpm,
        ["elapsedSeconds"] = e.ElapsedSeconds,
        ["errorCounts"] = new JsonObject(e.ErrorCounts.Select(kv => KeyValuePair.Create(Camel(kv.Key), (JsonNode?)kv.Value))),
        ["operations"] = new JsonArray(e.Operations.Select(o => (JsonNode?)new JsonObject
        {
            ["kind"] = Camel(o.Kind),
            ["error"] = Camel(o.Error),
            ["refIndex"] = o.RefIndex,
            ["refCount"] = o.RefCount,
            ["typedIndex"] = o.TypedIndex,
            ["typedCount"] = o.TypedCount,
            ["expected"] = o.Expected,
            ["typed"] = o.Typed,
        }).ToArray()),
        ["engineVersion"] = e.EngineVersion,
    };

    /// <summary>Rewrites the vector file: description, names and inputs verbatim; expected values from TypingEvaluator.</summary>
    public static string Regenerate(string text)
    {
        using var doc = JsonDocument.Parse(text);
        var root = doc.RootElement;
        var sb = new StringBuilder();
        sb.Append("{\n  \"description\": ").Append(root.GetProperty("description").GetRawText()).Append(",\n  \"cases\": [\n");
        var firstCase = true;
        foreach (var c in root.GetProperty("cases").EnumerateArray())
        {
            sb.Append(firstCase ? "" : ",\n");
            firstCase = false;
            sb.Append("    {\n      \"name\": ").Append(c.GetProperty("name").GetRawText());
            sb.Append(",\n      \"input\": ").Append(c.GetProperty("input").GetRawText());
            sb.Append(",\n      \"expected\": {\n");
            var props = ToJson(TypingEvaluator.Evaluate(ToInput(c.GetProperty("input")))).ToList();
            for (var p = 0; p < props.Count; p++)
            {
                var (key, value) = props[p];
                sb.Append("        \"").Append(key).Append("\": ");
                if (value is JsonArray items && items.Count > 0)
                {
                    sb.Append("[\n");
                    for (var i = 0; i < items.Count; i++)
                    {
                        sb.Append("          ").Append(items[i]!.ToJsonString(Compact)).Append(i < items.Count - 1 ? ",\n" : "\n");
                    }

                    sb.Append("        ]");
                }
                else
                {
                    sb.Append(value!.ToJsonString(Compact));
                }

                sb.Append(p < props.Count - 1 ? ",\n" : "\n");
            }

            sb.Append("      }\n    }");
        }

        sb.Append("\n  ]\n}\n");
        return sb.ToString();
    }

    /// <summary>Structural equality (object key order ignored, numbers compared as doubles) with a path to the first difference.</summary>
    public static void AssertJsonEqual(JsonNode? expected, JsonNode? actual, string path)
    {
        if (expected is null || actual is null)
        {
            Assert.True(expected is null && actual is null, $"{path}: expected {expected?.ToJsonString() ?? "null"}, got {actual?.ToJsonString() ?? "null"}");
            return;
        }

        Assert.True(expected.GetValueKind() == actual.GetValueKind(), $"{path}: expected {expected.ToJsonString()}, got {actual.ToJsonString()}");
        switch (expected)
        {
            case JsonObject eo:
                var ao = actual.AsObject();
                foreach (var (key, value) in eo)
                {
                    Assert.True(ao.ContainsKey(key), $"{path}.{key}: missing (expected {value?.ToJsonString()})");
                    AssertJsonEqual(value, ao[key], $"{path}.{key}");
                }

                foreach (var (key, value) in ao)
                {
                    Assert.True(eo.ContainsKey(key), $"{path}.{key}: unexpected {value?.ToJsonString()}");
                }

                break;
            case JsonArray ea:
                var aa = actual.AsArray();
                for (var i = 0; i < Math.Min(ea.Count, aa.Count); i++)
                {
                    AssertJsonEqual(ea[i], aa[i], $"{path}[{i}]");
                }

                Assert.True(ea.Count == aa.Count, $"{path}: expected {ea.Count} items, got {aa.Count}");
                break;
            default:
                var same = expected.GetValueKind() switch
                {
                    JsonValueKind.Number => expected.GetValue<double>() == actual.GetValue<double>(),
                    JsonValueKind.String => string.Equals(expected.GetValue<string>(), actual.GetValue<string>(), StringComparison.Ordinal),
                    _ => true, // true/false/null: the kinds already matched
                };
                Assert.True(same, $"{path}: expected {expected.ToJsonString()}, got {actual.ToJsonString()}");
                break;
        }
    }
}
