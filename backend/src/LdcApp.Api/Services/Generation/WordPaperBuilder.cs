using System.Text.Json.Nodes;

namespace LdcApp.Api.Services.Generation;

/// <summary>One item of content/efficiency-material/word-hi.json (original text written for this app).</summary>
public sealed record WordMaterial(
    string Id,
    string Title,
    IReadOnlyList<string> Paragraphs,
    IReadOnlyList<string> TableHeader,
    IReadOnlyList<IReadOnlyList<string>> TableRows,
    (string Find, string ReplaceWith)? Replace,
    IReadOnlyList<string> EmphasisWords)
{
    public static WordMaterial FromJson(JsonObject o)
    {
        var table = o["table"] as JsonObject ?? [];
        var replace = (o["replace"] as JsonArray)?.FirstOrDefault() as JsonObject;
        return new WordMaterial(
            o["id"]!.GetValue<string>(),
            o["title"]!.GetValue<string>(),
            (o["paragraphs"] as JsonArray ?? []).Select(p => p!.GetValue<string>()).Take(4).ToList(),
            (table["header"] as JsonArray ?? []).Select(h => h!.GetValue<string>()).ToList(),
            (table["rows"] as JsonArray ?? []).Select(r => (IReadOnlyList<string>)(r as JsonArray ?? []).Select(c => c!.ToString()).ToList()).ToList(),
            replace is null ? null : (replace["find"]!.GetValue<string>(), replace["replaceWith"]!.GetValue<string>()),
            (o["emphasisWords"] as JsonArray ?? []).Select(w => w!.GetValue<string>()).ToList());
    }
}

/// <summary>
/// Builds a Hindi Word-2013 efficiency paper (document + 15 tasks) from original material.
/// The marks pattern of the model paper follows the published 2025 pattern (5 questions × parts of 1 + 2 + 2 marks);
/// the questions themselves are written by this app.
/// </summary>
public sealed class WordPaperBuilder(WordMaterial material, Random rng)
{
    private static readonly string[] OrdHi = ["प्रथम", "द्वितीय", "तृतीय", "चतुर्थ"];
    private static readonly string[] OrdEn = ["first", "second", "third", "fourth"];

    private readonly ConflictTracker conflicts = new();

    // Pre-applied formatting used only by lesson exercises that ask to remove it.
    private readonly HashSet<string> preformattedParagraphs = [];
    private bool shadedHeaderRow;

    private sealed record Candidate(string Skill, double Marks, Func<GenTask?> Make);

    private static string Block(int p) => "p" + (p + 1);

    // ------------------------------------------------------------------------------------------------
    // Document

    public JsonObject BuildDocument()
    {
        var content = new JsonArray { Paragraph("h1", material.Title, "left", null) };
        for (int i = 0; i < material.Paragraphs.Count; i++)
        {
            content.Add(Paragraph(Block(i), material.Paragraphs[i], "justify", preformattedParagraphs.Contains(Block(i))
                ? new JsonArray(new JsonObject { ["type"] = "bold" }, new JsonObject { ["type"] = "italic" }, new JsonObject { ["type"] = "underline", ["attrs"] = new JsonObject { ["style"] = "single" } })
                : null));
        }
        var rows = new JsonArray { TableRow(material.TableHeader, shadedHeaderRow ? "#FFC000" : null) };
        foreach (var r in material.TableRows)
        {
            rows.Add(TableRow(r, null));
        }
        content.Add(new JsonObject
        {
            ["type"] = "table",
            ["attrs"] = new JsonObject { ["blockId"] = "t1", ["align"] = "left", ["borderStyle"] = "single", ["borderScope"] = "all", ["borderColor"] = "#000000" },
            ["content"] = rows,
        });
        return new JsonObject
        {
            ["settings"] = new JsonObject
            {
                ["page"] = new JsonObject
                {
                    ["size"] = "A4",
                    ["orientation"] = "portrait",
                    ["margins"] = new JsonObject { ["top"] = 72, ["bottom"] = 72, ["left"] = 72, ["right"] = 72 },
                },
                ["header"] = new JsonObject { ["text"] = "", ["align"] = "left" },
                ["footer"] = new JsonObject { ["text"] = "", ["align"] = "left" },
                ["defaults"] = new JsonObject { ["fontSize"] = 12, ["fontFamily"] = "Mangal" },
            },
            ["doc"] = new JsonObject { ["type"] = "doc", ["content"] = content },
        };
    }

    private static JsonObject Paragraph(string? blockId, string text, string align, JsonArray? marks)
    {
        var attrs = new JsonObject { ["align"] = align };
        if (blockId is not null)
        {
            attrs["blockId"] = blockId;
        }
        var run = new JsonObject { ["type"] = "text", ["text"] = text };
        if (marks is not null)
        {
            run["marks"] = marks;
        }
        return new JsonObject { ["type"] = "paragraph", ["attrs"] = attrs, ["content"] = text.Length == 0 ? new JsonArray() : new JsonArray(run) };
    }

    private static JsonObject TableRow(IReadOnlyList<string> cells, string? background) => new()
    {
        ["type"] = "tableRow",
        ["content"] = new JsonArray(cells.Select(c => (JsonNode)new JsonObject
        {
            ["type"] = "tableCell",
            ["attrs"] = new JsonObject { ["background"] = background, ["vAlign"] = "top" },
            ["content"] = new JsonArray(Paragraph(null, c, "left", null)),
        }).ToArray()),
    };

    // ------------------------------------------------------------------------------------------------
    // Papers

    /// <summary>15 tasks in 5 questions of (1 + 2 + 2) marks = 25.</summary>
    public List<JsonObject> BuildModelTasks()
    {
        var questions = new List<GenTask[]>();
        questions.Add([Pick(TitleTasks(1)), Pick(PageTasks(2)), Pick(HeaderFooterTasks(2))]);
        var paragraphOrder = rng.Shuffled(Enumerable.Range(0, material.Paragraphs.Count)).Take(3).ToList();
        int replaceQuestion = material.Replace is null ? -1 : rng.Next(3);
        for (int q = 0; q < 3; q++)
        {
            int p = paragraphOrder[q];
            questions.Add(
            [
                Pick(FontTasks(p, 1)),
                Pick(ParagraphTasks(p, 2)),
                q == replaceQuestion ? ReplaceTask(2)! : Pick(WordTasks(2)),
            ]);
        }
        questions.Add([Pick(TableTasks(1)), Pick(TableBorderTasks(2)), Pick(TableFormatTasks(2))]);

        var tasks = new List<JsonObject>();
        int order = 0;
        for (int q = 0; q < questions.Count; q++)
        {
            for (int part = 0; part < questions[q].Length; part++)
            {
                order++;
                tasks.Add(questions[q][part].ToJson($"{q + 1}({(char)('a' + part)})", order));
            }
        }
        return tasks;
    }

    /// <summary>A short exercise (up to 3 tasks) for one skill, for the learning centre.</summary>
    public List<JsonObject> BuildLessonTasks(string skill)
    {
        var all = AllCandidates().ToList();
        var matching = rng.Shuffled(all.Where(c => c.Skill == skill));
        if (skill == "word.font.clear")
        {
            preformattedParagraphs.Add("p2");
            matching = [new Candidate(skill, 1, () => Run("p2", "clear", true, "द्वितीय पैराग्राफ की सभी फॉन्ट फॉर्मेटिंग हटाएं (Clear Formatting)।", "Clear all font formatting of the second paragraph.", skill, 1, key: "clear"))];
        }
        else if (skill == "word.table.removeShading")
        {
            shadedHeaderRow = true;
            matching = [new Candidate(skill, 1, () => Make("t1:cell:background", "तालिका की पहली पंक्ति से शेडिंग हटाएं (No Color)।", "Remove the shading from the first row of the table (No Color).", skill, 1,
                Check.Make("cell", "Header row shading removed", o => { o["target"] = Check.Target("t1", rows: [0]); o["prop"] = "background"; o["value"] = null; })))];
        }
        else if (matching.Count == 0)
        {
            string prefix = skill switch
            {
                "word.select.text" => "word.font",
                "word.table.select" => "word.table",
                _ => string.Join('.', skill.Split('.').Take(2)),
            };
            matching = rng.Shuffled(all.Where(c => c.Skill.StartsWith(prefix, StringComparison.Ordinal)));
        }
        var tasks = new List<JsonObject>();
        foreach (var c in matching)
        {
            if (tasks.Count == 3)
            {
                break;
            }
            if (c.Make() is { } t)
            {
                tasks.Add(t.ToJson((tasks.Count + 1).ToString(System.Globalization.CultureInfo.InvariantCulture), tasks.Count + 1));
            }
        }
        return tasks;
    }

    private IEnumerable<Candidate> AllCandidates()
    {
        foreach (var c in TitleTasks(1).Concat(PageTasks(2)).Concat(HeaderFooterTasks(2)).Concat(WordTasks(2))
                     .Concat(TableTasks(1)).Concat(TableBorderTasks(2)).Concat(TableFormatTasks(2)))
        {
            yield return c;
        }
        for (int p = 0; p < material.Paragraphs.Count; p++)
        {
            foreach (var c in FontTasks(p, 1).Concat(ParagraphTasks(p, 2)))
            {
                yield return c;
            }
        }
        if (material.Replace is not null)
        {
            yield return new Candidate("word.edit.replace", 2, () => ReplaceTask(2));
        }
    }

    private GenTask Pick(IEnumerable<Candidate> candidates)
    {
        foreach (var c in rng.Shuffled(candidates))
        {
            if (c.Make() is { } task)
            {
                return task;
            }
        }
        throw new InvalidOperationException("No conflict-free task available for this question.");
    }

    // ------------------------------------------------------------------------------------------------
    // Task families

    private IEnumerable<Candidate> TitleTasks(double marks)
    {
        const string t = "शीर्षक";
        yield return new("word.para.align", marks, () => Para("h1", "align", "center", $"{t} को सेंटर (Center) एलाइन करें।", "Centre-align the title.", "word.para.align", marks));
        yield return new("word.font.bold", marks, () => Run("h1", "bold", true, $"{t} को बोल्ड (Bold) करें।", "Make the title bold.", "word.font.bold", marks));
        int size = rng.Pick(new[] { 14, 16, 18 });
        yield return new("word.font.size", marks, () => Run("h1", "fontSize", size, $"{t} का फॉन्ट साइज {size}pt करें।", $"Set the font size of the title to {size} pt.", "word.font.size", marks));
        yield return new("word.font.underline", marks, () => Run("h1", "underline", Check.AnyOf("single", "double", "thick", "words"), $"{t} को अंडरलाइन (Underline) करें।", "Underline the title.", "word.font.underline", marks));
        var colour = rng.Pick(ColourChoice.Font);
        yield return new("word.font.color", marks, () => Run("h1", "color", Check.Family(colour.Family), $"{t} का फॉन्ट कलर {colour.Hi} ({colour.En}) करें।", $"Change the font colour of the title to {colour.En}.", "word.font.color", marks));
    }

    private IEnumerable<Candidate> FontTasks(int p, double marks)
    {
        string b = Block(p);
        string o = OrdHi[p];
        string oe = OrdEn[p];
        yield return new("word.font.bold", marks, () => Run(b, "bold", true, $"{o} पैराग्राफ को बोल्ड (Bold) करें।", $"Make the {oe} paragraph bold.", "word.font.bold", marks));
        yield return new("word.font.italic", marks, () => Run(b, "italic", true, $"{o} पैराग्राफ को इटैलिक (Italic) करें।", $"Make the {oe} paragraph italic.", "word.font.italic", marks));
        yield return new("word.font.underline", marks, () => Run(b, "underline", "single", $"{o} पैराग्राफ को अंडरलाइन (Underline) करें।", $"Underline the {oe} paragraph (single line).", "word.font.underline", marks));
        yield return new("word.font.doubleUnderline", marks, () => Run(b, "underline", "double", $"{o} पैराग्राफ पर डबल अंडरलाइन (Double Underline) लगाएं।", $"Apply a double underline to the {oe} paragraph.", "word.font.doubleUnderline", marks));
        yield return new("word.font.strike", marks, () => Run(b, "strike", "single", $"{o} पैराग्राफ पर स्ट्राइकथ्रू (Strikethrough) लगाएं।", $"Apply strikethrough to the {oe} paragraph.", "word.font.strike", marks));
        yield return new("word.font.doubleStrike", marks, () => Run(b, "strike", "double", $"{o} पैराग्राफ पर डबल स्ट्राइकथ्रू (Double Strikethrough) लगाएं।", $"Apply double strikethrough to the {oe} paragraph.", "word.font.doubleStrike", marks));
        int size = rng.Pick(new[] { 11, 13, 14, 15 });
        yield return new("word.font.size", marks, () => Run(b, "fontSize", size, $"{o} पैराग्राफ का फॉन्ट साइज {size}pt करें।", $"Set the font size of the {oe} paragraph to {size} pt.", "word.font.size", marks));
        var colour = rng.Pick(ColourChoice.Font);
        yield return new("word.font.color", marks, () => Run(b, "color", Check.Family(colour.Family), $"{o} पैराग्राफ का फॉन्ट कलर {colour.Hi} ({colour.En}) करें।", $"Change the font colour of the {oe} paragraph to {colour.En}.", "word.font.color", marks));
        var hl = rng.Pick(ColourChoice.Highlight);
        yield return new("word.font.highlight", marks, () => Run(b, "highlight", Check.Family(hl.Family), $"{o} पैराग्राफ को {hl.Hi} ({hl.En}) रंग से हाइलाइट करें।", $"Highlight the {oe} paragraph in {hl.En}.", "word.font.highlight", marks));
        yield return new("word.font.shadow", marks, () => Run(b, "shadow", true, $"{o} पैराग्राफ पर शैडो (Shadow) फॉन्ट इफेक्ट लगाएं।", $"Apply the Shadow font effect to the {oe} paragraph.", "word.font.shadow", marks));
        var (align, alignHi, alignEn) = rng.Pick(new[] { ("center", "सेंटर", "Center"), ("right", "राइट", "Right") });
        yield return new("word.para.align", marks, () => Para(b, "align", align, $"{o} पैराग्राफ को {alignHi} ({alignEn}) एलाइन करें।", $"{alignEn}-align the {oe} paragraph.", "word.para.align", marks));
    }

    private IEnumerable<Candidate> ParagraphTasks(int p, double marks)
    {
        string b = Block(p);
        string o = OrdHi[p];
        string oe = OrdEn[p];
        double left = rng.Pick(new[] { 1.0, 1.5, 2.0 });
        yield return new("word.para.leftIndent", marks, () => Para(b, "indentLeft", Check.CmToPt(left), $"{o} पैराग्राफ का लेफ्ट इंडेंट (Left Indent) {Check.Num(left)} सेमी करें।", $"Set the left indent of the {oe} paragraph to {Check.Num(left)} cm.", "word.para.leftIndent", marks));
        double right = rng.Pick(new[] { 1.0, 1.5 });
        yield return new("word.para.rightIndent", marks, () => Para(b, "indentRight", Check.CmToPt(right), $"{o} पैराग्राफ का राइट इंडेंट (Right Indent) {Check.Num(right)} सेमी करें।", $"Set the right indent of the {oe} paragraph to {Check.Num(right)} cm.", "word.para.rightIndent", marks));
        double first = rng.Pick(new[] { 1.0, 1.27 });
        yield return new("word.para.firstLineIndent", marks, () => Para(b, "firstLine", Check.CmToPt(first), $"{o} पैराग्राफ की पहली पंक्ति (First Line) का इंडेंट {Check.Num(first)} सेमी करें।", $"Give the {oe} paragraph a first-line indent of {Check.Num(first)} cm.", "word.para.firstLineIndent", marks));
        double spacing = rng.Pick(new[] { 1.5, 2.0 });
        yield return new("word.para.lineSpacing", marks, () => Para(b, "lineSpacing", spacing, $"{o} पैराग्राफ की लाइन स्पेसिंग (Line Spacing) {Check.Num(spacing)} करें।", $"Set the line spacing of the {oe} paragraph to {Check.Num(spacing)}.", "word.para.lineSpacing", marks));
        int after = rng.Pick(new[] { 6, 12, 18 });
        yield return new("word.para.spacing", marks, () => Para(b, "spaceAfter", after, $"{o} पैराग्राफ के बाद (Spacing After) {after}pt स्पेस दें।", $"Set the spacing after the {oe} paragraph to {after} pt.", "word.para.spacing", marks));
        int before = rng.Pick(new[] { 6, 12 });
        yield return new("word.para.spacing", marks, () => Para(b, "spaceBefore", before, $"{o} पैराग्राफ से पहले (Spacing Before) {before}pt स्पेस दें।", $"Set the spacing before the {oe} paragraph to {before} pt.", "word.para.spacing", marks));
        yield return new("word.para.align", marks, () =>
            conflicts.TryReserve($"{b}:para:align", $"{b}:run:bold")
                ? new GenTask($"{o} पैराग्राफ को सेंटर (Center) एलाइन करें तथा उसे बोल्ड (Bold) करें।", $"Centre-align the {oe} paragraph and make it bold.", marks, "word.para.align",
                    Check.Array(
                        Check.Make("para", $"Paragraph {p + 1} centred", x => { x["target"] = Check.Target(b); x["prop"] = "align"; x["value"] = "center"; }),
                        Check.Make("run", $"Paragraph {p + 1} bold", x => { x["target"] = Check.Target(b); x["prop"] = "bold"; x["value"] = true; })))
                : null);
    }

    private IEnumerable<Candidate> WordTasks(double marks)
    {
        foreach (string w in material.EmphasisWords)
        {
            int p = Enumerable.Range(0, material.Paragraphs.Count).FirstOrDefault(i => material.Paragraphs[i].Contains(w, StringComparison.Ordinal), -1);
            if (p < 0)
            {
                continue;
            }
            string b = Block(p);
            string o = OrdHi[p];
            string oe = OrdEn[p];
            var colour = rng.Pick(ColourChoice.Font);
            yield return new("word.font.color", marks, () => Combo(b, w, ["bold", "color"],
                $"{o} पैराग्राफ में शब्द \"{w}\" को बोल्ड करें तथा उसका फॉन्ट कलर {colour.Hi} ({colour.En}) करें।",
                $"In the {oe} paragraph, make the word \"{w}\" bold and change its colour to {colour.En}.", "word.font.color", marks,
                [true, Check.Family(colour.Family)]));
            var hl = rng.Pick(ColourChoice.Highlight);
            yield return new("word.font.highlight", marks, () => Combo(b, w, ["italic", "highlight"],
                $"{o} पैराग्राफ में शब्द \"{w}\" को इटैलिक करें तथा {hl.Hi} ({hl.En}) रंग से हाइलाइट करें।",
                $"In the {oe} paragraph, make the word \"{w}\" italic and highlight it in {hl.En}.", "word.font.highlight", marks,
                [true, Check.Family(hl.Family)]));
            yield return new("word.font.superscript", marks, () => Run(b, "superscript", true,
                $"{o} पैराग्राफ में शब्द \"{w}\" को सुपरस्क्रिप्ट (Superscript) करें।", $"In the {oe} paragraph, make the word \"{w}\" superscript.", "word.font.superscript", marks, w, key: "script"));
            yield return new("word.font.subscript", marks, () => Run(b, "subscript", true,
                $"{o} पैराग्राफ में शब्द \"{w}\" को सबस्क्रिप्ट (Subscript) करें।", $"In the {oe} paragraph, make the word \"{w}\" subscript.", "word.font.subscript", marks, w, key: "script"));
            yield return new("word.font.doubleUnderline", marks, () => Combo(b, w, ["underline", "bold"],
                $"{o} पैराग्राफ में शब्द \"{w}\" पर डबल अंडरलाइन लगाएं तथा उसे बोल्ड करें।", $"In the {oe} paragraph, double-underline the word \"{w}\" and make it bold.", "word.font.doubleUnderline", marks,
                ["double", true]));
        }
    }

    private GenTask? ReplaceTask(double marks)
    {
        if (material.Replace is not { } r || !conflicts.TryReserve("doc:replace"))
        {
            return null;
        }
        return new GenTask(
            $"पूरे डॉक्यूमेंट में शब्द \"{r.Find}\" को \"{r.ReplaceWith}\" से बदलें (Replace All)।",
            $"Replace every \"{r.Find}\" with \"{r.ReplaceWith}\" in the whole document (Replace All).",
            marks, "word.edit.replace",
            Check.Array(Check.Make("replace", $"\"{r.Find}\" → \"{r.ReplaceWith}\"", o => { o["find"] = r.Find; o["replace"] = r.ReplaceWith; })));
    }

    private IEnumerable<Candidate> PageTasks(double marks)
    {
        yield return new("word.page.orientation", marks, () => Page("orientation", "landscape", "पेज का ओरिएंटेशन लैंडस्केप (Landscape) करें।", "Change the page orientation to Landscape.", "word.page.orientation", marks));
        double cm = rng.Pick(new[] { 2.0, 2.5, 3.0 });
        yield return new("word.page.margins", marks, () =>
            conflicts.TryReserve("page:margins")
                ? new GenTask($"पेज के सभी मार्जिन (Top, Bottom, Left, Right) {Check.Num(cm)} सेमी करें।", $"Set all page margins (top, bottom, left, right) to {Check.Num(cm)} cm.", marks, "word.page.margins",
                    new JsonArray(new[] { "marginTop", "marginBottom", "marginLeft", "marginRight" }.Select(m =>
                        (JsonNode)Check.Make("page", $"{m} = {Check.Num(cm)} cm", o => { o["prop"] = m; o["value"] = Check.CmToPt(cm); })).ToArray()))
                : null);
        string size = rng.Pick(new[] { "Legal", "Letter" });
        yield return new("word.page.size", marks, () => Page("size", size, $"पेज का साइज {size} करें।", $"Change the paper size to {size}.", "word.page.size", marks));
        var colour = rng.Pick(ColourChoice.Fill);
        yield return new("word.page.color", marks, () => Page("color", Check.Family(colour.Family), $"पेज कलर (Page Color) {colour.Hi} ({colour.En}) करें।", $"Set the page colour to {colour.En}.", "word.page.color", marks));
        yield return new("word.page.border", marks, () => Page("borderStyle", Check.AnyOf("single", "double", "dotted", "dashed", "thick", "triple", "wave"),
            "पेज पर बॉक्स (Box) पेज बॉर्डर लगाएं।", "Apply a Box page border.", "word.page.border", marks));
    }

    private IEnumerable<Candidate> HeaderFooterTasks(double marks)
    {
        yield return new("word.header.text", marks, () =>
            conflicts.TryReserve("page:header")
                ? new GenTask("हैडर (Header) में \"Hindi Efficiency Test\" टाइप करें तथा उसे राइट (Right) एलाइन करें।", "Type \"Hindi Efficiency Test\" in the header and right-align it.", marks, "word.header.text",
                    Check.Array(
                        Check.Make("header", "Header text", o => { o["prop"] = "text"; o["value"] = Check.Contains("Hindi Efficiency Test"); }),
                        Check.Make("header", "Header right-aligned", o => { o["prop"] = "align"; o["value"] = "right"; })))
                : null);
        yield return new("word.footer.text", marks, () =>
            conflicts.TryReserve("page:footer")
                ? new GenTask("फुटर (Footer) में \"Model Paper\" टाइप करें तथा उसे सेंटर (Center) एलाइन करें।", "Type \"Model Paper\" in the footer and centre it.", marks, "word.footer.text",
                    Check.Array(
                        Check.Make("footer", "Footer text", o => { o["prop"] = "text"; o["value"] = Check.Contains("Model Paper"); }),
                        Check.Make("footer", "Footer centred", o => { o["prop"] = "align"; o["value"] = "center"; })))
                : null);
        var (pos, posHi, posEn, align, alignHi, alignEn) = rng.Pick(new[]
        {
            ("footer", "नीचे (Bottom of Page)", "bottom", "center", "मध्य", "centre"),
            ("header", "ऊपर (Top of Page)", "top", "right", "दाईं ओर", "right"),
            ("footer", "नीचे (Bottom of Page)", "bottom", "right", "दाईं ओर", "right"),
        });
        yield return new("word.pageNumber", marks, () =>
            conflicts.TryReserve("page:pageNumber")
                ? new GenTask($"पेज के {posHi} {alignHi} पेज नंबर लगाएं।", $"Insert page numbers at the {posEn} of the page, {alignEn}.", marks, "word.pageNumber",
                    Check.Array(
                        Check.Make("pageNumber", "Page number position", o => { o["prop"] = "position"; o["value"] = pos; }),
                        Check.Make("pageNumber", "Page number alignment", o => { o["prop"] = "align"; o["value"] = align; })))
                : null);
    }

    private IEnumerable<Candidate> TableTasks(double marks)
    {
        yield return new("word.table.align", marks, () => Table("align", "center", "तालिका (Table) को पेज के मध्य में सेंटर (Center) एलाइन करें।", "Centre the table on the page.", "word.table.align", marks));
        yield return new("word.table.select", marks, () => Run("t1", "bold", true, "तालिका की पहली पंक्ति (Header Row) को बोल्ड करें।", "Make the first row of the table bold.", "word.table.select", marks, rows: [0]));
        int size = rng.Pick(new[] { 11, 13, 14 });
        yield return new("word.table.fontSize", marks, () => Run("t1", "fontSize", size, $"पूरी तालिका का फॉन्ट साइज {size}pt करें।", $"Set the font size of the whole table to {size} pt.", "word.table.fontSize", marks));
    }

    private IEnumerable<Candidate> TableBorderTasks(double marks)
    {
        yield return new("word.table.borders", marks, () => Table("borderStyle", "double", "तालिका पर डबल लाइन (Double Line) बॉर्डर लगाएं।", "Apply double-line borders to the table.", "word.table.borders", marks));
        yield return new("word.table.borders", marks, () => Table("borderScope", "outside", "तालिका पर केवल बाहरी बॉर्डर (Outside Borders) रखें, अंदर की लाइनें हटा दें।", "Keep only the outside borders of the table (remove the inside lines).", "word.table.borders", marks));
        var colour = rng.Pick(ColourChoice.Font);
        yield return new("word.table.borders", marks, () => Table("borderColor", Check.Family(colour.Family), $"तालिका के बॉर्डर का रंग {colour.Hi} ({colour.En}) करें।", $"Change the colour of the table borders to {colour.En}.", "word.table.borders", marks));
    }

    private IEnumerable<Candidate> TableFormatTasks(double marks)
    {
        var colour = rng.Pick(ColourChoice.Fill);
        yield return new("word.table.shading", marks, () => Make("t1:cell:background", $"तालिका की पहली पंक्ति पर {colour.Hi} ({colour.En}) शेडिंग (Shading) लगाएं।", $"Shade the first row of the table {colour.En}.", "word.table.shading", marks,
            Check.Make("cell", "Header row shading", o => { o["target"] = Check.Target("t1", rows: [0]); o["prop"] = "background"; o["value"] = Check.Family(colour.Family); })));
        int last = material.TableHeader.Count - 1;
        yield return new("word.para.align", marks, () => Make("t1:para:align", "तालिका के अंतिम दो कॉलम के सभी डेटा को राइट (Right) एलाइन करें।", "Right-align all entries of the last two columns of the table.", "word.para.align", marks,
            Check.Make("para", "Last two columns right-aligned", o => { o["target"] = Check.Target("t1", cols: [last - 1, last]); o["prop"] = "align"; o["value"] = "right"; })));
        yield return new("word.table.select", marks, () => Make("t1:run:italic", "तालिका के दूसरे कॉलम के सभी डेटा को इटैलिक (Italic) करें।", "Make the second column of the table italic.", "word.table.select", marks,
            Check.Make("run", "Second column italic", o => { o["target"] = Check.Target("t1", cols: [1]); o["prop"] = "italic"; o["value"] = true; })));
    }

    // ------------------------------------------------------------------------------------------------
    // Builders (each reserves its target/property so tasks never conflict)

    private GenTask? Run(string block, string prop, JsonNode value, string hi, string en, string skill, double marks, string? text = null, int[]? rows = null, string? key = null)
    {
        if (!conflicts.TryReserve($"{block}:run:{key ?? prop}"))
        {
            return null;
        }
        return new GenTask(hi, en, marks, skill, Check.Array(Check.Make("run", null, o =>
        {
            o["target"] = Check.Target(block, text, rows);
            o["prop"] = prop;
            o["value"] = value;
        })));
    }

    private GenTask? Combo(string block, string text, string[] props, string hi, string en, string skill, double marks, JsonNode[] values)
    {
        if (!conflicts.TryReserve(props.Select(p => $"{block}:run:{p}").ToArray()))
        {
            return null;
        }
        return new GenTask(hi, en, marks, skill, new JsonArray(props.Select((p, i) => (JsonNode)Check.Make("run", null, o =>
        {
            o["target"] = Check.Target(block, text);
            o["prop"] = p;
            o["value"] = values[i].DeepClone();
        })).ToArray()));
    }

    private GenTask? Para(string block, string prop, JsonNode value, string hi, string en, string skill, double marks)
    {
        if (!conflicts.TryReserve($"{block}:para:{prop}"))
        {
            return null;
        }
        return new GenTask(hi, en, marks, skill, Check.Array(Check.Make("para", null, o =>
        {
            o["target"] = Check.Target(block);
            o["prop"] = prop;
            o["value"] = value;
        })));
    }

    private GenTask? Table(string prop, JsonNode value, string hi, string en, string skill, double marks)
    {
        string key = prop.StartsWith("border", StringComparison.Ordinal) ? "border" : prop;
        if (!conflicts.TryReserve($"t1:table:{key}"))
        {
            return null;
        }
        return new GenTask(hi, en, marks, skill, Check.Array(Check.Make("table", null, o =>
        {
            o["target"] = Check.Target("t1");
            o["prop"] = prop;
            o["value"] = value;
        })));
    }

    private GenTask? Page(string prop, JsonNode value, string hi, string en, string skill, double marks)
    {
        if (!conflicts.TryReserve($"page:{prop}"))
        {
            return null;
        }
        return new GenTask(hi, en, marks, skill, Check.Array(Check.Make("page", null, o =>
        {
            o["prop"] = prop;
            o["value"] = value;
        })));
    }

    private GenTask? Make(string key, string hi, string en, string skill, double marks, JsonObject check) =>
        conflicts.TryReserve(key) ? new GenTask(hi, en, marks, skill, Check.Array(check)) : null;
}
