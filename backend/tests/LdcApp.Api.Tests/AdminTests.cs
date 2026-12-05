using System.Net;
using System.Text.Json.Nodes;

namespace LdcApp.Api.Tests;

public sealed class AdminTests(ApiFactory api) : IClassFixture<ApiFactory>
{
    private static JsonObject TypingPaper(string slug) => new()
    {
        ["slug"] = slug,
        ["title"] = "Admin test paper",
        ["kind"] = "typing",
        ["paperNumber"] = 2,
        ["language"] = "en",
        ["application"] = "none",
        ["paperType"] = "Practice",
        ["authenticity"] = "PracticeExercise",
        ["published"] = false,
        ["passage"] = new JsonObject { ["slug"] = slug + "-passage", ["title"] = "T", ["text"] = "One two three four." },
    };

    [Fact]
    public async Task Import_refuses_to_label_unverified_papers_as_previous_year()
    {
        var admin = await api.AdminAsync();
        var paper = TypingPaper("admin-prev-year");
        paper["paperType"] = "PreviousYear";
        paper["authenticity"] = "ModelPaper";
        var r = await admin.PostAsync("/api/admin/papers/validate", paper);
        Assert.Equal(HttpStatusCode.OK, r.Status);
        Assert.Contains(r["errors"].AsArray(), e => e!.GetValue<string>().Contains("previous-year paper must be an official original or a verified transcription"));

        paper["authenticity"] = "VerifiedTranscription";
        var noSource = await admin.PostAsync("/api/admin/papers/validate", paper);
        Assert.Contains(noSource["errors"].AsArray(), e => e!.GetValue<string>().Contains("must cite a source"));
    }

    [Fact]
    public async Task Import_validates_durations_and_dev_lys_text()
    {
        var admin = await api.AdminAsync();
        var paper = TypingPaper("admin-duration");
        paper["durationSeconds"] = 5;
        Assert.Contains((await admin.PostAsync("/api/admin/papers/validate", paper))["errors"].AsArray(), e => e!.GetValue<string>().StartsWith("durationSeconds"));
        paper["durationSeconds"] = 300;
        var shortPaper = await admin.PostAsync("/api/admin/papers/validate", paper);
        Assert.Empty(shortPaper["errors"].AsArray());
        Assert.Contains(shortPaper["warnings"].AsArray(), w => w!.GetValue<string>().Contains("10 minutes"));

        var hindi = TypingPaper("admin-hindi-unicode");
        hindi["paperNumber"] = 1;
        hindi["language"] = "hi";
        hindi["passage"]!["text"] = "केवल";
        Assert.Contains((await admin.PostAsync("/api/admin/papers/validate", hindi))["errors"].AsArray(), e => e!.GetValue<string>().Contains("DevLys 010 keystrokes"));
    }

    [Fact]
    public async Task Unpublished_papers_are_hidden_from_candidates_until_published()
    {
        var admin = await api.AdminAsync();
        var import = await admin.PostAsync("/api/admin/papers/import", TypingPaper("admin-unpublished"));
        Assert.True(import.Json!.AsArray()[0]!["imported"]!.GetValue<bool>());

        var cand = await api.NewCandidateAsync();
        Assert.Equal(HttpStatusCode.NotFound, (await cand.GetAsync("/api/papers/admin-unpublished")).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await cand.PostAsync("/api/typing-attempts", new { clientKey = Guid.NewGuid().ToString("N"), paperSlug = "admin-unpublished", mode = "practice" })).Status);

        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsync("/api/admin/papers/admin-unpublished/publish", new { value = true })).Status);
        Assert.Equal(HttpStatusCode.OK, (await cand.GetAsync("/api/papers/admin-unpublished")).Status);
    }
}
