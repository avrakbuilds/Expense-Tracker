using System.ComponentModel.DataAnnotations;
using ExpenseTracker.Api.Data;
using ExpenseTracker.Api.Infrastructure;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace ExpenseTracker.Api.Features;

/// <summary>No @, so that a username can never be mistaken for someone else's email when logging in.</summary>
public class UsernameAttribute() : RegularExpressionAttribute("[A-Za-z0-9._-]{3,30}")
{
    public override string FormatErrorMessage(string name) => "Use 3 to 30 letters, numbers, dots, dashes or underscores.";
}

// The upper length limits stop huge passwords from tying up the hasher.
public record RegisterRequest(
    [Required, Username] string Username,
    [Required, EmailAddress, StringLength(256)] string Email,
    [Required, StringLength(128, MinimumLength = 10)] string Password);

/// <param name="Login">The username or the email.</param>
public record LoginRequest(
    [Required, StringLength(256)] string Login,
    [Required, StringLength(128)] string Password,
    bool RememberMe);

public record ForgotPasswordRequest([Required, EmailAddress, StringLength(256)] string Email);

public record ResetPasswordRequest(
    [Required, StringLength(256)] string Email,
    [Required, StringLength(2048)] string Token,
    [Required, StringLength(128, MinimumLength = 10)] string Password);

/// <param name="Username">The email, for accounts made before usernames existed that have not chosen one.</param>
/// <param name="Desktop">True in the desktop app, which has no account or password to show.</param>
public record UserResponse(string Username, string Email, string? DefaultCurrency, bool Desktop)
{
    public static UserResponse From(AppUser user) =>
        new(user.UserName!, user.Email!, user.DefaultCurrency, user.Id == DesktopOptions.UserId);
}

public class AuthController(
    UserManager<AppUser> users,
    SignInManager<AppUser> signIn,
    IAntiforgery antiforgery,
    IPasswordResetSender resetSender,
    IConfiguration config) : AppController
{
    private static readonly string DummyHash = new PasswordHasher<AppUser>().HashPassword(new AppUser(), Guid.NewGuid().ToString());

    [HttpGet("me")]
    public async Task<ActionResult<UserResponse>> Me() =>
        // A deleted account's cookie lives on in other browsers for up to a minute.
        await users.GetUserAsync(User) is { } user ? UserResponse.From(user) : Unauthorized();

    [HttpGet("antiforgery"), AllowAnonymous]
    public object Antiforgery()
    {
        return new { token = antiforgery.GetAndStoreTokens(HttpContext).RequestToken };
    }

    [HttpPost("register"), AllowAnonymous, EnableRateLimiting("auth")]
    public async Task<ActionResult<UserResponse>> Register(RegisterRequest request)
    {
        var user = new AppUser
        {
            UserName = request.Username,
            Email = request.Email,
            Categories = [.. Category.Starter.Select(name => new Category { Name = name })],
        };
        var result = await users.CreateAsync(user, request.Password);
        if (!result.Succeeded) return Failed(result);

        await signIn.SignInAsync(user, isPersistent: false);
        return UserResponse.From(user);
    }

    [HttpPost("login"), AllowAnonymous, EnableRateLimiting("auth")]
    public async Task<ActionResult<UserResponse>> Login(LoginRequest request)
    {
        var user = request.Login.Contains('@')
            ? await users.FindByEmailAsync(request.Login)
            : await users.FindByNameAsync(request.Login);
        if (user is null)
        {
            // Spend the same time as a real check so response times do not reveal which accounts exist.
            users.PasswordHasher.VerifyHashedPassword(new AppUser(), DummyHash, request.Password);
        }
        else if ((await signIn.PasswordSignInAsync(user, request.Password, request.RememberMe, lockoutOnFailure: true)).Succeeded)
        {
            return UserResponse.From(user);
        }

        return Problem("The username, email or password is wrong, or the account is locked after too many attempts. Try again in 15 minutes.",
            statusCode: StatusCodes.Status401Unauthorized);
    }

    [HttpPost("logout")]
    public async Task<IActionResult> Logout()
    {
        await signIn.SignOutAsync();
        return NoContent();
    }

    [HttpPost("forgot-password"), AllowAnonymous, EnableRateLimiting("auth")]
    public async Task<IActionResult> ForgotPassword(ForgotPasswordRequest request)
    {
        if (await users.FindByEmailAsync(request.Email) is { } user)
        {
            var token = await users.GeneratePasswordResetTokenAsync(user);
            // After the # so the token never reaches server logs. Not awaited: the wait would reveal the account exists.
            _ = resetSender.SendAsync(user.Email!,
                $"{config["App:PublicUrl"]}/reset-password#email={Uri.EscapeDataString(user.Email!)}&token={Uri.EscapeDataString(token)}");
        }
        return NoContent();
    }

    [HttpPost("reset-password"), AllowAnonymous, EnableRateLimiting("auth")]
    public async Task<IActionResult> ResetPassword(ResetPasswordRequest request)
    {
        var user = await users.FindByEmailAsync(request.Email);
        var result = user is null
            ? IdentityResult.Failed(users.ErrorDescriber.InvalidToken())
            : await users.ResetPasswordAsync(user, request.Token, request.Password);
        if (!result.Succeeded) return Failed(result);

        await users.SetLockoutEndDateAsync(user!, null);
        return NoContent();
    }

    private ActionResult Failed(IdentityResult result)
    {
        foreach (var error in result.Errors)
        {
            var field = error.Code.StartsWith("Password") ? "password"
                : error.Code.Contains("Token") ? "token"
                : error.Code.Contains("UserName") ? "username" : "email";
            ModelState.AddModelError(field, error.Description);
        }
        return ValidationProblem(ModelState);
    }
}
