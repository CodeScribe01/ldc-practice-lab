using System.Globalization;
using System.Text;
using System.Text.Json.Nodes;

namespace LdcApp.Core.Efficiency.Word;

/// <summary>
/// Structured representation of the Word-simulator document. The stored JSON is
/// <c>{ "settings": {...}, "doc": &lt;ProseMirror document JSON&gt; }</c> produced by the frontend editor
/// (frontend/src/features/word/schema). Units: points for sizes, indents, spacing and margins.
/// </summary>
public sealed class WordDocument
{
    public PageSettings Page { get; init; } = new();
    public HeaderFooter Header { get; init; } = new();
    public HeaderFooter Footer { get; init; } = new();
    public PageNumberSettings? PageNumber { get; init; }
    public double DefaultFontSize { get; init; } = 12;
    public string DefaultFontFamily { get; init; } = "Mangal";
    public List<WordBlock> Blocks { get; init; } = [];

    public IEnumerable<ParagraphBlock> AllParagraphs()
    {
        foreach (var block in Blocks)
        {
            if (block is ParagraphBlock p)
            {
                yield return p;
            }
            else if (block is TableBlock t)
            {
                foreach (var row in t.Rows)
                {
                    foreach (var cell in row)
                    {
                        foreach (var cp in cell.Paragraphs)
                        {
                            yield return cp;
                        }
                    }
                }
            }
        }
    }

    public static WordDocument Parse(string json) => Parse(JsonNode.Parse(json) ?? throw new FormatException("Empty document JSON."));

    public static WordDocument Parse(JsonNode root)
    {
        var settings = root["settings"] as JsonObject ?? [];
        var page = settings["page"] as JsonObject ?? [];
        var margins = page["margins"] as JsonObject ?? [];
        var border = page["border"] as JsonObject;
        var defaults = settings["defaults"] as JsonObject ?? [];

        var doc = new WordDocument
        {
            Page = new PageSettings
            {
                Size = Str(page, "size") ?? "A4",
                Orientation = Str(page, "orientation") ?? "portrait",
                MarginTop = Num(margins, "top") ?? 72,
                MarginBottom = Num(margins, "bottom") ?? 72,
                MarginLeft = Num(margins, "left") ?? 72,
                MarginRight = Num(margins, "right") ?? 72,
                Color = Str(page, "color"),
                BorderStyle = border is null ? null : Str(border, "style") ?? "single",
                BorderColor = border is null ? null : Str(border, "color") ?? "#000000",
                BorderWidth = border is null ? null : Num(border, "width") ?? 0.5,
            },
            Header = ParseHeaderFooter(settings["header"] as JsonObject),
            Footer = ParseHeaderFooter(settings["footer"] as JsonObject),
            PageNumber = settings["pageNumber"] is JsonObject pn
                ? new PageNumberSettings(Str(pn, "position") ?? "footer", Str(pn, "align") ?? "center")
                : null,
            DefaultFontSize = Num(defaults, "fontSize") ?? 12,
            DefaultFontFamily = Str(defaults, "fontFamily") ?? "Mangal",
        };

        var content = root["doc"]?["content"] as JsonArray ?? [];
        int autoId = 0;
        foreach (var node in content)
        {
            if (node is not JsonObject obj)
            {
                continue;
            }
            string? type = Str(obj, "type");
            if (type == "paragraph")
            {
                var p = ParseParagraph(obj);
                doc.Blocks.Add(p);
            }
            else if (type == "table")
            {
                doc.Blocks.Add(ParseTable(obj));
            }
            else
            {
                doc.Blocks.Add(new ParagraphBlock { BlockId = $"__unknown{autoId++}", Runs = [new TextRun(Str(obj, "type") ?? "?", new RunProps())] });
            }
        }
        return doc;
    }

    private static HeaderFooter ParseHeaderFooter(JsonObject? obj) => obj is null
        ? new HeaderFooter()
        : new HeaderFooter { Text = Str(obj, "text") ?? "", Align = Str(obj, "align") ?? "left" };

    internal static ParagraphBlock ParseParagraph(JsonObject obj)
    {
        var attrs = obj["attrs"] as JsonObject ?? [];
        var paragraph = new ParagraphBlock
        {
            BlockId = Str(attrs, "blockId"),
            Props = new ParaProps
            {
                Align = Str(attrs, "align") ?? Str(attrs, "textAlign") ?? "left",
                IndentLeft = Num(attrs, "indentLeft") ?? 0,
                IndentRight = Num(attrs, "indentRight") ?? 0,
                FirstLine = Num(attrs, "firstLine") ?? 0,
                LineSpacing = Num(attrs, "lineSpacing") ?? 1,
                SpaceBefore = Num(attrs, "spaceBefore") ?? 0,
                SpaceAfter = Num(attrs, "spaceAfter") ?? 0,
                Shading = Str(attrs, "shading"),
            },
        };
        foreach (var child in obj["content"] as JsonArray ?? [])
        {
            if (child is not JsonObject c)
            {
                continue;
            }
            string? type = Str(c, "type");
            if (type == "text")
            {
                paragraph.Runs.Add(new TextRun((Str(c, "text") ?? "").Replace(' ', ' '), ParseMarks(c["marks"] as JsonArray)));
            }
            else if (type == "hardBreak")
            {
                paragraph.Runs.Add(new TextRun("\n", new RunProps()));
            }
        }
        return paragraph;
    }

    private static TableBlock ParseTable(JsonObject obj)
    {
        var attrs = obj["attrs"] as JsonObject ?? [];
        var table = new TableBlock
        {
            BlockId = Str(attrs, "blockId"),
            Props = new TableProps
            {
                Align = Str(attrs, "align") ?? "left",
                BorderStyle = Str(attrs, "borderStyle") ?? "single",
                BorderScope = Str(attrs, "borderScope") ?? "all",
                BorderColor = Str(attrs, "borderColor") ?? "#000000",
            },
        };
        foreach (var rowNode in obj["content"] as JsonArray ?? [])
        {
            if (rowNode is not JsonObject row)
            {
                continue;
            }
            var cells = new List<TableCellData>();
            foreach (var cellNode in row["content"] as JsonArray ?? [])
            {
                if (cellNode is not JsonObject cell)
                {
                    continue;
                }
                var cattrs = cell["attrs"] as JsonObject ?? [];
                var data = new TableCellData
                {
                    Background = Str(cattrs, "background"),
                    VAlign = Str(cattrs, "vAlign") ?? "top",
                };
                foreach (var pNode in cell["content"] as JsonArray ?? [])
                {
                    if (pNode is JsonObject p && Str(p, "type") == "paragraph")
                    {
                        data.Paragraphs.Add(ParseParagraph(p));
                    }
                }
                cells.Add(data);
            }
            table.Rows.Add(cells);
        }
        return table;
    }

    private static RunProps ParseMarks(JsonArray? marks)
    {
        var props = new RunProps();
        if (marks is null)
        {
            return props;
        }
        foreach (var m in marks)
        {
            if (m is not JsonObject mark)
            {
                continue;
            }
            var attrs = mark["attrs"] as JsonObject ?? [];
            switch (Str(mark, "type"))
            {
                case "bold":
                    props = props with { Bold = true };
                    break;
                case "italic":
                    props = props with { Italic = true };
                    break;
                case "underline":
                    props = props with { Underline = Str(attrs, "style") ?? "single" };
                    break;
                case "strike":
                    props = props with { Strike = Str(attrs, "style") ?? "single" };
                    break;
                case "subscript":
                    props = props with { Subscript = true };
                    break;
                case "superscript":
                    props = props with { Superscript = true };
                    break;
                case "shadow":
                    props = props with { Shadow = true };
                    break;
                case "highlight":
                    props = props with { Highlight = Str(attrs, "color") ?? "#FFFF00" };
                    break;
                case "textStyle":
                    props = props with
                    {
                        FontSize = Num(attrs, "fontSize") ?? props.FontSize,
                        Color = Str(attrs, "color") ?? props.Color,
                        FontFamily = Str(attrs, "fontFamily") ?? props.FontFamily,
                    };
                    break;
            }
        }
        return props;
    }

    internal static string? Str(JsonObject obj, string key) =>
        obj.TryGetPropertyValue(key, out var v) && v is JsonValue jv && jv.TryGetValue<string>(out var s) ? s : null;

    internal static double? Num(JsonObject obj, string key)
    {
        if (!obj.TryGetPropertyValue(key, out var v) || v is not JsonValue jv)
        {
            return null;
        }
        if (jv.TryGetValue<double>(out double d))
        {
            return d;
        }
        if (jv.TryGetValue<string>(out string? s) && double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out double p))
        {
            return p;
        }
        return null;
    }
}

public sealed class PageSettings
{
    public string Size { get; init; } = "A4";
    public string Orientation { get; init; } = "portrait";
    public double MarginTop { get; init; } = 72;
    public double MarginBottom { get; init; } = 72;
    public double MarginLeft { get; init; } = 72;
    public double MarginRight { get; init; } = 72;
    public string? Color { get; init; }
    public string? BorderStyle { get; init; }
    public string? BorderColor { get; init; }
    public double? BorderWidth { get; init; }
}

public sealed class HeaderFooter
{
    public string Text { get; init; } = "";
    public string Align { get; init; } = "left";
}

public sealed record PageNumberSettings(string Position, string Align);

public abstract class WordBlock
{
    public string? BlockId { get; init; }
}

public sealed class ParagraphBlock : WordBlock
{
    public ParaProps Props { get; init; } = new();
    public List<TextRun> Runs { get; init; } = [];

    public string Text
    {
        get
        {
            var sb = new StringBuilder();
            foreach (var run in Runs)
            {
                sb.Append(run.Text);
            }
            return sb.ToString();
        }
    }

    /// <summary>Character-level formatting, one entry per character of <see cref="Text"/>.</summary>
    public List<RunProps> CharProps()
    {
        var list = new List<RunProps>();
        foreach (var run in Runs)
        {
            for (int i = 0; i < run.Text.Length; i++)
            {
                list.Add(run.Props);
            }
        }
        return list;
    }
}

public sealed class TableBlock : WordBlock
{
    public TableProps Props { get; init; } = new();
    public List<List<TableCellData>> Rows { get; init; } = [];
}

public sealed class TableCellData
{
    public string? Background { get; init; }
    public string VAlign { get; init; } = "top";
    public List<ParagraphBlock> Paragraphs { get; init; } = [];

    public string Text => string.Join("\n", Paragraphs.Select(p => p.Text));
}

public sealed record TableProps
{
    public string Align { get; init; } = "left";
    public string BorderStyle { get; init; } = "single";
    public string BorderScope { get; init; } = "all";
    public string BorderColor { get; init; } = "#000000";
}

public sealed record ParaProps
{
    public string Align { get; init; } = "left";
    public double IndentLeft { get; init; }
    public double IndentRight { get; init; }
    public double FirstLine { get; init; }
    public double LineSpacing { get; init; } = 1;
    public double SpaceBefore { get; init; }
    public double SpaceAfter { get; init; }
    public string? Shading { get; init; }
}

public sealed record TextRun(string Text, RunProps Props);

public sealed record RunProps
{
    public bool Bold { get; init; }
    public bool Italic { get; init; }
    public string Underline { get; init; } = "none";
    public string Strike { get; init; } = "none";
    public bool Subscript { get; init; }
    public bool Superscript { get; init; }
    public bool Shadow { get; init; }
    public string? Highlight { get; init; }
    public double? FontSize { get; init; }
    public string? Color { get; init; }
    public string? FontFamily { get; init; }
}
