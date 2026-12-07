using System.Net;
using System.Text.Json.Nodes;

namespace LdcApp.Api.Tests;

/// <summary>Typing, efficiency and examination attempts through the real HTTP API.</summary>
public sealed class AttemptTests(ApiFactory api) : IClassFixture<ApiFactory>
{
    private const string WordSample = "rssb-2026-official-sample-word-hi";
    private const string ExcelSample = "rssb-2026-official-sample-excel-en";

    private static string Key() => Guid.NewGuid().ToString("N");

    private static async Task<JsonNode> StartTypingAsync(TestClient c, string mode, string? passage = "en-beg-01", string? paper = null, string? clientKey = null)
    {
        var r = await c.PostAsync("/api/typing-attempts", new { clientKey = clientKey ?? Key(), passageSlug = passage, paperSlug = paper, mode });
        Assert.Equal(HttpStatusCode.OK, r.Status);
        return r.Json!;
    }

    private static async Task<JsonNode> StartEfficiencyAsync(TestClient c, string paper, string mode = "guided")
    {
        var r = await c.PostAsync("/api/efficiency-attempts", new { clientKey = Key(), paperSlug = paper, mode });
        Assert.Equal(HttpStatusCode.OK, r.Status);
        return r.Json!;
    }

    /// <summary>Full-length (25-mark) Word and Excel model papers generated for the candidate, for the full exam.</summary>
    private static async Task<(string Word, string Excel)> FullLengthEfficiencyPapersAsync(TestClient c)
    {
        var word = await c.PostAsync("/api/model-papers", new { kind = "word", seed = 1 });
        var excel = await c.PostAsync("/api/model-papers", new { kind = "excel", seed = 1 });
        Assert.Equal(HttpStatusCode.OK, word.Status);
        Assert.Equal(HttpStatusCode.OK, excel.Status);
        return (word["slug"].GetValue<string>(), excel["slug"].GetValue<string>());
    }

    private static string FirstWords(JsonNode attempt, int n) =>
        string.Join(' ', attempt["passage"]!["text"]!.GetValue<string>().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Take(n));

    // ---------------------------------------------------------------- ownership

    [Fact]
    public async Task Candidates_cannot_read_or_change_another_candidates_attempts()
    {
        var owner = await api.NewCandidateAsync();
        var other = await api.NewCandidateAsync();

        var typing = await StartTypingAsync(owner, "practice");
        string t = typing["id"]!.GetValue<string>();
        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/typing-attempts/{t}")).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await other.PutAsync($"/api/typing-attempts/{t}/draft", new { text = "x", keystrokes = 1, backspaces = 0, activeSeconds = 1, seq = 99 })).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await other.PostAsync($"/api/typing-attempts/{t}/submit", new { submissionKey = Key(), text = "x", keystrokes = 1, backspaces = 0, activeSeconds = 1 })).Status);
        var submitted = await owner.PostAsync($"/api/typing-attempts/{t}/submit", new { submissionKey = Key(), text = FirstWords(typing, 3), keystrokes = 20, backspaces = 0, activeSeconds = 10 });
        Assert.Equal(HttpStatusCode.OK, submitted.Status);
        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/typing-attempts/{t}/result")).Status);
        Assert.Equal(HttpStatusCode.OK, (await owner.GetAsync($"/api/typing-attempts/{t}/result")).Status);

        var eff = await StartEfficiencyAsync(owner, WordSample);
        string e = eff["id"]!.GetValue<string>();
        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/efficiency-attempts/{e}")).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await other.PostAsync($"/api/efficiency-attempts/{e}/check", new { state = eff["template"]!.DeepClone() })).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/efficiency-attempts/{e}/result")).Status);

        var (ownerWord, ownerExcel) = await FullLengthEfficiencyPapersAsync(owner);
        var exam = await owner.PostAsync("/api/exam-attempts", new { clientKey = Key(), wordPaper = ownerWord, excelPaper = ownerExcel });
        Assert.Equal(HttpStatusCode.OK, exam.Status);
        string x = exam["id"].GetValue<string>();
        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/exam-attempts/{x}")).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await other.PostAsync($"/api/exam-attempts/{x}/steps/0/start")).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/exam-attempts/{x}/result")).Status);

        // Lists and history only show the caller's own attempts.
        var otherHistory = await other.GetAsync("/api/history");
        Assert.Equal(0, otherHistory["total"].GetValue<int>());
        Assert.Empty((await other.GetAsync("/api/exam-attempts")).Json!.AsArray());
        Assert.Empty((await other.GetAsync("/api/typing-attempts/resumable")).Json!.AsArray());
    }

    // ---------------------------------------------------------------- typing

    [Fact]
    public async Task Starting_with_the_same_client_key_returns_the_same_attempt()
    {
        var c = await api.NewCandidateAsync();
        string key = Key();
        var a = await StartTypingAsync(c, "practice", clientKey: key);
        var b = await StartTypingAsync(c, "practice", clientKey: key);
        Assert.Equal(a["id"]!.GetValue<string>(), b["id"]!.GetValue<string>());
        Assert.Null(a["deadlineAt"]);
        Assert.True(a["rules"]!["earlySubmitAllowed"]!.GetValue<bool>());
    }

    [Fact]
    public async Task Drafts_persist_and_stale_saves_are_ignored()
    {
        var c = await api.NewCandidateAsync();
        var a = await StartTypingAsync(c, "practice");
        string id = a["id"]!.GetValue<string>();
        string newer = FirstWords(a, 4);

        var s2 = await c.PutAsync($"/api/typing-attempts/{id}/draft", new { text = newer, keystrokes = 30, backspaces = 1, activeSeconds = 12, seq = 2 });
        Assert.True(s2["accepted"].GetValue<bool>());
        var s1 = await c.PutAsync($"/api/typing-attempts/{id}/draft", new { text = "old", keystrokes = 3, backspaces = 0, activeSeconds = 2, seq = 1 });
        Assert.Equal("Stale save ignored.", s1["reason"].GetValue<string>());

        var reloaded = await c.GetAsync($"/api/typing-attempts/{id}");
        Assert.Equal(newer, reloaded["draftText"].GetValue<string>());
        Assert.Equal(2, reloaded["seq"].GetValue<int>());
        Assert.Equal(30, reloaded["keystrokes"].GetValue<int>());
        Assert.Contains((await c.GetAsync("/api/typing-attempts/resumable")).Json!.AsArray(), x => x!["id"]!.GetValue<string>() == id);
    }

    [Fact]
    public async Task Timed_attempts_refuse_drafts_that_change_committed_words()
    {
        var c = await api.NewCandidateAsync();
        var a = await StartTypingAsync(c, "timed");
        string id = a["id"]!.GetValue<string>();
        Assert.NotNull(a["deadlineAt"]);
        string committed = FirstWords(a, 2) + " ";
        Assert.True((await c.PutAsync($"/api/typing-attempts/{id}/draft", new { text = committed, keystrokes = 10, backspaces = 0, activeSeconds = 5, seq = 1 }))["accepted"].GetValue<bool>());
        var changed = await c.PutAsync($"/api/typing-attempts/{id}/draft", new { text = "zzz " + committed, keystrokes = 14, backspaces = 0, activeSeconds = 6, seq = 2 });
        Assert.False(changed["accepted"].GetValue<bool>());
        Assert.Equal(committed, (await c.GetAsync($"/api/typing-attempts/{id}"))["draftText"].GetValue<string>());
    }

    [Fact]
    public async Task Timed_tests_follow_the_chosen_backspace_setting()
    {
        var c = await api.NewCandidateAsync();
        async Task<JsonNode> Start(string mode, string? backspace)
        {
            var r = await c.PostAsync("/api/typing-attempts", new { clientKey = Key(), passageSlug = "en-beg-01", mode, durationSeconds = 120, backspace });
            Assert.Equal(HttpStatusCode.OK, r.Status);
            return r.Json!;
        }
        async Task<bool> Save(JsonNode a, string text, int seq) =>
            (await c.PutAsync($"/api/typing-attempts/{a["id"]!.GetValue<string>()}/draft", new { text, keystrokes = 40, backspaces = 0, activeSeconds = seq, seq }))["accepted"].GetValue<bool>();

        var word = await Start("timed", null);
        Assert.Equal("word", word["backspace"]!.GetValue<string>());
        Assert.Equal(120, word["durationSeconds"]!.GetValue<int>());

        var free = await Start("timed", "free");
        Assert.Equal("free", free["backspace"]!.GetValue<string>());
        string committed = FirstWords(free, 2) + " ";
        Assert.True(await Save(free, committed, 1));
        Assert.True(await Save(free, "zzz " + committed, 2));

        var off = await Start("timed", "off");
        Assert.True(await Save(off, "Th", 1));
        Assert.False(await Save(off, "T", 2));
        Assert.True(await Save(off, "The", 3));

        // Exam conditions always keep the configured RSSB rule.
        Assert.Equal("word", (await Start("exam", "free"))["backspace"]!.GetValue<string>());
        var bad = await c.PostAsync("/api/typing-attempts", new { clientKey = Key(), passageSlug = "en-beg-01", mode = "timed", backspace = "sometimes" });
        Assert.Equal(HttpStatusCode.BadRequest, bad.Status);
    }

    [Fact]
    public async Task Hindi_tests_keep_the_chosen_keyboard_and_are_marked_as_DevLys_keystrokes()
    {
        var c = await api.NewCandidateAsync();
        async Task<JsonNode> Start(string slug, string mode, string? layout)
        {
            var r = await c.PostAsync("/api/typing-attempts", new { clientKey = Key(), passageSlug = slug, mode, durationSeconds = 120, layout });
            Assert.Equal(HttpStatusCode.OK, r.Status);
            return r.Json!;
        }

        Assert.Equal("devlys", (await Start("hi-beg-01", "timed", null))["layout"]!.GetValue<string>());
        Assert.Equal("krutidev", (await Start("hi-beg-01", "practice", "krutidev"))["layout"]!.GetValue<string>());
        // The examination is always typed in DevLys 010; English has no Hindi layout.
        Assert.Equal("devlys", (await Start("hi-beg-01", "exam", "inscript"))["layout"]!.GetValue<string>());
        Assert.Null((await Start("en-beg-01", "timed", "inscript"))["layout"]);
        var bad = await c.PostAsync("/api/typing-attempts", new { clientKey = Key(), passageSlug = "hi-beg-01", mode = "timed", layout = "phonetic" });
        Assert.Equal(HttpStatusCode.BadRequest, bad.Status);

        // InScript: words arrive as DevLys keystrokes; a word with no DevLys form carries a marker and is never correct.
        var a = await Start("hi-beg-01", "timed", "inscript");
        Assert.Equal("inscript", a["layout"]!.GetValue<string>());
        string[] words = FirstWords(a, 3).Split(' ');
        string text = $"{words[0]} {words[1]}¿ {words[2]}";
        var r = await c.PostAsync($"/api/typing-attempts/{a["id"]!.GetValue<string>()}/submit", new { submissionKey = Key(), text, keystrokes = text.Length, backspaces = 0, activeSeconds = 20 });
        Assert.Equal(HttpStatusCode.OK, r.Status);
        Assert.Equal("inscript", r["layout"]!.GetValue<string>());
        Assert.Equal(2, r["official"]["correctWords"]!.GetValue<int>());
    }

    [Fact]
    public async Task Ranked_passages_are_seeded_as_model_paper_sets()
    {
        var c = await api.NewCandidateAsync();
        foreach (string lang in new[] { "hi", "en" })
        {
            var list = (await c.GetAsync($"/api/papers?kind=typing&language={lang}")).Json!.AsArray();
            foreach (string level in new[] { "medium", "hard", "extreme" })
            {
                var sets = list.Where(p => p!["slug"]!.GetValue<string>().StartsWith($"model-{lang}-{level}-")).ToList();
                Assert.Equal(10, sets.Count);
                foreach (var p in sets)
                {
                    Assert.Equal(level, p!["difficulty"]!.GetValue<string>());
                    Assert.Equal("Model", p["paperType"]!.GetValue<string>());
                    Assert.Equal("ModelPaper", p["authenticity"]!.GetValue<string>());
                    Assert.False(p["isGenerated"]!.GetValue<bool>());
                    Assert.StartsWith("MODEL PAPER", p["title"]!.GetValue<string>());
                    Assert.Equal(lang == "hi" ? 400 : 500, p["wordCount"]!.GetValue<int>());
                }
            }
            // A ranked passage is not also offered as a plain practice paper.
            Assert.DoesNotContain(list, p => p!["slug"]!.GetValue<string>().StartsWith($"practice-{lang}-medium-"));
        }
    }

    [Fact]
    public async Task Passage_list_shows_each_candidate_only_their_own_results()
    {
        var owner = await api.NewCandidateAsync();
        var other = await api.NewCandidateAsync();
        var a = await StartTypingAsync(owner, "practice");
        var r = await owner.PostAsync($"/api/typing-attempts/{a["id"]!.GetValue<string>()}/submit", new { submissionKey = Key(), text = FirstWords(a, 5), keystrokes = 30, backspaces = 0, activeSeconds = 10 });
        Assert.Equal(HttpStatusCode.OK, r.Status);

        JsonNode Find(JsonNode list) => list.AsArray().First(p => p!["slug"]!.GetValue<string>() == "en-beg-01")!;
        var mine = Find((await owner.GetAsync("/api/passages?language=en")).Json!);
        Assert.Equal(1, mine["attempts"]!.GetValue<int>());
        Assert.Equal(100, mine["bestAccuracy"]!.GetValue<double>());
        var theirs = Find((await other.GetAsync("/api/passages?language=en")).Json!);
        Assert.Equal(0, theirs["attempts"]!.GetValue<int>());
        Assert.Null(theirs["bestAccuracy"]);
    }

    [Fact]
    public async Task English_marks_are_correct_words_times_0_05_and_submit_is_idempotent()
    {
        var c = await api.NewCandidateAsync();
        var a = await StartTypingAsync(c, "practice");
        string id = a["id"]!.GetValue<string>();
        string text = FirstWords(a, 10);
        var first = await c.PostAsync($"/api/typing-attempts/{id}/submit", new { submissionKey = "sub-1", text, keystrokes = text.Length, backspaces = 0, activeSeconds = 30 });
        Assert.Equal(HttpStatusCode.OK, first.Status);
        Assert.Equal("submitted", first["status"].GetValue<string>());
        Assert.Equal(10, first["official"]["correctWords"]!.GetValue<int>());
        Assert.Equal(0.5, first["official"]["marks"]!.GetValue<double>(), 6);
        Assert.Equal(25, first["official"]["maxMarks"]!.GetValue<double>(), 6);
        Assert.Equal(9, first["official"]["officialQualifyingMarks"]!.GetValue<double>(), 6);

        // A retried submit (lost response) returns the stored result and does not re-mark different text.
        var retry = await c.PostAsync($"/api/typing-attempts/{id}/submit", new { submissionKey = "sub-1", text = text + " extra words", keystrokes = 999, backspaces = 0, activeSeconds = 30 });
        Assert.Equal(HttpStatusCode.OK, retry.Status);
        Assert.Equal(0.5, retry["official"]["marks"]!.GetValue<double>(), 6);
        Assert.Equal(text, retry["typedText"].GetValue<string>());

        var late = await c.PutAsync($"/api/typing-attempts/{id}/draft", new { text = "changed", keystrokes = 1, backspaces = 0, activeSeconds = 1, seq = 50 });
        Assert.False(late["accepted"].GetValue<bool>());
    }

    [Fact]
    public async Task Paper_list_shows_each_candidate_only_their_own_attempts_and_best_marks()
    {
        const string paper = "practice-en-exam-01";
        var owner = await api.NewCandidateAsync();
        foreach (int words in new[] { 20, 10 })
        {
            var a = await StartTypingAsync(owner, "practice", passage: null, paper: paper);
            string text = FirstWords(a, words);
            var r = await owner.PostAsync($"/api/typing-attempts/{a["id"]!.GetValue<string>()}/submit", new { submissionKey = Key(), text, keystrokes = text.Length, backspaces = 0, activeSeconds = 30 });
            Assert.Equal(HttpStatusCode.OK, r.Status);
        }
        await StartTypingAsync(owner, "practice", passage: null, paper: paper); // unfinished: counts for nothing

        static JsonNode Find(JsonNode list, string slug) => list.AsArray().First(p => p!["slug"]!.GetValue<string>() == slug)!;
        var mine = Find((await owner.GetAsync("/api/papers?kind=typing&language=en")).Json!, paper);
        Assert.Equal(2, mine["attempts"]!.GetValue<int>());
        Assert.Equal(1.0, mine["bestMarks"]!.GetValue<double>(), 6); // 20 correct words × 0.05, the better of the two

        var other = await api.NewCandidateAsync();
        var theirs = Find((await other.GetAsync("/api/papers?kind=typing&language=en")).Json!, paper);
        Assert.Equal(0, theirs["attempts"]!.GetValue<int>());
        Assert.Null(theirs["bestMarks"]);
        Assert.Equal(1.0, (await owner.GetAsync($"/api/papers/{paper}"))["paper"]["bestMarks"]!.GetValue<double>(), 6);
    }

    [Fact]
    public async Task Hindi_marks_use_0_0625_per_correct_word_on_the_devlys_keystroke_text()
    {
        var c = await api.NewCandidateAsync();
        var a = await StartTypingAsync(c, "practice", passage: null, paper: "practice-hi-exam-01");
        Assert.Equal("hi", a["language"]!.GetValue<string>());
        string id = a["id"]!.GetValue<string>();
        string text = FirstWords(a, 16);
        var r = await c.PostAsync($"/api/typing-attempts/{id}/submit", new { submissionKey = Key(), text, keystrokes = text.Length, backspaces = 0, activeSeconds = 60 });
        Assert.Equal(16, r["official"]["correctWords"]!.GetValue<int>());
        Assert.Equal(1.0, r["official"]["marks"]!.GetValue<double>(), 6);
    }

    [Fact]
    public async Task Exam_mode_typing_cannot_be_submitted_early()
    {
        var c = await api.NewCandidateAsync();
        var a = await StartTypingAsync(c, "exam", passage: null, paper: "practice-en-exam-01");
        Assert.Equal(600, a["durationSeconds"]!.GetValue<int>());
        Assert.False(a["rules"]!["earlySubmitAllowed"]!.GetValue<bool>());
        var r = await c.PostAsync($"/api/typing-attempts/{a["id"]!.GetValue<string>()}/submit", new { submissionKey = Key(), text = "a", keystrokes = 1, backspaces = 0, activeSeconds = 1 });
        Assert.Equal(HttpStatusCode.Conflict, r.Status);
    }

    [Fact]
    public async Task Invalid_typing_requests_are_rejected()
    {
        var c = await api.NewCandidateAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsync("/api/typing-attempts", new { clientKey = Key(), passageSlug = "en-beg-01", mode = "turbo" })).Status);
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsync("/api/typing-attempts", new { clientKey = "", passageSlug = "en-beg-01", mode = "practice" })).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await c.PostAsync("/api/typing-attempts", new { clientKey = Key(), passageSlug = "no-such-passage", mode = "practice" })).Status);
        var a = await StartTypingAsync(c, "practice");
        Assert.Equal(HttpStatusCode.Conflict, (await c.GetAsync($"/api/typing-attempts/{a["id"]!.GetValue<string>()}/result")).Status);
    }

    // ---------------------------------------------------------------- efficiency

    private static JsonNode SolvedWordSample(JsonNode template)
    {
        var tpl = template.DeepClone();
        var blocks = tpl["doc"]!["content"]!.AsArray();
        JsonNode Block(string id) => blocks.First(b => b?["attrs"]?["blockId"]?.GetValue<string>() == id)!;
        void AddMark(JsonNode p, Func<JsonObject> mark)
        {
            foreach (var t in p["content"]!.AsArray())
            {
                if (t!["marks"] is not JsonArray marks)
                {
                    marks = [];
                    t["marks"] = marks;
                }
                marks.Add(mark());
            }
        }
        AddMark(Block("p1"), () => new JsonObject { ["type"] = "underline", ["attrs"] = new JsonObject { ["style"] = "single" } });
        Block("p1")["attrs"]!["align"] = "center";
        AddMark(Block("p3"), () => new JsonObject { ["type"] = "italic" });
        AddMark(Block("p4"), () => new JsonObject { ["type"] = "bold" });
        AddMark(Block("p2"), () => new JsonObject { ["type"] = "textStyle", ["attrs"] = new JsonObject { ["fontSize"] = 13 } });
        return tpl;
    }

    [Fact]
    public async Task Official_word_sample_done_correctly_scores_full_marks()
    {
        var c = await api.NewCandidateAsync();
        var a = await StartEfficiencyAsync(c, WordSample);
        string id = a["id"]!.GetValue<string>();
        var state = SolvedWordSample(a["template"]!);

        var check = await c.PostAsync($"/api/efficiency-attempts/{id}/check", new { state });
        Assert.Equal(HttpStatusCode.OK, check.Status);

        var r = await c.PostAsync($"/api/efficiency-attempts/{id}/submit", new { submissionKey = Key(), state, events = Array.Empty<object>(), activeSeconds = 120 });
        Assert.Equal(HttpStatusCode.OK, r.Status);
        Assert.Equal(r["maxMarks"].GetValue<double>(), r["marks"].GetValue<double>(), 6);
        Assert.All(r["tasks"].AsArray(), t => Assert.Equal("correct", t!["outcome"]!.GetValue<string>()));
        Assert.True(r["qualified"].GetValue<bool>());
    }

    [Fact]
    public async Task Unrequested_formatting_voids_the_tasks_of_that_paragraph()
    {
        var c = await api.NewCandidateAsync();
        var a = await StartEfficiencyAsync(c, WordSample);
        var state = SolvedWordSample(a["template"]!);
        var p2 = state["doc"]!["content"]!.AsArray().First(b => b?["attrs"]?["blockId"]?.GetValue<string>() == "p2")!;
        p2["content"]![0]!["marks"]!.AsArray().Add(new JsonObject { ["type"] = "bold" });
        var r = await c.PostAsync($"/api/efficiency-attempts/{a["id"]!.GetValue<string>()}/submit", new { submissionKey = Key(), state, activeSeconds = 90 });
        Assert.Equal(HttpStatusCode.OK, r.Status);
        Assert.Contains(r["tasks"].AsArray(), t => t!["outcome"]!.GetValue<string>() == "voided");
        Assert.True(r["marks"].GetValue<double>() < r["maxMarks"].GetValue<double>());
    }

    [Fact]
    public async Task Excel_totals_typed_as_values_earn_no_formula_marks()
    {
        var c = await api.NewCandidateAsync();

        var withFormulas = await StartEfficiencyAsync(c, ExcelSample);
        var good = withFormulas["template"]!.DeepClone();
        var cells = good["sheets"]![0]!["cells"]!.AsObject();
        for (int r = 2; r <= 7; r++)
        {
            cells[$"E{r}"] = new JsonObject { ["f"] = $"=SUM(C{r}:D{r})" };
        }
        void Style(string addr, JsonObject s)
        {
            var cell = cells[addr]?.DeepClone() as JsonObject ?? [];
            cell["s"] = s;
            cells[addr] = cell;
        }
        foreach (char col in "ABCDE")
        {
            Style($"{col}1", new JsonObject { ["underline"] = "single" });
            Style($"{col}3", new JsonObject { ["bold"] = true });
        }
        Style("A5", new JsonObject { ["underline"] = "single" });
        var full = await c.PostAsync($"/api/efficiency-attempts/{withFormulas["id"]!.GetValue<string>()}/submit", new { submissionKey = Key(), state = good, activeSeconds = 100 });
        Assert.Equal(HttpStatusCode.OK, full.Status);
        Assert.Equal(full["maxMarks"].GetValue<double>(), full["marks"].GetValue<double>(), 6);

        var typed = await StartEfficiencyAsync(c, ExcelSample);
        var bad = typed["template"]!.DeepClone();
        var cells2 = bad["sheets"]![0]!["cells"]!.AsObject();
        // The same totals the formulas would show, typed in as numbers.
        var totals = full["state"]["sheets"]![0]!["cells"]!;
        for (int r = 2; r <= 7; r++)
        {
            double c1 = cells2[$"C{r}"]!["v"]!.GetValue<double>(), d1 = cells2[$"D{r}"]!["v"]!.GetValue<double>();
            cells2[$"E{r}"] = new JsonObject { ["v"] = c1 + d1 };
        }
        Assert.NotNull(totals);
        var typedResult = await c.PostAsync($"/api/efficiency-attempts/{typed["id"]!.GetValue<string>()}/submit", new { submissionKey = Key(), state = bad, activeSeconds = 60 });
        var formulaTask = typedResult["tasks"].AsArray().First()!;
        Assert.Equal(0, formulaTask["marksAwarded"]!.GetValue<double>(), 6);
        Assert.NotEqual("correct", formulaTask["outcome"]!.GetValue<string>());
    }

    [Fact]
    public async Task Exam_mode_efficiency_hides_feedback_and_blocks_early_submission()
    {
        var c = await api.NewCandidateAsync();
        var a = await StartEfficiencyAsync(c, ExcelSample, "exam");
        string id = a["id"]!.GetValue<string>();
        Assert.NotNull(a["deadlineAt"]);
        Assert.Equal(HttpStatusCode.Forbidden, (await c.PostAsync($"/api/efficiency-attempts/{id}/check", new { state = a["template"]!.DeepClone() })).Status);
        Assert.Equal(HttpStatusCode.Conflict, (await c.PostAsync($"/api/efficiency-attempts/{id}/submit", new { submissionKey = Key(), state = a["template"]!.DeepClone(), activeSeconds = 5 })).Status);

        // Autosaved work survives a reload.
        var state = a["template"]!.DeepClone();
        state["sheets"]![0]!["cells"]!["E2"] = new JsonObject { ["f"] = "=SUM(C2:D2)" };
        var saved = await c.PutAsync($"/api/efficiency-attempts/{id}/draft", new { state, events = new[] { new { t = 1, kind = "edit" } }, activeSeconds = 10, seq = 1 });
        Assert.True(saved["accepted"].GetValue<bool>());
        var reloaded = await c.GetAsync($"/api/efficiency-attempts/{id}");
        Assert.Equal("=SUM(C2:D2)", reloaded["state"]["sheets"]![0]!["cells"]!["E2"]!["f"]!.GetValue<string>());
    }

    // ---------------------------------------------------------------- examination simulation

    [Fact]
    public async Task Exam_simulation_runs_papers_in_the_official_order()
    {
        var c = await api.NewCandidateAsync();
        var (word, excel) = await FullLengthEfficiencyPapersAsync(c);
        string key = Key();
        var exam = await c.PostAsync("/api/exam-attempts", new { clientKey = key, hindiTypingPaper = "practice-hi-exam-01", englishTypingPaper = "practice-en-exam-01", wordPaper = word, excelPaper = excel });
        Assert.Equal(HttpStatusCode.OK, exam.Status);
        string id = exam["id"].GetValue<string>();
        var steps = exam["steps"].AsArray();
        Assert.Equal(4, steps.Count);
        Assert.Equal(new[] { 1, 2, 3, 4 }, steps.Select(s => s!["paperNumber"]!.GetValue<int>()));
        Assert.Equal("practice-hi-exam-01", steps[0]!["paperSlug"]!.GetValue<string>());

        var again = await c.PostAsync("/api/exam-attempts", new { clientKey = key });
        Assert.Equal(id, again["id"].GetValue<string>());

        Assert.Equal(HttpStatusCode.Conflict, (await c.PostAsync($"/api/exam-attempts/{id}/steps/1/start")).Status);
        var step0 = await c.PostAsync($"/api/exam-attempts/{id}/steps/0/start");
        Assert.Equal(HttpStatusCode.OK, step0.Status);
        string typingId = step0["attemptId"].GetValue<string>();
        var startedAgain = await c.PostAsync($"/api/exam-attempts/{id}/steps/0/start");
        Assert.Equal(typingId, startedAgain["attemptId"].GetValue<string>());

        var typing = await c.GetAsync($"/api/typing-attempts/{typingId}");
        Assert.Equal("exam", typing["mode"].GetValue<string>());
        Assert.Equal(id, typing["examAttemptId"].GetValue<string>());
        Assert.Equal("hi", typing["language"].GetValue<string>());

        Assert.Equal(HttpStatusCode.Conflict, (await c.PostAsync($"/api/exam-attempts/{id}/steps/0/confirm", new { password = c.Password })).Status);
        var list = (await c.GetAsync("/api/exam-attempts")).Json!.AsArray();
        Assert.Single(list);

        var result = await c.GetAsync($"/api/exam-attempts/{id}/result");
        Assert.Equal(100, result["maxTotal"].GetValue<double>());
        Assert.All(result["rows"]!.AsArray(), r => Assert.Equal(25, r!["maxMarks"]!.GetValue<double>()));
    }

    [Fact]
    public async Task Exam_simulation_uses_full_length_papers_only()
    {
        var c = await api.NewCandidateAsync();
        // The 5-mark official samples are practised on their own; in the full exam they would leave the total below 100.
        var sample = await c.PostAsync("/api/exam-attempts", new { clientKey = Key(), wordPaper = WordSample });
        Assert.Equal(HttpStatusCode.NotFound, sample.Status);
        Assert.Contains("full-length", sample["message"].GetValue<string>());

        // With no full-length Word paper available, the exam cannot be put together (instead of falling back to a sample).
        var none = await c.PostAsync("/api/exam-attempts", new { clientKey = Key() });
        Assert.Equal(HttpStatusCode.Conflict, none.Status);

        var (word, excel) = await FullLengthEfficiencyPapersAsync(c);
        var exam = await c.PostAsync("/api/exam-attempts", new { clientKey = Key() });
        Assert.Equal(HttpStatusCode.OK, exam.Status);
        var slugs = exam["steps"].AsArray().Select(s => s!["paperSlug"]!.GetValue<string>()).ToList();
        Assert.Equal(word, slugs[2]);
        Assert.Equal(excel, slugs[3]);
        Assert.DoesNotContain(slugs, s => s.StartsWith("rssb-", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Analytics_start_empty_and_count_only_real_attempts()
    {
        var c = await api.NewCandidateAsync();
        var empty = await c.GetAsync("/api/analytics/overall");
        Assert.Equal(HttpStatusCode.OK, empty.Status);
        var before = await c.GetAsync("/api/history");
        Assert.Equal(0, before["total"].GetValue<int>());

        var a = await StartTypingAsync(c, "practice");
        await c.PostAsync($"/api/typing-attempts/{a["id"]!.GetValue<string>()}/submit", new { submissionKey = Key(), text = FirstWords(a, 5), keystrokes = 30, backspaces = 0, activeSeconds = 20 });
        var after = await c.GetAsync("/api/history");
        Assert.Equal(1, after["total"].GetValue<int>());
        var typing = await c.GetAsync("/api/analytics/typing?language=en");
        Assert.Equal(HttpStatusCode.OK, typing.Status);
    }

    [Fact]
    public async Task Paper_status_counts_only_full_length_attempts_under_exam_conditions()
    {
        var c = await api.NewCandidateAsync();
        // A 5-mark official sample in guided mode is practice: it must not become the Word paper's "latest marks / 25".
        var a = await StartEfficiencyAsync(c, WordSample);
        var r = await c.PostAsync($"/api/efficiency-attempts/{a["id"]!.GetValue<string>()}/submit", new { submissionKey = Key(), state = SolvedWordSample(a["template"]!), activeSeconds = 60 });
        Assert.Equal(HttpStatusCode.OK, r.Status);

        var dash = await c.GetAsync("/api/dashboard");
        var word = dash["papers"].AsArray().First(p => p!["number"]!.GetValue<int>() == 3)!;
        Assert.Equal(0, word["attempts"]!.GetValue<int>());
        Assert.Null(word["latestMarks"]);
        Assert.Equal(25, word["maxMarks"]!.GetValue<double>(), 6);
        // It still counts as practice activity today.
        Assert.Equal(1, dash["totalPracticeSessions"].GetValue<int>());
        Assert.DoesNotContain(dash["recommendations"].AsArray(), x => x!["title"]!.GetValue<string>().Contains('\''));
    }
}
