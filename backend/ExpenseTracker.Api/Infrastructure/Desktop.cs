using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using ExpenseTracker.Api.Data;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace ExpenseTracker.Api.Infrastructure;

/// <param name="Key">Made by the window at each start. Requests without it are refused.</param>
public record DesktopOptions(string DataFolder, string Key)
{
    public const string KeyCookie = "et-desktop";

    /// <summary>The one user of a desktop database. Fixed, so that a backup works on any computer.</summary>
    public static readonly Guid UserId = new("de5c7095-0000-4000-8000-000000000001");

    public string DataFile => Path.Combine(DataFolder, "expenses.db");
    public string BackupFolder => Path.Combine(DataFolder, "backups");
}

public static class Desktop
{
    public static void AddDesktop(this IServiceCollection services, DesktopOptions options)
    {
        services.AddSingleton(options);
        services.AddDbContext<AppDbContext, DesktopDbContext>(o => o.UseSqlite($"Data Source={options.DataFile}"));
        services.AddSingleton<DesktopData>();
        services.AddHostedService(s => s.GetRequiredService<DesktopData>());
    }

    /// <summary>Takes the place of the login: whoever holds the key is the one user.</summary>
    public static void UseDesktopKey(this WebApplication app, DesktopOptions options)
    {
        var key = Encoding.UTF8.GetBytes(options.Key);
        var user = new ClaimsPrincipal(new ClaimsIdentity(
            [new Claim(ClaimTypes.NameIdentifier, DesktopOptions.UserId.ToString())], "Desktop"));
        app.Use((context, next) =>
        {
            var sent = Encoding.UTF8.GetBytes(context.Request.Cookies[DesktopOptions.KeyCookie] ?? "");
            if (CryptographicOperations.FixedTimeEquals(sent, key)) context.User = user;
            else if (context.Request.Path.StartsWithSegments("/api"))
            {
                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                return Task.CompletedTask;
            }
            return next(context);
        });
    }
}

/// <summary>Creates, updates, backs up and restores the desktop data file.</summary>
public class DesktopData(DesktopOptions options, IServiceScopeFactory scopes, ILogger<DesktopData> logger) : BackgroundService
{
    private const int DailyBackupsKept = 30;
    private readonly SemaphoreSlim _gate = new(1);

    /// <summary>Must finish before the first request.</summary>
    public async Task Prepare()
    {
        Directory.CreateDirectory(options.BackupFolder);
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        if (File.Exists(options.DataFile) && (await db.Database.GetPendingMigrationsAsync()).Any())
            await BackUp(Named("before-update"));
        await db.Database.MigrateAsync();

        if (await db.Users.AnyAsync(u => u.Id == DesktopOptions.UserId)) return;
        db.Users.Add(new AppUser
        {
            Id = DesktopOptions.UserId,
            UserName = "local",
            Email = "",
            Categories = [.. Category.Starter.Select(name => new Category { Name = name })],
        });
        await db.SaveChangesAsync();
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Hourly, because the app can stay open for days.
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1));
        do
        {
            try
            {
                await BackUpDaily();
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "The daily backup failed");
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    public async Task BackUpDaily()
    {
        var today = Path.Combine(options.BackupFolder, $"daily-{DateTime.Now:yyyy-MM-dd}.db");
        if (File.Exists(today)) return;
        await BackUp(today);
        foreach (var old in Directory.GetFiles(options.BackupFolder, "daily-*.db").Order().SkipLast(DailyBackupsKept)) File.Delete(old);
    }

    /// <summary>Writes a complete copy that is safe to take while the app is in use.</summary>
    public async Task BackUp(string path)
    {
        // Under another name until it is complete, so a half-written file is never taken for a backup.
        var partial = path + ".partial";
        File.Delete(partial);
        await using (var connection = new SqliteConnection($"Data Source={options.DataFile};Pooling=False"))
        {
            await connection.OpenAsync();
            await using var command = connection.CreateCommand();
            command.CommandText = "VACUUM INTO $path";
            command.Parameters.AddWithValue("$path", partial);
            await command.ExecuteNonQueryAsync();
        }
        File.Move(partial, path, overwrite: true);
    }

    /// <summary>Replaces all data with a backup. Returns what is wrong with the file, or null on success.</summary>
    public async Task<string?> Restore(Stream backup, CancellationToken ct)
    {
        await _gate.WaitAsync(ct);
        var copy = Path.Combine(options.DataFolder, $"restore-{Guid.NewGuid():N}.db");
        try
        {
            await using (var file = File.Create(copy)) await backup.CopyToAsync(file, ct);
            if (await Check(copy) is { } problem) return problem;

            await BackUp(Named("before-restore"));
            await using var source = new SqliteConnection($"Data Source={copy};Pooling=False");
            await using var target = new SqliteConnection($"Data Source={options.DataFile};Pooling=False");
            await source.OpenAsync(CancellationToken.None);
            await target.OpenAsync(CancellationToken.None);
            // SQLite does this in one transaction, so a failure leaves the current data as it was.
            source.BackupDatabase(target);
            return null;
        }
        finally
        {
            foreach (var leftover in new[] { copy, copy + "-wal", copy + "-shm", copy + "-journal" }) File.Delete(leftover);
            _gate.Release();
        }
    }

    private static async Task<string?> Check(string path)
    {
        const string notABackup = "That file is not an Expense Tracker backup, or it is damaged. Nothing was changed.";
        var dbOptions = new DbContextOptionsBuilder<DesktopDbContext>().UseSqlite($"Data Source={path};Pooling=False").Options;
        await using var db = new DesktopDbContext(dbOptions, new HttpContextAccessor());
        try
        {
            if (await db.Database.SqlQueryRaw<string>("SELECT integrity_check AS Value FROM pragma_integrity_check").FirstAsync() != "ok")
                return notABackup;
            var applied = (await db.Database.GetAppliedMigrationsAsync()).ToList();
            if (applied.Count == 0) return notABackup;
            if (applied.Except(db.Database.GetMigrations()).Any())
                return "That backup was made by a newer version of Expense Tracker. Update the app first. Nothing was changed.";

            await db.Database.MigrateAsync();
            // Reading every table proves that the file has the columns this version needs.
            await db.Budgets.IgnoreQueryFilters().LoadAsync();
            await db.Expenses.IgnoreQueryFilters().Include(e => e.Category).IgnoreQueryFilters().LoadAsync();
            return await db.Users.AnyAsync(u => u.Id == DesktopOptions.UserId) ? null : notABackup;
        }
        catch (Exception ex) when (ex is SqliteException or InvalidOperationException or FormatException)
        {
            return notABackup;
        }
    }

    private string Named(string reason) => Path.Combine(options.BackupFolder, $"{reason}-{DateTime.Now:yyyy-MM-dd-HHmmss}.db");
}
