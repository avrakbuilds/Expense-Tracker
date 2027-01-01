using System.Security.Cryptography;
using ExpenseTracker.Api;
using ExpenseTracker.Api.Infrastructure;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Web.WebView2.Core;

namespace ExpenseTracker.Desktop;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        ApplicationConfiguration.Initialize();

        // ET_DATA lets a test run use its own data.
        var folder = Environment.GetEnvironmentVariable("ET_DATA")
            ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Expense Tracker");
        Directory.CreateDirectory(folder);

        // Two copies must not update the same data file, so a second start shows the first window.
        var name = "ExpenseTracker-" + Convert.ToHexString(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(folder.ToUpperInvariant())));
        using var show = new EventWaitHandle(false, EventResetMode.AutoReset, name, out var first);
        if (!first)
        {
            show.Set();
            return;
        }

        WebApplication? api = null;
        try
        {
            var options = new DesktopOptions(folder, RandomNumberGenerator.GetHexString(64));
            api = ApiHost.Create(["--urls=http://127.0.0.1:0"], options);
            // On another thread, because waiting here would block the window's own messages.
            Task.Run(async () =>
            {
                await api.Services.GetRequiredService<DesktopData>().Prepare();
                await api.StartAsync();
            }).GetAwaiter().GetResult();

            using var window = new MainWindow(new Uri(api.Urls.Single()), options);
            ThreadPool.RegisterWaitForSingleObject(show, (_, _) => window.ShowAgain(), null, Timeout.Infinite, executeOnlyOnce: false);
            Application.Run(window);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            Error("Expense Tracker needs the Microsoft Edge WebView2 Runtime. Install it from Microsoft's website, then start the app again.");
        }
        catch (Exception ex)
        {
            File.WriteAllText(Path.Combine(folder, "start-error.txt"), ex.ToString());
            Error($"Expense Tracker could not start: {ex.Message}\n\nYour data is in {folder}");
        }
        finally
        {
            // Waits for a backup that is being written.
            if (api is not null) Task.Run(() => api.StopAsync()).GetAwaiter().GetResult();
        }
    }

    internal static void Error(string message) =>
        MessageBox.Show(message, "Expense Tracker", MessageBoxButtons.OK, MessageBoxIcon.Error);
}
