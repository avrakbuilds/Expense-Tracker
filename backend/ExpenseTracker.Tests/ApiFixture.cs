using System.Collections.Concurrent;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using ExpenseTracker.Api.Data;
using ExpenseTracker.Api.Features;
using ExpenseTracker.Api.Infrastructure;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Testcontainers.MsSql;

namespace ExpenseTracker.Tests;

[CollectionDefinition("api")]
public class ApiCollection : ICollectionFixture<ApiFixture>;

/// <summary>
/// Runs the real API on a real SQL Server: a Testcontainers one, or the server in ET_TEST_SQL when Docker is not available.
/// ET_TEST_SQL=sqlite uses the desktop app's database instead.
/// </summary>
public class ApiFixture : WebApplicationFactory<Program>, IAsyncLifetime
{
    public const string Password = "correct horse 42";

    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    private readonly string? _server = Environment.GetEnvironmentVariable("ET_TEST_SQL");
    private readonly string _sqliteFile = Path.Combine(Path.GetTempPath(), $"expense-tracker-test-{Guid.NewGuid():N}.db");
    private bool Sqlite => _server == "sqlite";
    private MsSqlContainer? _container;
    private string _connection = "";

    public CapturedResets Resets { get; } = new();

    public async Task InitializeAsync()
    {
        if (Sqlite) return;
        var server = _server;
        if (string.IsNullOrEmpty(server))
        {
            _container = new MsSqlBuilder("mcr.microsoft.com/mssql/server:2022-latest").Build();
            await _container.StartAsync();
            server = _container.GetConnectionString();
        }
        _connection = new SqlConnectionStringBuilder(server) { InitialCatalog = $"ExpenseTracker_Test_{Guid.NewGuid():N}" }.ConnectionString;
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.UseSetting("ConnectionStrings:Default", _connection);
        builder.UseSetting("App:PublicUrl", "https://expenses.example");
        builder.UseSetting("RateLimits:AuthPerMinute", "100000");
        builder.UseSetting("RateLimits:RequestsPerMinute", "100000");
        builder.ConfigureTestServices(services =>
        {
            services.AddSingleton<IPasswordResetSender>(Resets);
            if (!Sqlite) return;
            services.RemoveAll<AppDbContext>();
            services.AddDbContext<AppDbContext, DesktopDbContext>(o => o.UseSqlite($"Data Source={_sqliteFile};Pooling=False"));
        });
    }

    async Task IAsyncLifetime.DisposeAsync()
    {
        using (var scope = Services.CreateScope())
            await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.EnsureDeletedAsync();
        await base.DisposeAsync();
        if (_container is not null) await _container.DisposeAsync();
    }

    public ApiClient Anonymous() => new(CreateClient(new() { BaseAddress = new("https://localhost"), AllowAutoRedirect = false }));

    public async Task<ApiClient> NewUser()
    {
        var client = Anonymous();
        client.Username = $"{Guid.NewGuid():N}"[..20];
        client.Email = $"{client.Username}@example.com";
        (await client.Send(HttpMethod.Post, "/api/auth/register", new { client.Username, client.Email, Password })).EnsureSuccessStatusCode();
        return client;
    }
}

public class CapturedResets : IPasswordResetSender
{
    public ConcurrentDictionary<string, string> Links { get; } = new();

    public Task SendAsync(string email, string link)
    {
        Links[email] = link;
        return Task.CompletedTask;
    }
}

/// <summary>Sends what the browser app sends: cookies, plus a fresh anti-forgery token on every write.</summary>
public class ApiClient(HttpClient http)
{
    public HttpClient Http => http;
    public string Username { get; set; } = "";
    public string Email { get; set; } = "";

    public async Task<HttpResponseMessage> Send(HttpMethod method, string url, object? body = null)
    {
        var token = await http.GetFromJsonAsync<JsonElement>("/api/auth/antiforgery");
        var request = new HttpRequestMessage(method, url) { Content = body is null ? null : JsonContent.Create(body) };
        request.Headers.Add("X-CSRF-TOKEN", token.GetProperty("token").GetString());
        return await http.SendAsync(request);
    }

    public async Task<T> Get<T>(string url) => (await http.GetFromJsonAsync<T>(url, ApiFixture.Json))!;

    public async Task<Guid> CategoryId(string name = "Groceries") =>
        (await Get<List<CategoryResponse>>("/api/categories")).Single(c => c.Name == name).Id;

    public async Task<ExpenseResponse> AddExpense(
        decimal amount = 12.50m, string currency = "USD", string date = "2026-12-05", string category = "Groceries", string? note = null)
    {
        var response = await Send(HttpMethod.Post, "/api/expenses",
            new { amount, currency, date, categoryId = await CategoryId(category), paymentMethod = "Card", note });
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<ExpenseResponse>(ApiFixture.Json))!;
    }
}
