using System.Net;
using System.Net.Http.Json;
using System.Web;
using Microsoft.AspNetCore.Hosting;

namespace ExpenseTracker.Tests;

[Collection("api")]
public class AuthTests(ApiFixture api)
{
    [Fact]
    public async Task Auth_cookie_is_locked_down()
    {
        var response = await api.Anonymous().Send(HttpMethod.Post, "/api/auth/register",
            new { username = $"{Guid.NewGuid():N}"[..20], email = $"{Guid.NewGuid():N}@example.com", password = ApiFixture.Password });

        var cookie = Assert.Single(response.Headers.GetValues("Set-Cookie"), c => c.StartsWith("et-auth="));
        Assert.Contains("httponly", cookie);
        Assert.Contains("secure", cookie);
        Assert.Contains("samesite=strict", cookie);
    }

    [Theory]
    [InlineData("/api/auth/me")]
    [InlineData("/api/expenses")]
    [InlineData("/api/expenses/export")]
    [InlineData("/api/expenses/report?month=2026-12-01")]
    [InlineData("/api/expenses/currencies")]
    [InlineData("/api/categories")]
    [InlineData("/api/budgets?month=2026-12-01")]
    [InlineData("/api/dashboard?month=2026-12-01&currency=USD")]
    public async Task Signed_out_users_get_401(string url)
    {
        var response = await api.Anonymous().Http.GetAsync(url);
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task Writes_without_an_antiforgery_token_are_rejected()
    {
        var user = await api.NewUser();
        var response = await user.Http.PostAsJsonAsync("/api/categories", new { name = "Forged" });
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.DoesNotContain(await user.Get<List<Api.Features.CategoryResponse>>("/api/categories"), c => c.Name == "Forged");
    }

    [Fact]
    public async Task Logout_ends_the_session()
    {
        var user = await api.NewUser();
        Assert.Equal(HttpStatusCode.NoContent, (await user.Send(HttpMethod.Post, "/api/auth/logout")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await user.Http.GetAsync("/api/auth/me")).StatusCode);
    }

    [Fact]
    public async Task Five_wrong_passwords_lock_the_account()
    {
        var user = await api.NewUser();
        var client = api.Anonymous();
        for (var i = 0; i < 5; i++) await Login(client, user.Email, "wrong password");

        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(client, user.Email, ApiFixture.Password)).StatusCode);
    }

    [Fact]
    public async Task Login_answers_the_same_for_unknown_emails_and_wrong_passwords()
    {
        var user = await api.NewUser();
        var wrong = await Login(api.Anonymous(), user.Email, "wrong password");
        var unknown = await Login(api.Anonymous(), "nobody@example.com", "wrong password");

        Assert.Equal(wrong.StatusCode, unknown.StatusCode);
        Assert.Equal(await Detail(wrong), await Detail(unknown));
    }

    [Fact]
    public async Task Password_reset_works_once_and_unlocks_the_account()
    {
        var user = await api.NewUser();
        var client = api.Anonymous();
        for (var i = 0; i < 5; i++) await Login(client, user.Email, "wrong password");

        Assert.Equal(HttpStatusCode.NoContent,
            (await client.Send(HttpMethod.Post, "/api/auth/forgot-password", new { user.Email })).StatusCode);
        var link = api.Resets.Links[user.Email];
        Assert.StartsWith("https://expenses.example/reset-password#", link);
        var token = HttpUtility.ParseQueryString(link.Split('#')[1])["token"];

        var body = new { user.Email, token, password = "a brand new secret" };
        Assert.Equal(HttpStatusCode.NoContent, (await client.Send(HttpMethod.Post, "/api/auth/reset-password", body)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.Send(HttpMethod.Post, "/api/auth/reset-password", body)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Login(client, user.Email, "a brand new secret")).StatusCode);
    }

    [Fact]
    public async Task Forgot_password_does_not_reveal_unknown_emails() =>
        Assert.Equal(HttpStatusCode.NoContent,
            (await api.Anonymous().Send(HttpMethod.Post, "/api/auth/forgot-password", new { email = "nobody@example.com" })).StatusCode);

    [Fact]
    public async Task Users_can_log_in_with_their_username_in_any_case()
    {
        var user = await api.NewUser();
        var response = await Login(api.Anonymous(), user.Username.ToUpperInvariant(), ApiFixture.Password);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(user.Username, (await response.Content.ReadFromJsonAsync<Api.Features.UserResponse>())!.Username);
    }

    [Theory]
    [InlineData("username", null)] // null: one that is taken
    [InlineData("email", null)]
    [InlineData("username", "ab")]
    [InlineData("username", "has space")]
    [InlineData("username", "someone@example.com")]
    public async Task Register_rejects_taken_and_malformed_details(string field, string? value)
    {
        var user = await api.NewUser();
        var id = $"{Guid.NewGuid():N}"[..20];
        var response = await api.Anonymous().Send(HttpMethod.Post, "/api/auth/register", new
        {
            username = field == "username" ? value ?? user.Username : id,
            email = field == "email" ? value ?? user.Email : $"{id}@example.com",
            ApiFixture.Password,
        });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<Microsoft.AspNetCore.Mvc.ValidationProblemDetails>();
        Assert.Equal(field, Assert.Single(problem!.Errors).Key, ignoreCase: true);
    }

    [Fact]
    public async Task Auth_endpoints_are_rate_limited()
    {
        await using var limited = api.WithWebHostBuilder(b => b.UseSetting("RateLimits:AuthPerMinute", "3"));
        var client = new ApiClient(limited.CreateClient(new() { BaseAddress = new("https://localhost") }));
        for (var i = 0; i < 3; i++)
            Assert.Equal(HttpStatusCode.Unauthorized, (await Login(client, "nobody@example.com", "wrong password")).StatusCode);

        Assert.Equal(HttpStatusCode.TooManyRequests, (await Login(client, "nobody@example.com", "wrong password")).StatusCode);
    }

    [Fact]
    public async Task Responses_carry_security_headers_and_health_is_public()
    {
        var response = await api.Anonymous().Http.GetAsync("/health/ready");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Contains("default-src 'self'", response.Headers.GetValues("Content-Security-Policy").Single());
        Assert.Equal("nosniff", response.Headers.GetValues("X-Content-Type-Options").Single());
    }

    private static Task<HttpResponseMessage> Login(ApiClient client, string login, string password) =>
        client.Send(HttpMethod.Post, "/api/auth/login", new { login, password, rememberMe = false });

    private static async Task<string?> Detail(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<Microsoft.AspNetCore.Mvc.ProblemDetails>())!.Detail;
}
