using System.Security.Cryptography;
using System.Text;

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

        // A second start shows the window that is already open.
        var name = "ExpenseTracker-" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(folder.ToUpperInvariant())));
        using var show = new EventWaitHandle(false, EventResetMode.AutoReset, name, out var first);
        if (!first)
        {
            show.Set();
            return;
        }

        using var window = new MainWindow(folder);
        ThreadPool.RegisterWaitForSingleObject(show, (_, _) => window.ShowAgain(), null, Timeout.Infinite, executeOnlyOnce: false);
        Application.Run(window);
    }
}
