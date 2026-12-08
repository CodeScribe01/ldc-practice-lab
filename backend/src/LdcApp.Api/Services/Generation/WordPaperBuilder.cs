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
/// Levels (<see cref="PaperLevels"/>): medium = one step per part; hard = two steps in each 2-mark part; extreme = two
/// steps in each 1-mark part and three or more in each 2-mark part, in Hindi only (no English line), as in the real paper.
/// </summary>
public sealed class WordPaperBuilder(WordMaterial material, Random rng, string level = PaperLevels.Standard)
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
    public List<JsonObject> BuildModelTasks() => level switch
    {
        "medium" => Numbered(MediumQuestions()),
        "hard" => Numbered(HardQuestions()),
        "extreme" => Numbered(ExtremeQuestions().Select(q => q.Select(t => t with { InstructionEn = null }).ToArray()).ToList()),
        _ => Numbered(StandardQuestions()),
    };

    private static List<JsonObject> Numbered(List<GenTask[]> questions)
    {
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

    /// <summary>Three different paragraphs for questions 2–4.</summary>
    private List<int> ThreeParagraphs() => rng.Shuffled(Enumerable.Range(0, material.Paragraphs.Count)).Take(3).ToList();

    private List<GenTask[]> MediumQuestions()
    {
        var questions = new List<GenTask[]> { new[] { Pick(TitleTasks(1)), Pick(PageTasks(2).Where(c => c.Skill != "word.page.margins")), Pick(HeaderFooterSingleTasks(2)) } };
        foreach (int p in ThreeParagraphs())
        {
            questions.Add([Pick(FontTasks(p, 1)), Pick(ParagraphTasks(p, 2).Where(c => c.Skill != "word.para.align")), Pick(FontTasks(p, 2))]);
        }
        questions.Add([Pick(TableTasks(1)), Pick(TableBorderTasks(2)), Pick(TableFormatTasks(2))]);
        return questions;
    }

    private List<GenTask[]> HardQuestions()
    {
        var questions = new List<GenTask[]> { new[] { Pick(TitleTasks(1)), Pick(PageComboTasks(2)), Pick(HeaderFooterTasks(2)) } };
        var paragraphs = ThreeParagraphs();
        int replaceQuestion = material.Replace is null ? -1 : rng.Next(3);
        for (int q = 0; q < 3; q++)
        {
            int p = paragraphs[q];
            questions.Add([Pick(FontTasks(p, 1)), Pick(ParagraphComboTasks(p, 2)),
                q == replaceQuestion ? ReplaceTask(2)! : Pick(WordTasks(2).Where(c => c.Skill is not ("word.font.superscript" or "word.font.subscript")))]);
        }
        questions.Add([Pick(TableTasks(1)), Pick(TableBorderComboTasks(2)), Pick(TableFormatComboTasks(2))]);
        return questions;
    }

    private List<GenTask[]> ExtremeQuestions()
    {
        var questions = new List<GenTask[]> { new[] { Pick(TitleComboTasks(1)), Pick(PageTripleTasks(2)), Pick(HeaderPageNumberTasks(2)) } };
        var paragraphs = ThreeParagraphs();
        int replaceQuestion = material.Replace is null ? -1 : rng.Next(3);
        for (int q = 0; q < 3; q++)
        {
            int p = paragraphs[q];
            questions.Add([Pick(FontComboTasks(p, 1)), Pick(ParagraphTripleTasks(p, 2)), q == replaceQuestion ? ReplaceTask(2)! : Pick(WordTripleTasks(2))]);
        }
        questions.Add([Pick(TableComboTasks(1)), Pick(TableBorderTripleTasks(2)), Pick(TableFormatTripleTasks(2))]);
        return questions;
    }

    /// <summary>The original model-paper mix (kept unchanged so that existing seeds give the same papers).</summary>
    private List<GenTask[]> StandardQuestions()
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
        return questions;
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
    // Combined tasks (medium / hard / extreme)

    private IEnumerable<Candidate> HeaderFooterSingleTasks(double marks)
    {
        yield return new("word.header.text", marks, () => Multi(["page:header"], "हैडर (Header) में \"Hindi Efficiency Test\" टाइप करें।", "Type \"Hindi Efficiency Test\" in the header.", "word.header.text", marks,
            HeaderCheck("header", "text", Check.Contains("Hindi Efficiency Test"))));
        yield return new("word.footer.text", marks, () => Multi(["page:footer"], "फुटर (Footer) में \"Model Paper\" टाइप करें।", "Type \"Model Paper\" in the footer.", "word.footer.text", marks,
            HeaderCheck("footer", "text", Check.Contains("Model Paper"))));
        foreach (var c in HeaderFooterTasks(marks).Where(c => c.Skill == "word.pageNumber"))
        {
            yield return c;
        }
    }

    private IEnumerable<Candidate> TitleComboTasks(double marks)
    {
        const string t = "शीर्षक";
        yield return new("word.font.bold", marks, () => Multi(["h1:run:bold", "h1:para:align"], $"{t} को बोल्ड (Bold) करें तथा उसे सेंटर (Center) एलाइन करें।", "Make the title bold and centre it.", "word.font.bold", marks,
            RunCheck("h1", "bold", true), ParaCheck("h1", "align", "center")));
        int size = rng.Pick(new[] { 14, 16, 18 });
        var colour = rng.Pick(ColourChoice.Font);
        yield return new("word.font.size", marks, () => Multi(["h1:run:fontSize", "h1:run:color"], $"{t} का फॉन्ट साइज {size}pt तथा फॉन्ट कलर {colour.Hi} ({colour.En}) करें।", $"Set the title to {size} pt in {colour.En}.", "word.font.size", marks,
            RunCheck("h1", "fontSize", size), RunCheck("h1", "color", Check.Family(colour.Family))));
        yield return new("word.font.doubleUnderline", marks, () => Multi(["h1:run:underline", "h1:para:align"], $"{t} पर डबल अंडरलाइन (Double Underline) लगाएं तथा उसे राइट (Right) एलाइन करें।", "Double-underline the title and right-align it.", "word.font.doubleUnderline", marks,
            RunCheck("h1", "underline", "double"), ParaCheck("h1", "align", "right")));
        yield return new("word.font.italic", marks, () => Multi(["h1:run:italic", "h1:run:fontSize"], $"{t} को इटैलिक (Italic) करें तथा उसका फॉन्ट साइज {size}pt करें।", $"Make the title italic and set it to {size} pt.", "word.font.italic", marks,
            RunCheck("h1", "italic", true), RunCheck("h1", "fontSize", size)));
    }

    private IEnumerable<Candidate> PageComboTasks(double marks)
    {
        foreach (var c in PageTasks(marks).Where(c => c.Skill == "word.page.margins"))
        {
            yield return c;
        }
        string size = rng.Pick(new[] { "Legal", "Letter" });
        yield return new("word.page.size", marks, () => Multi(["page:size", "page:orientation"], $"पेज का साइज {size} तथा ओरिएंटेशन लैंडस्केप (Landscape) करें।", $"Set the paper size to {size} and the orientation to Landscape.", "word.page.size", marks,
            PageCheck("size", size), PageCheck("orientation", "landscape")));
        var colour = rng.Pick(ColourChoice.Fill);
        yield return new("word.page.color", marks, () => Multi(["page:color", "page:borderStyle"], $"पेज कलर (Page Color) {colour.Hi} ({colour.En}) करें तथा पेज पर बॉक्स (Box) पेज बॉर्डर लगाएं।", $"Set the page colour to {colour.En} and apply a Box page border.", "word.page.color", marks,
            PageCheck("color", Check.Family(colour.Family)), PageCheck("borderStyle", Check.AnyOf("single", "double", "dotted", "dashed", "thick", "triple", "wave"))));
    }

    private IEnumerable<Candidate> PageTripleTasks(double marks)
    {
        double cm = rng.Pick(new[] { 2.0, 2.5, 3.0 });
        yield return new("word.page.margins", marks, () => Multi(["page:orientation", "page:margins"], $"पेज का ओरिएंटेशन लैंडस्केप (Landscape) करें तथा पेज के सभी मार्जिन {Check.Num(cm)} सेमी करें।", $"Set the orientation to Landscape and all margins to {Check.Num(cm)} cm.", "word.page.margins", marks,
            [PageCheck("orientation", "landscape"), .. Margins(cm, cm)]));
        string size = rng.Pick(new[] { "Legal", "Letter" });
        double tb = rng.Pick(new[] { 2.0, 2.5 });
        double lr = rng.Pick(new[] { 1.5, 3.0 });
        yield return new("word.page.size", marks, () => Multi(["page:size", "page:margins"], $"पेज का साइज {size} करें, ऊपर व नीचे (Top, Bottom) के मार्जिन {Check.Num(tb)} सेमी तथा बाएं व दाएं (Left, Right) के मार्जिन {Check.Num(lr)} सेमी करें।",
            $"Set the paper size to {size}, the top and bottom margins to {Check.Num(tb)} cm and the left and right margins to {Check.Num(lr)} cm.", "word.page.size", marks,
            [PageCheck("size", size), .. Margins(tb, lr)]));
        var colour = rng.Pick(ColourChoice.Fill);
        yield return new("word.page.border", marks, () => Multi(["page:borderStyle", "page:color"], $"पेज पर डबल लाइन (Double) का बॉक्स (Box) पेज बॉर्डर लगाएं तथा पेज कलर {colour.Hi} ({colour.En}) करें।", $"Apply a double-line Box page border and set the page colour to {colour.En}.", "word.page.border", marks,
            PageCheck("borderStyle", "double"), PageCheck("color", Check.Family(colour.Family))));
    }

    private IEnumerable<Candidate> HeaderPageNumberTasks(double marks)
    {
        yield return new("word.header.text", marks, () => Multi(["page:header", "page:pageNumber"],
            "हैडर (Header) में \"Hindi Efficiency Test\" टाइप कर उसे राइट (Right) एलाइन करें तथा पेज के नीचे (Bottom of Page) मध्य में पेज नंबर लगाएं।",
            "Type \"Hindi Efficiency Test\" in the header, right-align it, and insert page numbers at the bottom centre.", "word.header.text", marks,
            HeaderCheck("header", "text", Check.Contains("Hindi Efficiency Test")), HeaderCheck("header", "align", "right"),
            HeaderCheck("pageNumber", "position", "footer"), HeaderCheck("pageNumber", "align", "center")));
        yield return new("word.footer.text", marks, () => Multi(["page:footer", "page:pageNumber"],
            "फुटर (Footer) में \"Model Paper\" टाइप कर उसे सेंटर (Center) एलाइन करें तथा पेज के ऊपर (Top of Page) दाईं ओर पेज नंबर लगाएं।",
            "Type \"Model Paper\" in the footer, centre it, and insert page numbers at the top right.", "word.footer.text", marks,
            HeaderCheck("footer", "text", Check.Contains("Model Paper")), HeaderCheck("footer", "align", "center"),
            HeaderCheck("pageNumber", "position", "header"), HeaderCheck("pageNumber", "align", "right")));
        yield return new("word.header.text", marks, () => Multi(["page:header", "page:footer"],
            "हैडर (Header) में \"Hindi Efficiency Test\" तथा फुटर (Footer) में \"Model Paper\" टाइप करें और दोनों को सेंटर (Center) एलाइन करें।",
            "Type \"Hindi Efficiency Test\" in the header and \"Model Paper\" in the footer, and centre both.", "word.header.text", marks,
            HeaderCheck("header", "text", Check.Contains("Hindi Efficiency Test")), HeaderCheck("header", "align", "center"),
            HeaderCheck("footer", "text", Check.Contains("Model Paper")), HeaderCheck("footer", "align", "center")));
    }

    private IEnumerable<Candidate> FontComboTasks(int p, double marks)
    {
        string b = Block(p);
        string o = OrdHi[p];
        string oe = OrdEn[p];
        var colour = rng.Pick(ColourChoice.Font);
        yield return new("word.font.italic", marks, () => Multi([$"{b}:run:italic", $"{b}:run:color"], $"{o} पैराग्राफ को इटैलिक (Italic) करें तथा उसका फॉन्ट कलर {colour.Hi} ({colour.En}) करें।", $"Make the {oe} paragraph italic and {colour.En}.", "word.font.italic", marks,
            RunCheck(b, "italic", true), RunCheck(b, "color", Check.Family(colour.Family))));
        int size = rng.Pick(new[] { 11, 13, 14 });
        yield return new("word.font.size", marks, () => Multi([$"{b}:run:fontSize", $"{b}:run:underline"], $"{o} पैराग्राफ का फॉन्ट साइज {size}pt करें तथा उस पर अंडरलाइन (Underline) लगाएं।", $"Set the {oe} paragraph to {size} pt and underline it.", "word.font.size", marks,
            RunCheck(b, "fontSize", size), RunCheck(b, "underline", "single")));
        var hl = rng.Pick(ColourChoice.Highlight);
        yield return new("word.font.highlight", marks, () => Multi([$"{b}:run:bold", $"{b}:run:highlight"], $"{o} पैराग्राफ को बोल्ड (Bold) करें तथा {hl.Hi} ({hl.En}) रंग से हाइलाइट करें।", $"Make the {oe} paragraph bold and highlight it in {hl.En}.", "word.font.highlight", marks,
            RunCheck(b, "bold", true), RunCheck(b, "highlight", Check.Family(hl.Family))));
        yield return new("word.font.shadow", marks, () => Multi([$"{b}:run:shadow", $"{b}:run:fontSize"], $"{o} पैराग्राफ पर शैडो (Shadow) इफेक्ट लगाएं तथा उसका फॉन्ट साइज {size}pt करें।", $"Apply the Shadow effect to the {oe} paragraph and set it to {size} pt.", "word.font.shadow", marks,
            RunCheck(b, "shadow", true), RunCheck(b, "fontSize", size)));
    }

    private IEnumerable<Candidate> ParagraphComboTasks(int p, double marks)
    {
        string b = Block(p);
        string o = OrdHi[p];
        string oe = OrdEn[p];
        double left = rng.Pick(new[] { 1.0, 1.5, 2.0 });
        int after = rng.Pick(new[] { 6, 12, 18 });
        yield return new("word.para.leftIndent", marks, () => Multi([$"{b}:para:indentLeft", $"{b}:para:spaceAfter"], $"{o} पैराग्राफ का लेफ्ट इंडेंट (Left Indent) {Check.Num(left)} सेमी करें तथा उसके बाद (Spacing After) {after}pt स्पेस दें।",
            $"Set the left indent of the {oe} paragraph to {Check.Num(left)} cm and the spacing after it to {after} pt.", "word.para.leftIndent", marks,
            ParaCheck(b, "indentLeft", Check.CmToPt(left)), ParaCheck(b, "spaceAfter", after)));
        double spacing = rng.Pick(new[] { 1.5, 2.0 });
        double first = rng.Pick(new[] { 1.0, 1.27 });
        yield return new("word.para.lineSpacing", marks, () => Multi([$"{b}:para:lineSpacing", $"{b}:para:firstLine"], $"{o} पैराग्राफ की लाइन स्पेसिंग (Line Spacing) {Check.Num(spacing)} करें तथा पहली पंक्ति (First Line) का इंडेंट {Check.Num(first)} सेमी करें।",
            $"Set the line spacing of the {oe} paragraph to {Check.Num(spacing)} and give it a first-line indent of {Check.Num(first)} cm.", "word.para.lineSpacing", marks,
            ParaCheck(b, "lineSpacing", spacing), ParaCheck(b, "firstLine", Check.CmToPt(first))));
        double both = rng.Pick(new[] { 1.0, 1.5 });
        yield return new("word.para.rightIndent", marks, () => Multi([$"{b}:para:indentLeft", $"{b}:para:indentRight"], $"{o} पैराग्राफ का लेफ्ट (Left) तथा राइट (Right) दोनों इंडेंट {Check.Num(both)} सेमी करें।",
            $"Set both the left and right indents of the {oe} paragraph to {Check.Num(both)} cm.", "word.para.rightIndent", marks,
            ParaCheck(b, "indentLeft", Check.CmToPt(both)), ParaCheck(b, "indentRight", Check.CmToPt(both))));
        yield return new("word.para.align", marks, () => Multi([$"{b}:para:align", $"{b}:run:bold"], $"{o} पैराग्राफ को सेंटर (Center) एलाइन करें तथा उसे बोल्ड (Bold) करें।", $"Centre-align the {oe} paragraph and make it bold.", "word.para.align", marks,
            ParaCheck(b, "align", "center"), RunCheck(b, "bold", true)));
        int before = rng.Pick(new[] { 6, 12 });
        yield return new("word.para.spacing", marks, () => Multi([$"{b}:para:align", $"{b}:para:spaceBefore"], $"{o} पैराग्राफ को राइट (Right) एलाइन करें तथा उससे पहले (Spacing Before) {before}pt स्पेस दें।",
            $"Right-align the {oe} paragraph and set the spacing before it to {before} pt.", "word.para.spacing", marks,
            ParaCheck(b, "align", "right"), ParaCheck(b, "spaceBefore", before)));
    }

    private IEnumerable<Candidate> ParagraphTripleTasks(int p, double marks)
    {
        string b = Block(p);
        string o = OrdHi[p];
        string oe = OrdEn[p];
        double left = rng.Pick(new[] { 1.0, 1.5, 2.0 });
        double spacing = rng.Pick(new[] { 1.5, 2.0 });
        int after = rng.Pick(new[] { 6, 12, 18 });
        yield return new("word.para.leftIndent", marks, () => Multi([$"{b}:para:indentLeft", $"{b}:para:lineSpacing", $"{b}:para:spaceAfter"],
            $"{o} पैराग्राफ का लेफ्ट इंडेंट (Left Indent) {Check.Num(left)} सेमी तथा लाइन स्पेसिंग {Check.Num(spacing)} करें और उसके बाद (Spacing After) {after}pt स्पेस दें।",
            $"Give the {oe} paragraph a left indent of {Check.Num(left)} cm, line spacing {Check.Num(spacing)} and {after} pt after it.", "word.para.leftIndent", marks,
            ParaCheck(b, "indentLeft", Check.CmToPt(left)), ParaCheck(b, "lineSpacing", spacing), ParaCheck(b, "spaceAfter", after)));
        double first = rng.Pick(new[] { 1.0, 1.27 });
        double right = rng.Pick(new[] { 1.0, 1.5 });
        int before = rng.Pick(new[] { 6, 12 });
        yield return new("word.para.firstLineIndent", marks, () => Multi([$"{b}:para:firstLine", $"{b}:para:indentRight", $"{b}:para:spaceBefore"],
            $"{o} पैराग्राफ की पहली पंक्ति (First Line) का इंडेंट {Check.Num(first)} सेमी तथा राइट इंडेंट (Right Indent) {Check.Num(right)} सेमी करें और उससे पहले (Spacing Before) {before}pt स्पेस दें।",
            $"Give the {oe} paragraph a first-line indent of {Check.Num(first)} cm, a right indent of {Check.Num(right)} cm and {before} pt before it.", "word.para.firstLineIndent", marks,
            ParaCheck(b, "firstLine", Check.CmToPt(first)), ParaCheck(b, "indentRight", Check.CmToPt(right)), ParaCheck(b, "spaceBefore", before)));
        yield return new("word.para.align", marks, () => Multi([$"{b}:para:align", $"{b}:para:lineSpacing", $"{b}:para:spaceAfter"],
            $"{o} पैराग्राफ को सेंटर (Center) एलाइन करें, उसकी लाइन स्पेसिंग {Check.Num(spacing)} करें तथा उसके बाद (Spacing After) {after}pt स्पेस दें।",
            $"Centre the {oe} paragraph, set its line spacing to {Check.Num(spacing)} and the spacing after it to {after} pt.", "word.para.align", marks,
            ParaCheck(b, "align", "center"), ParaCheck(b, "lineSpacing", spacing), ParaCheck(b, "spaceAfter", after)));
        yield return new("word.para.rightIndent", marks, () => Multi([$"{b}:para:indentLeft", $"{b}:para:indentRight", $"{b}:para:lineSpacing"],
            $"{o} पैराग्राफ का लेफ्ट इंडेंट {Check.Num(left)} सेमी, राइट इंडेंट {Check.Num(right)} सेमी तथा लाइन स्पेसिंग {Check.Num(spacing)} करें।",
            $"Give the {oe} paragraph a left indent of {Check.Num(left)} cm, a right indent of {Check.Num(right)} cm and line spacing {Check.Num(spacing)}.", "word.para.rightIndent", marks,
            ParaCheck(b, "indentLeft", Check.CmToPt(left)), ParaCheck(b, "indentRight", Check.CmToPt(right)), ParaCheck(b, "lineSpacing", spacing)));
    }

    private IEnumerable<Candidate> WordTripleTasks(double marks)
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
            yield return new("word.font.color", marks, () => Multi([$"{b}:run:bold", $"{b}:run:italic", $"{b}:run:color"],
                $"{o} पैराग्राफ में शब्द \"{w}\" को बोल्ड तथा इटैलिक करें और उसका फॉन्ट कलर {colour.Hi} ({colour.En}) करें।",
                $"In the {oe} paragraph, make the word \"{w}\" bold, italic and {colour.En}.", "word.font.color", marks,
                RunCheck(b, "bold", true, w), RunCheck(b, "italic", true, w), RunCheck(b, "color", Check.Family(colour.Family), w)));
            var hl = rng.Pick(ColourChoice.Highlight);
            yield return new("word.font.superscript", marks, () => Multi([$"{b}:run:script", $"{b}:run:highlight"],
                $"{o} पैराग्राफ में शब्द \"{w}\" को सुपरस्क्रिप्ट (Superscript) करें तथा {hl.Hi} ({hl.En}) रंग से हाइलाइट करें।",
                $"In the {oe} paragraph, make the word \"{w}\" superscript and highlight it in {hl.En}.", "word.font.superscript", marks,
                RunCheck(b, "superscript", true, w), RunCheck(b, "highlight", Check.Family(hl.Family), w)));
            int size = rng.Pick(new[] { 14, 16 });
            yield return new("word.font.doubleUnderline", marks, () => Multi([$"{b}:run:underline", $"{b}:run:bold", $"{b}:run:fontSize"],
                $"{o} पैराग्राफ में शब्द \"{w}\" पर डबल अंडरलाइन लगाएं, उसे बोल्ड करें तथा उसका फॉन्ट साइज {size}pt करें।",
                $"In the {oe} paragraph, double-underline the word \"{w}\", make it bold and set it to {size} pt.", "word.font.doubleUnderline", marks,
                RunCheck(b, "underline", "double", w), RunCheck(b, "bold", true, w), RunCheck(b, "fontSize", size, w)));
            yield return new("word.font.subscript", marks, () => Multi([$"{b}:run:script", $"{b}:run:color"],
                $"{o} पैराग्राफ में शब्द \"{w}\" को सबस्क्रिप्ट (Subscript) करें तथा उसका फॉन्ट कलर {colour.Hi} ({colour.En}) करें।",
                $"In the {oe} paragraph, make the word \"{w}\" subscript and {colour.En}.", "word.font.subscript", marks,
                RunCheck(b, "subscript", true, w), RunCheck(b, "color", Check.Family(colour.Family), w)));
        }
    }

    private IEnumerable<Candidate> TableComboTasks(double marks)
    {
        yield return new("word.table.align", marks, () => Multi(["t1:table:align", "t1:run:bold"], "तालिका (Table) को पेज के मध्य में सेंटर एलाइन करें तथा उसकी पहली पंक्ति को बोल्ड करें।", "Centre the table on the page and make its first row bold.", "word.table.align", marks,
            TableCheck("align", "center"), RunCheck("t1", "bold", true, rows: [0])));
        int size = rng.Pick(new[] { 11, 13, 14 });
        yield return new("word.table.fontSize", marks, () => Multi(["t1:run:fontSize", "t1:run:italic"], $"पूरी तालिका का फॉन्ट साइज {size}pt करें तथा उसके दूसरे कॉलम को इटैलिक करें।", $"Set the whole table to {size} pt and make its second column italic.", "word.table.fontSize", marks,
            RunCheck("t1", "fontSize", size), RunCheck("t1", "italic", true, cols: [1])));
    }

    private IEnumerable<Candidate> TableBorderComboTasks(double marks)
    {
        var colour = rng.Pick(ColourChoice.Font);
        yield return new("word.table.borders", marks, () => Multi(["t1:table:border"], $"तालिका पर डबल लाइन (Double Line) बॉर्डर लगाएं तथा बॉर्डर का रंग {colour.Hi} ({colour.En}) करें।", $"Apply double-line borders to the table in {colour.En}.", "word.table.borders", marks,
            TableCheck("borderStyle", "double"), TableCheck("borderColor", Check.Family(colour.Family))));
        yield return new("word.table.borders", marks, () => Multi(["t1:table:border"], $"तालिका पर केवल बाहरी बॉर्डर (Outside Borders) रखें तथा उनका रंग {colour.Hi} ({colour.En}) करें।", $"Keep only the outside borders of the table and make them {colour.En}.", "word.table.borders", marks,
            TableCheck("borderScope", "outside"), TableCheck("borderColor", Check.Family(colour.Family))));
    }

    private IEnumerable<Candidate> TableBorderTripleTasks(double marks)
    {
        var colour = rng.Pick(ColourChoice.Font);
        yield return new("word.table.borders", marks, () => Multi(["t1:table:border"], $"तालिका पर केवल बाहरी (Outside) बॉर्डर रखें, उन्हें डबल लाइन (Double Line) का करें तथा उनका रंग {colour.Hi} ({colour.En}) करें।",
            $"Keep only the outside borders of the table, make them double lines and {colour.En}.", "word.table.borders", marks,
            TableCheck("borderScope", "outside"), TableCheck("borderStyle", "double"), TableCheck("borderColor", Check.Family(colour.Family))));
        yield return new("word.table.borders", marks, () => Multi(["t1:table:border", "t1:table:align"], $"तालिका को सेंटर (Center) एलाइन करें, उस पर डबल लाइन (Double Line) बॉर्डर लगाएं तथा बॉर्डर का रंग {colour.Hi} ({colour.En}) करें।",
            $"Centre the table, apply double-line borders and make them {colour.En}.", "word.table.borders", marks,
            TableCheck("align", "center"), TableCheck("borderStyle", "double"), TableCheck("borderColor", Check.Family(colour.Family))));
    }

    private IEnumerable<Candidate> TableFormatComboTasks(double marks)
    {
        var colour = rng.Pick(ColourChoice.Fill);
        int last = material.TableHeader.Count - 1;
        yield return new("word.table.shading", marks, () => Multi(["t1:cell:background", "t1:run:bold"], $"तालिका की पहली पंक्ति पर {colour.Hi} ({colour.En}) शेडिंग (Shading) लगाएं तथा उसे बोल्ड करें।", $"Shade the first row of the table {colour.En} and make it bold.", "word.table.shading", marks,
            CellCheck("background", Check.Family(colour.Family), rows: [0]), RunCheck("t1", "bold", true, rows: [0])));
        yield return new("word.para.align", marks, () => Multi(["t1:para:align", "t1:run:italic"], "तालिका के अंतिम दो कॉलम के सभी डेटा को राइट (Right) एलाइन करें तथा दूसरे कॉलम को इटैलिक करें।", "Right-align the last two columns of the table and make the second column italic.", "word.para.align", marks,
            ParaCheck("t1", "align", "right", cols: [last - 1, last]), RunCheck("t1", "italic", true, cols: [1])));
    }

    private IEnumerable<Candidate> TableFormatTripleTasks(double marks)
    {
        var colour = rng.Pick(ColourChoice.Fill);
        int last = material.TableHeader.Count - 1;
        yield return new("word.table.shading", marks, () => Multi(["t1:cell:background", "t1:para:align", "t1:run:italic"],
            $"तालिका की पहली पंक्ति पर {colour.Hi} ({colour.En}) शेडिंग लगाएं, अंतिम दो कॉलम के डेटा को राइट (Right) एलाइन करें तथा दूसरे कॉलम को इटैलिक करें।",
            $"Shade the first row {colour.En}, right-align the last two columns and make the second column italic.", "word.table.shading", marks,
            CellCheck("background", Check.Family(colour.Family), rows: [0]), ParaCheck("t1", "align", "right", cols: [last - 1, last]), RunCheck("t1", "italic", true, cols: [1])));
        int size = rng.Pick(new[] { 11, 13, 14 });
        yield return new("word.table.fontSize", marks, () => Multi(["t1:run:fontSize", "t1:cell:background", "t1:run:bold"],
            $"पूरी तालिका का फॉन्ट साइज {size}pt करें तथा उसकी पहली पंक्ति पर {colour.Hi} ({colour.En}) शेडिंग लगाकर उसे बोल्ड करें।",
            $"Set the whole table to {size} pt, and shade the first row {colour.En} and make it bold.", "word.table.fontSize", marks,
            RunCheck("t1", "fontSize", size), CellCheck("background", Check.Family(colour.Family), rows: [0]), RunCheck("t1", "bold", true, rows: [0])));
    }

    private GenTask? Multi(string[] keys, string hi, string en, string skill, double marks, params JsonObject[] checks) =>
        conflicts.TryReserve(keys) ? new GenTask(hi, en, marks, skill, Check.Array(checks)) : null;

    private static JsonObject RunCheck(string block, string prop, JsonNode value, string? text = null, int[]? rows = null, int[]? cols = null) =>
        Check.Make("run", null, o => { o["target"] = Check.Target(block, text, rows, cols); o["prop"] = prop; o["value"] = value; });

    private static JsonObject ParaCheck(string block, string prop, JsonNode value, int[]? cols = null) =>
        Check.Make("para", null, o => { o["target"] = Check.Target(block, cols: cols); o["prop"] = prop; o["value"] = value; });

    private static JsonObject CellCheck(string prop, JsonNode value, int[] rows) =>
        Check.Make("cell", null, o => { o["target"] = Check.Target("t1", rows: rows); o["prop"] = prop; o["value"] = value; });

    private static JsonObject TableCheck(string prop, JsonNode value) =>
        Check.Make("table", null, o => { o["target"] = Check.Target("t1"); o["prop"] = prop; o["value"] = value; });

    private static JsonObject PageCheck(string prop, JsonNode value) => Check.Make("page", null, o => { o["prop"] = prop; o["value"] = value; });

    /// <summary>Header, footer and page-number checks.</summary>
    private static JsonObject HeaderCheck(string kind, string prop, JsonNode value) => Check.Make(kind, null, o => { o["prop"] = prop; o["value"] = value; });

    private static JsonObject[] Margins(double topBottom, double leftRight) =>
        [.. new[] { ("marginTop", topBottom), ("marginBottom", topBottom), ("marginLeft", leftRight), ("marginRight", leftRight) }
            .Select(m => Check.Make("page", $"{m.Item1} = {Check.Num(m.Item2)} cm", o => { o["prop"] = m.Item1; o["value"] = Check.CmToPt(m.Item2); }))];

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
