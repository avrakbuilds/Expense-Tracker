using ExpenseTracker.Api.Infrastructure;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace ExpenseTracker.Desktop;

internal sealed class MainWindow : Form
{
    private readonly WebView2 _view = new() { Dock = DockStyle.Fill };

    public MainWindow(Uri address, DesktopOptions options)
    {
        Text = "Expense Tracker";
        Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath!);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(1200, 800);
        MinimumSize = new Size(400, 500);
        StartPosition = FormStartPosition.CenterScreen;
        Controls.Add(_view);
        Load += async (_, _) =>
        {
            try
            {
                await Open(address, options);
            }
            catch (Exception ex)
            {
                Program.Error(ex is WebView2RuntimeNotFoundException
                    ? "Expense Tracker needs the Microsoft Edge WebView2 Runtime. Install it from Microsoft's website, then start the app again."
                    : $"Expense Tracker could not open its window: {ex.Message}");
                Close();
            }
        };
    }

    private async Task Open(Uri address, DesktopOptions options)
    {
        await _view.EnsureCoreWebView2Async(
            await CoreWebView2Environment.CreateAsync(userDataFolder: Path.Combine(options.DataFolder, "window")));
        var web = _view.CoreWebView2;
        web.Settings.IsStatusBarEnabled = false;
        // Nothing in the app links elsewhere. This keeps the key from ever being used by another page.
        web.NewWindowRequested += (_, e) => e.Handled = true;
        web.NavigationStarting += (_, e) => e.Cancel = new Uri(e.Uri).Authority != address.Authority;

        var key = web.CookieManager.CreateCookie(DesktopOptions.KeyCookie, options.Key, address.Host, "/");
        key.IsHttpOnly = true;
        key.SameSite = CoreWebView2CookieSameSiteKind.Strict;
        web.CookieManager.AddOrUpdateCookie(key);
        web.Navigate(address.ToString());
    }

    public void ShowAgain() => BeginInvoke(() =>
    {
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
    });
}
