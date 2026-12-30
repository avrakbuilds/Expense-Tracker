using System.Net;
using ExpenseTracker.Api.Data;
using ExpenseTracker.Api.Features;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace ExpenseTracker.Tests;

[Collection("api")]
public class ProfileTests(ApiFixture api)
{
    [Fact]
    public async Task Username_can_be_changed_unless_it_is_taken()
    {
        var (user, other) = (await api.NewUser(), await api.NewUser());
        Task<HttpResponseMessage> Change(string username) => user.Send(HttpMethod.Put, "/api/profile/username", new { username });

        Assert.Equal(HttpStatusCode.BadRequest, (await Change(other.Username)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Change(other.Email)).StatusCode);
        Assert.Equal(user.Username, (await user.Get<UserResponse>("/api/auth/me")).Username);

        var next = $"{Guid.NewGuid():N}"[..20];
        Assert.Equal(HttpStatusCode.NoContent, (await Change(next)).StatusCode);
        Assert.Equal(next, (await user.Get<UserResponse>("/api/auth/me")).Username);
        Assert.Equal(HttpStatusCode.OK, (await Login(api.Anonymous(), next, ApiFixture.Password)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(api.Anonymous(), user.Username, ApiFixture.Password)).StatusCode);
    }

    [Fact]
    public async Task Default_currency_is_saved_checked_and_cleared()
    {
        var (user, other) = (await api.NewUser(), await api.NewUser());
        Assert.Equal(HttpStatusCode.NoContent, (await user.Send(HttpMethod.Put, "/api/profile/currency", new { currency = "INR" })).StatusCode);
        Assert.Equal("INR", (await user.Get<UserResponse>("/api/auth/me")).DefaultCurrency);
        Assert.Null((await other.Get<UserResponse>("/api/auth/me")).DefaultCurrency);

        Assert.Equal(HttpStatusCode.BadRequest, (await user.Send(HttpMethod.Put, "/api/profile/currency", new { currency = "XYZ" })).StatusCode);
        await user.Send(HttpMethod.Put, "/api/profile/currency", new { currency = (string?)null });
        Assert.Null((await user.Get<UserResponse>("/api/auth/me")).DefaultCurrency);
    }

    [Fact]
    public async Task Changing_the_password_needs_the_current_one_and_keeps_this_session()
    {
        var user = await api.NewUser();
        Task<HttpResponseMessage> Change(string current, string next) =>
            user.Send(HttpMethod.Post, "/api/profile/password", new { currentPassword = current, newPassword = next });

        Assert.Equal(HttpStatusCode.BadRequest, (await Change("not my password", "a brand new secret")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Change(ApiFixture.Password, "short")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Change(ApiFixture.Password, "a brand new secret")).StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await user.Http.GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(api.Anonymous(), user.Email, ApiFixture.Password)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Login(api.Anonymous(), user.Email, "a brand new secret")).StatusCode);
    }

    [Theory]
    [InlineData("logout-everywhere", null)]
    [InlineData("password", "a brand new secret")]
    public async Task Other_sessions_end(string action, string? newPassword)
    {
        // Checks the cookie on every request, instead of once a minute, so the test need not wait.
        await using var strict = api.WithWebHostBuilder(b => b.ConfigureServices(s =>
            s.PostConfigure<SecurityStampValidatorOptions>(o => o.ValidationInterval = TimeSpan.Zero)));
        ApiClient Client() => new(strict.CreateClient(new() { BaseAddress = new("https://localhost") }));

        var email = (await api.NewUser()).Email;
        var (here, elsewhere) = (Client(), Client());
        await Login(here, email, ApiFixture.Password);
        await Login(elsewhere, email, ApiFixture.Password);
        Assert.Equal(HttpStatusCode.OK, (await elsewhere.Http.GetAsync("/api/auth/me")).StatusCode);

        var response = await here.Send(HttpMethod.Post, $"/api/profile/{action}",
            newPassword is null ? null : new { currentPassword = ApiFixture.Password, newPassword });

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await elsewhere.Http.GetAsync("/api/auth/me")).StatusCode);
    }

    [Fact]
    public async Task Deleting_the_account_removes_its_data_and_nobody_elses()
    {
        var (user, other) = (await api.NewUser(), await api.NewUser());
        foreach (var u in new[] { user, other })
        {
            await u.AddExpense();
            await u.Send(HttpMethod.Post, "/api/budgets",
                new { categoryId = await u.CategoryId(), month = "2026-12-01", currency = "USD", amount = 100 });
        }

        Assert.Equal(HttpStatusCode.BadRequest,
            (await user.Send(HttpMethod.Post, "/api/profile/delete", new { password = "not my password" })).StatusCode);
        Assert.Equal(1, (await user.Get<PagedResponse<ExpenseResponse>>("/api/expenses")).Total);

        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var id = await db.Users.Where(u => u.Email == user.Email).Select(u => u.Id).SingleAsync();
        Assert.Equal(HttpStatusCode.NoContent,
            (await user.Send(HttpMethod.Post, "/api/profile/delete", new { ApiFixture.Password })).StatusCode);

        Assert.False(await db.Users.AnyAsync(u => u.Id == id));
        Assert.False(await db.Expenses.IgnoreQueryFilters().AnyAsync(e => e.UserId == id));
        Assert.False(await db.Categories.IgnoreQueryFilters().AnyAsync(c => c.UserId == id));
        Assert.False(await db.Budgets.IgnoreQueryFilters().AnyAsync(b => b.UserId == id));
        Assert.Equal(HttpStatusCode.Unauthorized, (await user.Http.GetAsync("/api/auth/me")).StatusCode);

        Assert.Equal(1, (await other.Get<PagedResponse<ExpenseResponse>>("/api/expenses")).Total);
        Assert.Single(await other.Get<List<BudgetResponse>>("/api/budgets?month=2026-12-01"));
    }

    private static Task<HttpResponseMessage> Login(ApiClient client, string login, string password) =>
        client.Send(HttpMethod.Post, "/api/auth/login", new { login, password, rememberMe = false });
}
