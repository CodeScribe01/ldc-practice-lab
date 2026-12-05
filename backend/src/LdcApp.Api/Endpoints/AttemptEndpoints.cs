using LdcApp.Api.Infrastructure;
using LdcApp.Api.Services;

namespace LdcApp.Api.Endpoints;

public static class TypingEndpoints
{
    public static void MapTypingEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/typing-attempts").RequireAuthorization();
        g.MapPost("/", async (StartTypingRequest req, HttpContext ctx, TypingAttemptService svc) =>
            Results.Ok(await svc.StartAsync(ctx.User.UserId(), req)));
        g.MapGet("/resumable", async (HttpContext ctx, TypingAttemptService svc) =>
            Results.Ok(await svc.ListResumableAsync(ctx.User.UserId())));
        g.MapGet("/{id:guid}", async (Guid id, HttpContext ctx, TypingAttemptService svc) =>
            Results.Ok(await svc.GetAsync(ctx.User.UserId(), id)));
        g.MapPut("/{id:guid}/draft", async (Guid id, SaveTypingDraftRequest req, HttpContext ctx, TypingAttemptService svc) =>
            Results.Ok(await svc.SaveDraftAsync(ctx.User.UserId(), id, req))).RequireRateLimiting("autosave");
        g.MapPost("/{id:guid}/submit", async (Guid id, SubmitTypingRequest req, HttpContext ctx, TypingAttemptService svc) =>
            Results.Ok(await svc.SubmitAsync(ctx.User.UserId(), id, req)));
        g.MapGet("/{id:guid}/result", async (Guid id, HttpContext ctx, TypingAttemptService svc) =>
            Results.Ok(await svc.ResultAsync(ctx.User.UserId(), id)));
    }
}

public static class EfficiencyEndpoints
{
    public static void MapEfficiencyEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/efficiency-attempts").RequireAuthorization();
        g.MapPost("/", async (StartEfficiencyRequest req, HttpContext ctx, EfficiencyAttemptService svc) =>
            Results.Ok(await svc.StartAsync(ctx.User.UserId(), req)));
        g.MapGet("/resumable", async (HttpContext ctx, EfficiencyAttemptService svc) =>
            Results.Ok(await svc.ListResumableAsync(ctx.User.UserId())));
        g.MapGet("/{id:guid}", async (Guid id, HttpContext ctx, EfficiencyAttemptService svc) =>
            Results.Ok(await svc.GetAsync(ctx.User.UserId(), id)));
        g.MapPut("/{id:guid}/draft", async (Guid id, SaveEfficiencyDraftRequest req, HttpContext ctx, EfficiencyAttemptService svc) =>
            Results.Ok(await svc.SaveDraftAsync(ctx.User.UserId(), id, req))).RequireRateLimiting("autosave");
        g.MapPost("/{id:guid}/check", async (Guid id, CheckEfficiencyRequest req, HttpContext ctx, EfficiencyAttemptService svc) =>
            Results.Ok(await svc.CheckAsync(ctx.User.UserId(), id, req))).RequireRateLimiting("autosave");
        g.MapPost("/{id:guid}/submit", async (Guid id, SubmitEfficiencyRequest req, HttpContext ctx, EfficiencyAttemptService svc) =>
            Results.Ok(await svc.SubmitAsync(ctx.User.UserId(), id, req)));
        g.MapGet("/{id:guid}/result", async (Guid id, HttpContext ctx, EfficiencyAttemptService svc) =>
            Results.Ok(await svc.ResultAsync(ctx.User.UserId(), id)));
    }
}

public static class ExamEndpoints
{
    public static void MapExamEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/exam-attempts").RequireAuthorization();
        g.MapPost("/", async (StartExamRequest req, HttpContext ctx, ExamSimulationService svc) =>
            Results.Ok(await svc.StartAsync(ctx.User.UserId(), req)));
        g.MapGet("/", async (HttpContext ctx, ExamSimulationService svc) =>
            Results.Ok(await svc.ListAsync(ctx.User.UserId())));
        g.MapGet("/{id:guid}", async (Guid id, HttpContext ctx, ExamSimulationService svc) =>
            Results.Ok(await svc.GetAsync(ctx.User.UserId(), id)));
        g.MapPost("/{id:guid}/steps/{index:int}/start", async (Guid id, int index, HttpContext ctx, ExamSimulationService svc) =>
            Results.Ok(await svc.StartStepAsync(ctx.User.UserId(), id, index)));
        g.MapPost("/{id:guid}/steps/{index:int}/confirm", async (Guid id, int index, ConfirmStepRequest req, HttpContext ctx, ExamSimulationService svc) =>
            Results.Ok(await svc.ConfirmStepAsync(ctx.User.UserId(), id, index, req))).RequireRateLimiting("auth");
        g.MapGet("/{id:guid}/result", async (Guid id, HttpContext ctx, ExamSimulationService svc) =>
            Results.Ok(await svc.ResultAsync(ctx.User.UserId(), id)));
    }
}

public static class AnalyticsEndpoints
{
    public static void MapAnalyticsEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api").RequireAuthorization();
        g.MapGet("/dashboard", async (HttpContext ctx, AnalyticsService svc) => Results.Ok(await svc.DashboardAsync(ctx.User.UserId())));
        g.MapGet("/analytics/typing", async (string? language, HttpContext ctx, AnalyticsService svc) =>
            Results.Ok(await svc.TypingAsync(ctx.User.UserId(), language is "hi" ? "hi" : "en")));
        g.MapGet("/analytics/efficiency", async (string? application, HttpContext ctx, AnalyticsService svc) =>
            Results.Ok(await svc.EfficiencyAsync(ctx.User.UserId(), application is "excel" ? "excel" : "word")));
        g.MapGet("/analytics/overall", async (HttpContext ctx, AnalyticsService svc) => Results.Ok(await svc.OverallAsync(ctx.User.UserId())));
        g.MapGet("/history", async (string? type, int? page, HttpContext ctx, AnalyticsService svc) =>
            Results.Ok(await svc.HistoryAsync(ctx.User.UserId(), type, Math.Max(1, page ?? 1))));
    }
}
