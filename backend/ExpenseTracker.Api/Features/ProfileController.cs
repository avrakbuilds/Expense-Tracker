using System.ComponentModel.DataAnnotations;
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
