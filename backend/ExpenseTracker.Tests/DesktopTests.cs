using System.Net;
using System.Text;
using ExpenseTracker.Api;
using ExpenseTracker.Api.Features;
using ExpenseTracker.Api.Infrastructure;
using Microsoft.AspNetCore.Builder;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.DependencyInjection;

namespace ExpenseTracker.Tests;

/// <summary>Runs the API the way the desktop window does: a real local port, a data file and a key.</summary>
public class DesktopTests : IAsyncLifetime
{
    private readonly DesktopOptions _options = new(Path.Combine(Path.GetTempPath(), $"expense-tracker-desktop-{Guid.NewGuid():N}"), "test-key");
    private WebApplication _app = null!;
    private ApiClient _client = null!;

    public Task InitializeAsync() => Start();

    public async Task DisposeAsync()
    {
        await Stop();
        Directory.Delete(_options.DataFolder, recursive: true);
    }

    private async Task Start()
    {
        _app = ApiHost.Create(["--urls=http://127.0.0.1:0"], _options);
        await _app.Services.GetRequiredService<DesktopData>().Prepare();
        await _app.StartAsync();
        _client = Client(_options.Key);
    }

    private async Task Stop()
    {
        await _app.StopAsync();
        await _app.DisposeAsync();
        SqliteConnection.ClearAllPools();
    }

    private ApiClient Client(string? key)
    {
        var cookies = new CookieContainer();
        var address = new Uri(_app.Urls.Single());
        if (key is not null) cookies.Add(address, new Cookie(DesktopOptions.KeyCookie, key));
        return new(new HttpClient(new HttpClientHandler { CookieContainer = cookies }) { BaseAddress = address });
    }

    private async Task<HttpResponseMessage> Restore(byte[] file)
    {
        var token = await _client.Get<Dictionary<string, string>>("/api/auth/antiforgery");
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/desktop/restore") { Content = new ByteArrayContent(file) };
        request.Headers.Add("X-CSRF-TOKEN", token["token"]);
        return await _client.Http.SendAsync(request);
    }

    private async Task<int> Count() => (await _client.Get<PagedResponse<ExpenseResponse>>("/api/expenses")).Total;

    [Fact]
    public async Task Opens_without_a_login_and_keeps_data_between_starts()
    {
        Assert.True((await _client.Get<UserResponse>("/api/auth/me")).Desktop);
        await _client.AddExpense(0.10m, note: "kept");
        await _client.AddExpense(0.20m);
        await Stop();
        await Start();
        Assert.Equal(2, await Count());
        Assert.Equal(0.30m, (await _client.Get<DashboardResponse>("/api/dashboard?month=2026-12-01&currency=USD")).Total);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("a guess")]
    public async Task Refuses_every_request_without_the_key(string? key)
    {
        var other = Client(key).Http;
        foreach (var path in new[] { "expenses", "auth/me", "auth/antiforgery", "desktop/backup" })
            Assert.Equal(HttpStatusCode.Unauthorized, (await other.GetAsync($"/api/{path}")).StatusCode);
    }

    [Fact]
    public async Task Restores_a_backup_and_first_saves_what_it_replaces()
    {
        await _client.AddExpense(note: "in the backup");
        var backup = await _client.Http.GetByteArrayAsync("/api/desktop/backup");
        await _client.AddExpense(note: "added later");

        Assert.Equal(HttpStatusCode.NoContent, (await Restore(backup)).StatusCode);
        Assert.Equal(1, await Count());
        await _client.AddExpense(note: "still writable");

        var replaced = Directory.GetFiles(_options.BackupFolder, "before-restore-*.db").Single();
        Assert.Equal(HttpStatusCode.NoContent, (await Restore(await File.ReadAllBytesAsync(replaced))).StatusCode);
        Assert.Equal(1, (await _client.Get<PagedResponse<ExpenseResponse>>("/api/expenses?search=ADDED LATER")).Total);
        Assert.Empty(Directory.GetFiles(_options.DataFolder, "restore-*"));
    }

    [Fact]
    public async Task Rejects_files_that_are_not_usable_backups_and_changes_nothing()
    {
        await _client.AddExpense();
        var backup = await _client.Http.GetByteArrayAsync("/api/desktop/backup");

        Assert.Equal(HttpStatusCode.BadRequest, (await Restore([])).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Restore(Encoding.UTF8.GetBytes("Date,Category,Amount"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Restore(backup[..(backup.Length / 2)])).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Restore(await Edited(backup, "DROP TABLE Expenses"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Restore(await Edited(backup, "DELETE FROM Expenses; DELETE FROM Categories; DELETE FROM Users"))).StatusCode);

        var newer = await Restore(await Edited(backup, "INSERT INTO __EFMigrationsHistory VALUES ('99990101000000_Future', '99.0')"));
        Assert.Contains("newer version", await newer.Content.ReadAsStringAsync());
        Assert.Equal(1, await Count());
    }

    private async Task<byte[]> Edited(byte[] backup, string sql)
    {
        var path = Path.Combine(_options.DataFolder, "edited.db");
        await File.WriteAllBytesAsync(path, backup);
        await using (var connection = new SqliteConnection($"Data Source={path};Pooling=False"))
        {
            await connection.OpenAsync();
            var command = connection.CreateCommand();
            command.CommandText = sql;
            await command.ExecuteNonQueryAsync();
        }
        return await File.ReadAllBytesAsync(path);
    }

    [Fact]
    public async Task Keeps_the_latest_thirty_daily_backups()
    {
        // The app makes today's own backup just after it starts.
        var today = Path.Combine(_options.BackupFolder, $"daily-{DateTime.Now:yyyy-MM-dd}.db");
        for (var i = 0; i < 100 && !File.Exists(today); i++) await Task.Delay(50);
        File.Delete(today);
        for (var day = 1; day <= 31; day++) await File.WriteAllTextAsync(Path.Combine(_options.BackupFolder, $"daily-2020-01-{day:00}.db"), "");

        await _app.Services.GetRequiredService<DesktopData>().BackUpDaily();

        var kept = Directory.GetFiles(_options.BackupFolder, "daily-*.db").Order().ToList();
        Assert.Equal(30, kept.Count);
        Assert.Equal(today, kept[^1]);
        Assert.EndsWith("2020-01-03.db", kept[0]);
    }
}
