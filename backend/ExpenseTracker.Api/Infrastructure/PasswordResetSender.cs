using System.Net;
using System.Net.Mail;

namespace ExpenseTracker.Api.Infrastructure;

public interface IPasswordResetSender
{
    Task SendAsync(string email, string link);
}

/// <summary>Development only: a reset link in a production log would let any log reader take over accounts.</summary>
public class LogPasswordResetSender(ILogger<LogPasswordResetSender> logger) : IPasswordResetSender
{
    public Task SendAsync(string email, string link)
    {
        logger.LogInformation("Password reset link: {Link}", link);
        return Task.CompletedTask;
    }
}

public class SmtpPasswordResetSender(IConfiguration config, ILogger<SmtpPasswordResetSender> logger) : IPasswordResetSender
{
    public async Task SendAsync(string email, string link)
    {
        try
        {
            using var client = new SmtpClient(config["Smtp:Host"], config.GetValue("Smtp:Port", 587))
            {
                EnableSsl = true,
                Credentials = new NetworkCredential(config["Smtp:Username"], config["Smtp:Password"]),
            };
            await client.SendMailAsync(config["Smtp:From"]!, email, "Reset your Expense Tracker password",
                $"Use this link to choose a new password. It works for 1 hour.\n\n{link}\n\nIf you did not ask for this, ignore this email.");
        }
        catch (Exception ex)
        {
            // The caller does not wait for this, so the log is the only place a failure shows.
            logger.LogError(ex, "Sending a password reset email failed");
        }
    }
}
