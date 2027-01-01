using System.ComponentModel.DataAnnotations;
using System.Globalization;
using System.Text.Json;
using ExpenseTracker.Api.Data;
using ExpenseTracker.Api.Infrastructure;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace ExpenseTracker.Api.Features;

public record UsernameRequest([Required, Username] string Username);

public record DefaultCurrencyRequest([Currency] string? Currency);

public record ChangePasswordRequest(
    [Required, StringLength(128)] string CurrentPassword,
    [Required, StringLength(128, MinimumLength = 10)] string NewPassword);

public record DeleteAccountRequest([Required, StringLength(128)] string Password);

public class ProfileController(AppDbContext db, UserManager<AppUser> users, SignInManager<AppUser> signIn) : AppController
{
    [HttpPut("username")]
    public async Task<IActionResult> SetUsername(UsernameRequest request)
    {
        if (await users.GetUserAsync(User) is not { } user) return Unauthorized();
        user.UserName = request.Username;
        // Not SetUserNameAsync, which would also log out the user's other devices.
        var result = await users.UpdateAsync(user);
        return result.Succeeded ? NoContent() : Invalid("username", result.Errors.First().Description);
    }

    [HttpPut("currency")]
    public async Task<IActionResult> SetDefaultCurrency(DefaultCurrencyRequest request, CancellationToken ct)
    {
        await db.Users.Where(u => u.Id == db.CurrentUserId)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.DefaultCurrency, request.Currency), ct);
        return NoContent();
    }

    // Limited like login, so that an unattended browser cannot be used to guess the password.
    [HttpPost("password"), EnableRateLimiting("auth")]
    public async Task<IActionResult> ChangePassword(ChangePasswordRequest request)
    {
        if (await users.GetUserAsync(User) is not { } user) return Unauthorized();
        var result = await users.ChangePasswordAsync(user, request.CurrentPassword, request.NewPassword);
        if (!result.Succeeded)
        {
            var error = result.Errors.First();
            return error.Code == nameof(IdentityErrorDescriber.PasswordMismatch)
                ? Invalid("currentPassword", "That is not your current password.")
                : Invalid("newPassword", error.Description);
        }

        // Changing the password signs out every session. This keeps the current one.
        await signIn.RefreshSignInAsync(user);
        return NoContent();
    }

    /// <summary>Ends every session. Other browsers notice within a minute, when their cookie is next checked.</summary>
    [HttpPost("logout-everywhere")]
    public async Task<IActionResult> LogoutEverywhere()
    {
        if (await users.GetUserAsync(User) is not { } user) return Unauthorized();
        await users.UpdateSecurityStampAsync(user);
        await signIn.SignOutAsync();
        return NoContent();
    }

    /// <summary>
    /// Everything the user has, as a backup file for the app in the app folder, which reads it with backupSchema in src/lib/data.ts.
    /// </summary>
    [HttpGet("export")]
    public async Task<FileContentResult> Export(CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var user = await db.Users.AsNoTracking().SingleAsync(u => u.Id == db.CurrentUserId, ct);
        var expenses = await db.Expenses.AsNoTracking().ToListAsync(ct);
        var budgets = await db.Budgets.AsNoTracking().ToListAsync(ct);
        var backup = new
        {
            App = "expense-tracker",
            Version = 1,
            SavedAt = now,
            Data = new
            {
                user.DefaultCurrency,
                Categories = await db.Categories.Select(c => new { c.Id, c.Name }).ToListAsync(ct),
                Expenses = expenses.Select(e => new
                {
                    e.Id, e.CategoryId, e.Currency, e.Date, e.Note,
                    Amount = Cents(e.Amount),
                    PaymentMethod = e.PaymentMethod.ToString(),
                    CreatedAt = new DateTimeOffset(DateTime.SpecifyKind(e.CreatedAt, DateTimeKind.Utc)).ToUnixTimeMilliseconds(),
                }),
                Budgets = budgets
                    .Select(b => ExportedBudget(b.Id, b, b.Month, Cents(b.Amount)))
                    .Concat(Stops(budgets, new DateOnly(now.Year, now.Month, 1))),
                Repeats = Array.Empty<object>(),
            },
        };
        return File(JsonSerializer.SerializeToUtf8Bytes(backup, JsonSerializerOptions.Web), "application/json", $"expense-tracker-{now:yyyy-MM-dd}.json");
    }

    // Budgets carry over to the next months in the new app. An empty amount stops one, so that past months without a budget stay without.
    private static IEnumerable<object> Stops(List<Budget> budgets, DateOnly thisMonth)
    {
        var set = budgets.Select(b => (b.CategoryId, b.Currency, b.Month)).ToHashSet();
        return from b in budgets
               let next = b.Month.AddMonths(1)
               where next < thisMonth && !set.Contains((b.CategoryId, b.Currency, next))
               select ExportedBudget(Guid.NewGuid(), b, next, null);
    }

    private static object ExportedBudget(Guid id, Budget b, DateOnly month, long? amount) =>
        new { Id = id, b.CategoryId, b.Currency, Month = month.ToString("yyyy-MM", CultureInfo.InvariantCulture), Amount = amount };

    private static long Cents(decimal amount) => (long)(amount * 100);

    /// <summary>Permanently deletes the account and everything in it.</summary>
    [HttpPost("delete"), EnableRateLimiting("auth")]
    public async Task<IActionResult> DeleteAccount(DeleteAccountRequest request, CancellationToken ct)
    {
        if (await users.GetUserAsync(User) is not { } user) return Unauthorized();
        if (!await users.CheckPasswordAsync(user, request.Password))
            return Invalid("password", "That is not your current password.");

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        // Expenses first, because they block deleting their categories. The rest goes with the user.
        await db.Expenses.ExecuteDeleteAsync(ct);
        await db.Users.Where(u => u.Id == user.Id).ExecuteDeleteAsync(ct);
        await transaction.CommitAsync(ct);

        await signIn.SignOutAsync();
        return NoContent();
    }
}
