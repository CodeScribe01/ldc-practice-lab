using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using LdcApp.Core.Formula;

namespace LdcApp.Api.Tests;

/// <summary>The API with the generated model papers seeded (off in the other test classes to keep them fast).</summary>
public sealed class SeededApiFactory : ApiFactory
{
    protected override bool SeedModelPapers => true;
}

/// <summary>
/// The 60 ranked Word and Excel model papers (10 per level per application): how they are seeded, and that every one of
/// them can be done to full marks in the simulator's own document/workbook format.
/// </summary>
public sealed class RankedSetTests(SeededApiFactory api) : IClassFixture<SeededApiFactory>
{
    private static readonly string[] Levels = ["medium", "hard", "extreme"];

    private static string Key() => Guid.NewGuid().ToString("N");

    private static string Str(JsonNode? node, string key) => node?[key] is JsonValue v && v.TryGetValue<string>(out var s) ? s : "";

    private async Task<List<JsonObject>> RankedPapersAsync(TestClient c, string app)
    {
        var list = (await c.GetAsync($"/api/papers?kind=efficiency&application={app}")).Json!.AsArray();
        return list.Select(p => p!.AsObject())
            .Where(p => System.Text.RegularExpressions.Regex.IsMatch(Str(p, "slug"), $"^model-{app}-(medium|hard|extreme)-\\d\\d$"))
            .OrderBy(p => Str(p, "slug"), StringComparer.Ordinal).ToList();
    }

    [Fact]
    public async Task Ranked_word_and_excel_sets_are_seeded_at_each_level()
    {
        var c = await api.NewCandidateAsync();
        var admin = await api.AdminAsync();
        foreach (string app in new[] { "word", "excel" })
        {
            var papers = await RankedPapersAsync(c, app);
            var checksPerTask = new Dictionary<string, double>();
            foreach (string level in Levels)
            {
                var sets = papers.Where(p => Str(p, "slug").StartsWith($"model-{app}-{level}-", StringComparison.Ordinal)).ToList();
                Assert.Equal(10, sets.Count);
                var materials = new HashSet<string>();
                var tasksOfLevel = new List<JsonNode>();
                foreach (var p in sets)
                {
                    Assert.Equal(level, Str(p, "difficulty"));
                    Assert.Equal("Model", Str(p, "paperType"));
                    Assert.Equal("ModelPaper", Str(p, "authenticity"));
                    Assert.False(p["isGenerated"]!.GetValue<bool>());
                    Assert.StartsWith("MODEL PAPER", Str(p, "title"));
                    Assert.Equal(25, p["maxMarks"]!.GetValue<double>(), 6);
                    // Each set of a level is built on a different text/dataset.
                    Assert.True(materials.Add(Str(p, "title").Split(" · ")[^1]), $"{Str(p, "slug")} repeats a material of its level.");

                    var export = await admin.GetAsync($"/api/admin/papers/{Str(p, "slug")}");
                    Assert.Equal(HttpStatusCode.OK, export.Status);
                    var tasks = export["tasks"].AsArray();
                    Assert.Equal(15, tasks.Count);
                    Assert.Equal(25, tasks.Sum(t => t!["marks"]!.GetValue<double>()), 6);
                    tasksOfLevel.AddRange(tasks!);
                }
                checksPerTask[level] = tasksOfLevel.Average(t => t["checks"]!.AsArray().Count);
                var skills = tasksOfLevel.Select(t => Str(t, "skill")).ToList();

                if (app == "word")
                {
                    // Extreme papers are in Hindi only, as the real paper is.
                    Assert.All(tasksOfLevel, t => Assert.Equal(level == "extreme", t["instructionEn"] is null));
                }
                else if (level == "medium")
                {
                    Assert.DoesNotContain("excel.reference.absolute", skills);
                    Assert.DoesNotContain("excel.function.if", skills);
                }
                else
                {
                    // Hard: absolute references and IF; extreme: absolute references, nested IF and IF with AND/OR.
                    Assert.Equal(10, skills.Count(s => s == "excel.reference.absolute"));
                    Assert.Equal(level == "hard" ? 10 : 20, skills.Count(s => s == "excel.function.if"));
                }
            }
            if (app == "word")
            {
                // More steps per question at each level.
                Assert.True(checksPerTask["medium"] < checksPerTask["hard"] && checksPerTask["hard"] < checksPerTask["extreme"],
                    string.Join(", ", checksPerTask.Select(kv => $"{kv.Key} {kv.Value:0.00}")));
            }
        }
    }

    [Fact]
    public async Task Every_ranked_set_can_be_done_to_full_marks()
    {
        var c = await api.NewCandidateAsync();
        var admin = await api.AdminAsync();
        var failures = new StringBuilder();
        int solved = 0;
        foreach (string app in new[] { "word", "excel" })
        {
            foreach (var p in await RankedPapersAsync(c, app))
            {
                string slug = Str(p, "slug");
                var tasks = (await admin.GetAsync($"/api/admin/papers/{slug}"))["tasks"].AsArray();
                var start = await c.PostAsync("/api/efficiency-attempts", new { clientKey = Key(), paperSlug = slug, mode = "guided" });
                Assert.Equal(HttpStatusCode.OK, start.Status);
                var state = app == "word" ? Solver.Word(start["template"], tasks) : Solver.Excel(start["template"], tasks);
                var r = await c.PostAsync($"/api/efficiency-attempts/{start["id"].GetValue<string>()}/submit",
                    new { submissionKey = Key(), state, events = Array.Empty<object>(), activeSeconds = 300 });
                Assert.Equal(HttpStatusCode.OK, r.Status);
                double marks = r["marks"].GetValue<double>();
                if (Math.Abs(marks - 25) > 1e-6)
                {
                    failures.AppendLine($"{slug}: {marks}/25");
                    foreach (var t in r["tasks"].AsArray().Where(t => Str(t, "outcome") != "correct"))
                    {
                        failures.AppendLine("  " + t!.ToJsonString());
                    }
                }
                solved++;
            }
        }
        Assert.Equal(60, solved);
        Assert.True(failures.Length == 0, failures.ToString());
    }
}

/// <summary>
/// Does a generated paper the way a careful candidate would: exactly what each check asks for and nothing else, written
/// in the simulators' state format.
/// </summary>
internal static class Solver
{
    private static readonly Dictionary<string, string> Colours = new()
    {
        ["red"] = "#FF0000", ["blue"] = "#0070C0", ["green"] = "#00B050", ["yellow"] = "#FFFF00", ["orange"] = "#FFC000",
        ["purple"] = "#7030A0", ["black"] = "#000000", ["white"] = "#FFFFFF", ["grey"] = "#808080", ["gray"] = "#808080",
    };

    private static string Str(JsonNode? node, string key) => node?[key] is JsonValue v && v.TryGetValue<string>(out var s) ? s : "";

    /// <summary>A concrete value that satisfies an expected rubric value.</summary>
    private static JsonNode? Satisfy(JsonNode? expected) => expected switch
    {
        null => null,
        JsonObject o when o["family"] is { } f => Colours[f.GetValue<string>()],
        JsonObject o when o["contains"] is { } t => t.GetValue<string>(),
        JsonObject o when o["min"] is { } min => min.DeepClone(),
        JsonObject o when o["anyOf"] is JsonArray options => Satisfy(options[0]),
        _ => expected.DeepClone(),
    };

    private static List<JsonObject> Checks(JsonArray tasks) =>
        tasks.SelectMany(t => t!["checks"]!.AsArray()).Select(c => c!.AsObject()).ToList();

    private static JsonObject Obj(JsonObject parent, string key)
    {
        if (parent[key] is not JsonObject o)
        {
            parent[key] = o = [];
        }
        return o;
    }

    // ------------------------------------------------------------------------------------------------ Word

    private sealed record Ch(char C, JsonArray Marks, bool Break);

    public static JsonNode Word(JsonNode template, JsonArray tasks)
    {
        var state = template.DeepClone();
        var settings = state["settings"]!.AsObject();
        var blocks = state["doc"]!["content"]!.AsArray();
        var checks = Checks(tasks);

        // Formatting first, by the original character positions; then Find & Replace, whose new text keeps the
        // formatting of the text it replaces (as in Word).
        foreach (var check in checks)
        {
            string prop = Str(check, "prop");
            var value = Satisfy(check["value"]);
            var target = check["target"] as JsonObject;
            switch (Str(check, "kind"))
            {
                case "run":
                    foreach (var p in Paragraphs(blocks, target))
                    {
                        var chars = Explode(p);
                        string text = new(chars.Select(x => x.C).ToArray());
                        foreach (int i in TargetChars(text, target))
                        {
                            ApplyMark(chars[i].Marks, prop, value);
                        }
                        Implode(p, chars);
                    }
                    break;
                case "para":
                    foreach (var p in Paragraphs(blocks, target))
                    {
                        Obj(p, "attrs")[prop] = value?.DeepClone();
                    }
                    break;
                case "cell":
                    foreach (var cell in Cells(blocks, target))
                    {
                        Obj(cell, "attrs")[prop] = value?.DeepClone();
                    }
                    break;
                case "table":
                    Obj(Block(blocks, Str(target, "block")), "attrs")[prop] = value?.DeepClone();
                    break;
                case "page":
                {
                    var page = Obj(settings, "page");
                    if (prop.StartsWith("margin", StringComparison.Ordinal))
                    {
                        Obj(page, "margins")[prop["margin".Length..].ToLowerInvariant()] = value?.DeepClone();
                    }
                    else if (prop is "borderStyle" or "borderColor")
                    {
                        var border = page["border"] as JsonObject ?? new JsonObject { ["style"] = "single", ["color"] = "#000000", ["width"] = 0.5 };
                        border[prop == "borderStyle" ? "style" : "color"] = value?.DeepClone();
                        page["border"] = border;
                    }
                    else
                    {
                        page[prop] = value?.DeepClone();
                    }
                    break;
                }
                case "header":
                case "footer":
                {
                    var hf = settings[Str(check, "kind")] as JsonObject ?? new JsonObject { ["text"] = "", ["align"] = "left" };
                    hf[prop] = value?.DeepClone();
                    settings[Str(check, "kind")] = hf;
                    break;
                }
                case "pageNumber":
                {
                    var pn = settings["pageNumber"] as JsonObject ?? new JsonObject { ["position"] = "footer", ["align"] = "center" };
                    pn[prop] = value?.DeepClone();
                    settings["pageNumber"] = pn;
                    break;
                }
            }
        }
        foreach (var check in checks.Where(c => Str(c, "kind") == "replace"))
        {
            string find = Str(check, "find"), replace = Str(check, "replace");
            foreach (var p in Paragraphs(blocks, check["target"] as JsonObject))
            {
                var chars = Explode(p);
                string text = new(chars.Select(x => x.C).ToArray());
                var result = new List<Ch>();
                int i = 0;
                while (i < chars.Count)
                {
                    if (i + find.Length <= text.Length && string.CompareOrdinal(text, i, find, 0, find.Length) == 0)
                    {
                        result.AddRange(replace.Select(ch => new Ch(ch, (JsonArray)chars[i].Marks.DeepClone(), false)));
                        i += find.Length;
                    }
                    else
                    {
                        result.Add(chars[i++]);
                    }
                }
                Implode(p, result);
            }
        }
        return state;
    }

    private static JsonObject Block(JsonArray blocks, string id) =>
        blocks.Select(b => b!.AsObject()).First(b => Str(b["attrs"], "blockId") == id);

    private static List<int>? Ints(JsonObject? target, string key) =>
        target?[key] is JsonArray a ? a.Select(x => x!.GetValue<int>()).ToList() : null;

    /// <summary>The paragraphs a target names: a paragraph block, or the paragraphs of the table cells in its rows/cols.</summary>
    private static IEnumerable<JsonObject> Paragraphs(JsonArray blocks, JsonObject? target)
    {
        string block = Str(target, "block");
        foreach (var b in blocks.Select(x => x!.AsObject()))
        {
            if (block.Length > 0 && Str(b["attrs"], "blockId") != block)
            {
                continue;
            }
            if (Str(b, "type") == "paragraph")
            {
                yield return b;
            }
            else if (Str(b, "type") == "table")
            {
                foreach (var cell in CellsOf(b, target))
                {
                    foreach (var p in cell["content"]!.AsArray().Select(x => x!.AsObject()).Where(x => Str(x, "type") == "paragraph"))
                    {
                        yield return p;
                    }
                }
            }
        }
    }

    private static IEnumerable<JsonObject> Cells(JsonArray blocks, JsonObject? target) =>
        blocks.Select(x => x!.AsObject())
            .Where(b => Str(b, "type") == "table" && (Str(target, "block").Length == 0 || Str(b["attrs"], "blockId") == Str(target, "block")))
            .SelectMany(b => CellsOf(b, target));

    private static IEnumerable<JsonObject> CellsOf(JsonObject table, JsonObject? target)
    {
        var rows = Ints(target, "rows");
        var cols = Ints(target, "cols");
        var tableRows = table["content"]!.AsArray();
        for (int r = 0; r < tableRows.Count; r++)
        {
            if (rows is not null && !rows.Contains(r))
            {
                continue;
            }
            var cells = tableRows[r]!["content"]!.AsArray();
            for (int c = 0; c < cells.Count; c++)
            {
                if (cols is null || cols.Contains(c))
                {
                    yield return cells[c]!.AsObject();
                }
            }
        }
    }

    /// <summary>Same selection rule as the evaluator: every character, or every (or the n-th) occurrence of the target text.</summary>
    private static IEnumerable<int> TargetChars(string text, JsonObject? target)
    {
        string find = Str(target, "text");
        if (find.Length == 0)
        {
            return Enumerable.Range(0, text.Length);
        }
        int wanted = int.TryParse(Str(target, "occurrence"), out int n) ? n : 0;
        var result = new List<int>();
        int occurrence = 0, idx = 0;
        while ((idx = text.IndexOf(find, idx, StringComparison.Ordinal)) >= 0)
        {
            occurrence++;
            if (wanted == 0 || wanted == occurrence)
            {
                result.AddRange(Enumerable.Range(idx, find.Length));
            }
            idx += find.Length;
        }
        return result;
    }

    private static void ApplyMark(JsonArray marks, string prop, JsonNode? value)
    {
        void Set(string type, JsonObject? attrs)
        {
            foreach (var old in marks.Where(m => Str(m, "type") == type).ToList())
            {
                marks.Remove(old);
            }
            var mark = new JsonObject { ["type"] = type };
            if (attrs is not null)
            {
                mark["attrs"] = attrs;
            }
            marks.Add(mark);
        }
        switch (prop)
        {
            case "clear":
                foreach (var m in marks.Where(m => Str(m, "type") != "textStyle").ToList())
                {
                    marks.Remove(m);
                }
                foreach (var m in marks)
                {
                    (m!["attrs"] as JsonObject)?.Remove("color");
                }
                break;
            case "bold" or "italic" or "shadow" or "subscript" or "superscript":
                Set(prop, null);
                break;
            case "underline" or "strike":
                Set(prop, new JsonObject { ["style"] = value?.DeepClone() });
                break;
            case "highlight":
                Set("highlight", new JsonObject { ["color"] = value?.DeepClone() });
                break;
            case "fontSize" or "color" or "fontFamily":
                // Several textStyle marks are merged by the document reader.
                marks.Add(new JsonObject { ["type"] = "textStyle", ["attrs"] = new JsonObject { [prop] = value?.DeepClone() } });
                break;
            default:
                throw new InvalidOperationException($"The solver does not know the run property '{prop}'.");
        }
    }

    private static List<Ch> Explode(JsonObject paragraph)
    {
        var chars = new List<Ch>();
        foreach (var node in paragraph["content"] as JsonArray ?? [])
        {
            if (Str(node, "type") == "hardBreak")
            {
                chars.Add(new Ch('\n', [], true));
                continue;
            }
            var marks = node!["marks"] as JsonArray ?? [];
            chars.AddRange(Str(node, "text").Select(c => new Ch(c, (JsonArray)marks.DeepClone(), false)));
        }
        return chars;
    }

    private static void Implode(JsonObject paragraph, List<Ch> chars)
    {
        var content = new JsonArray();
        int i = 0;
        while (i < chars.Count)
        {
            if (chars[i].Break)
            {
                content.Add(new JsonObject { ["type"] = "hardBreak" });
                i++;
                continue;
            }
            string key = chars[i].Marks.ToJsonString();
            var sb = new StringBuilder();
            int j = i;
            while (j < chars.Count && !chars[j].Break && chars[j].Marks.ToJsonString() == key)
            {
                sb.Append(chars[j++].C);
            }
            var run = new JsonObject { ["type"] = "text", ["text"] = sb.ToString() };
            if (chars[i].Marks.Count > 0)
            {
                run["marks"] = chars[i].Marks.DeepClone();
            }
            content.Add(run);
            i = j;
        }
        paragraph["content"] = content;
    }

    // ------------------------------------------------------------------------------------------------ Excel

    public static JsonNode Excel(JsonNode template, JsonArray tasks)
    {
        var state = template.DeepClone();
        var sheet = state["sheets"]![0]!.AsObject();
        var cells = Obj(sheet, "cells");
        var page = Obj(sheet, "page");
        JsonObject Cell(string a) => Obj(cells, a);
        JsonObject Style(string a) => Obj(Cell(a), "s");
        static List<string> Expand(string range) => range.Contains(':') ? FormulaEngine.ExpandRange(range).ToList() : [range.ToUpperInvariant()];

        foreach (var check in Checks(tasks))
        {
            string prop = Str(check, "prop");
            var value = Satisfy(check["value"]);
            switch (Str(check, "kind"))
            {
                case "cellStyle":
                {
                    var range = Expand(Str(check, "range"));
                    if (prop == "borders")
                    {
                        foreach (string a in range)
                        {
                            var b = Obj(Style(a), "borders");
                            foreach (string side in new[] { "top", "bottom", "left", "right" })
                            {
                                b[side] = value?.DeepClone();
                            }
                        }
                    }
                    else if (prop == "outsideBorder")
                    {
                        var at = range.Select(FormulaEngine.ParseAddress).ToList();
                        int minC = at.Min(x => x.Col), maxC = at.Max(x => x.Col), minR = at.Min(x => x.Row), maxR = at.Max(x => x.Row);
                        foreach (var x in at)
                        {
                            string a = FormulaEngine.ToAddress(x.Col, x.Row);
                            if (x.Row == minR) Obj(Style(a), "borders")["top"] = value?.DeepClone();
                            if (x.Row == maxR) Obj(Style(a), "borders")["bottom"] = value?.DeepClone();
                            if (x.Col == minC) Obj(Style(a), "borders")["left"] = value?.DeepClone();
                            if (x.Col == maxC) Obj(Style(a), "borders")["right"] = value?.DeepClone();
                        }
                    }
                    else
                    {
                        foreach (string a in range)
                        {
                            Style(a)[prop] = value?.DeepClone();
                        }
                    }
                    break;
                }
                case "formula":
                {
                    var range = Expand(Str(check, "range"));
                    string answer = Str(check, "answer") is { Length: > 0 } x ? x : check["patterns"]![0]!.GetValue<string>();
                    var first = FormulaEngine.ParseAddress(range[0]);
                    foreach (string a in range)
                    {
                        var at = FormulaEngine.ParseAddress(a);
                        var cell = Cell(a);
                        cell.Remove("v");
                        cell["f"] = FormulaEngine.ShiftFormula(answer, at.Row - first.Row, at.Col - first.Col);
                    }
                    break;
                }
                case "sheet":
                    switch (prop)
                    {
                        case "name" or "showGridlines" or "zoom":
                            sheet[prop] = value?.DeepClone();
                            break;
                        case "orientation":
                            page["orientation"] = value?.DeepClone();
                            break;
                        case "paperSize":
                            page["size"] = value?.DeepClone();
                            break;
                        case { } m when m.StartsWith("margin", StringComparison.Ordinal):
                            Obj(page, "margins")[m["margin".Length..].ToLowerInvariant()] = value?.DeepClone();
                            break;
                        case { } h when h.StartsWith("header", StringComparison.Ordinal) || h.StartsWith("footer", StringComparison.Ordinal):
                        {
                            string part = h.StartsWith("header", StringComparison.Ordinal) ? "header" : "footer";
                            Obj(page, part)[h[part.Length..].ToLowerInvariant()] = value?.DeepClone();
                            break;
                        }
                        case "pageNumber":
                        {
                            var where = value!.GetValue<string>().Split('-');
                            Obj(page, where[0])[where[1]] = "Page &[Page]";
                            break;
                        }
                        default:
                            throw new InvalidOperationException($"The solver does not know the sheet property '{prop}'.");
                    }
                    break;
                case "colWidth":
                    Obj(sheet, "colWidths")[Str(check, "range").ToUpperInvariant()] = value?.DeepClone();
                    break;
                case "rowHeight":
                    Obj(sheet, "rowHeights")[Str(check, "range")] = value?.DeepClone();
                    break;
                case "value":
                    break; // results come from the formulas
                default:
                    throw new InvalidOperationException($"The solver does not know the check kind '{Str(check, "kind")}'.");
            }
        }
        return state;
    }
}
