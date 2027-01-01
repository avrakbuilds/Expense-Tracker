using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace ExpenseTracker.Desktop;

/// <summary>Shows the built files of the app. There is no server: requests are answered from the "app" folder.</summary>
internal sealed class MainWindow : Form
{
    // The recorded data belongs to this address, so changing it makes the app start empty.
    // Names ending in .example never exist on the internet.
    private const string Address = "https://expense-tracker.example";

    private readonly WebView2 _view = new() { Dock = DockStyle.Fill };
    private readonly Dictionary<string, string> _files;

    public MainWindow(string dataFolder)
    {
        var root = Path.Combine(AppContext.BaseDirectory, "app");
        _files = Directory.EnumerateFiles(root, "*", SearchOption.AllDirectories)
            .ToDictionary(file => "/" + Path.GetRelativePath(root, file).Replace('\\', '/'));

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
                await Open(dataFolder);
            }
            catch (Exception ex)
            {
                MessageBox.Show(ex is WebView2RuntimeNotFoundException
                    ? "Expense Tracker needs the Microsoft Edge WebView2 Runtime. Install it from Microsoft's website, then start the app again."
                    : $"Expense Tracker could not open its window: {ex.Message}\n\nYour data is in {dataFolder}",
                    Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
            }
        };
    }

    private async Task Open(string dataFolder)
    {
        await _view.EnsureCoreWebView2Async(
            await CoreWebView2Environment.CreateAsync(userDataFolder: Path.Combine(dataFolder, "window")));
        var web = _view.CoreWebView2;
        web.Settings.IsStatusBarEnabled = false;
        // Nothing in the app links elsewhere.
        web.NewWindowRequested += (_, e) => e.Handled = true;
        web.NavigationStarting += (_, e) => e.Cancel = !e.Uri.StartsWith(Address + "/");
        web.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
        web.WebResourceRequested += (_, e) => e.Response = Answer(e.Request.Uri);
        // The page asks for its backup folder each time it loads, and then needs no permission from the user.
        var backups = Directory.CreateDirectory(Path.Combine(dataFolder, "backups")).FullName;
        web.WebMessageReceived += (_, _) => web.PostWebMessageAsJson("null",
            [web.Environment.CreateWebFileSystemDirectoryHandle(backups, CoreWebView2FileSystemHandlePermission.ReadWrite)]);
        web.Navigate(Address + "/");
    }

    private CoreWebView2WebResourceResponse Answer(string uri)
    {
        var address = new Uri(uri);
        var path = address.AbsolutePath;
        // The app's own pages, such as /expenses, are all shown by index.html.
        if (!Path.HasExtension(path)) path = "/index.html";
        var web = _view.CoreWebView2.Environment;
        if (address.GetLeftPart(UriPartial.Authority) != Address || !_files.TryGetValue(path, out var file))
            return web.CreateWebResourceResponse(null, 404, "Not Found", "");

        var type = Path.GetExtension(path) switch
        {
            ".html" => "text/html; charset=utf-8",
            ".js" => "text/javascript",
            ".css" => "text/css",
            ".svg" => "image/svg+xml",
            ".png" => "image/png",
            ".woff2" => "font/woff2",
            ".webmanifest" => "application/manifest+json",
            _ => "application/octet-stream",
        };
        // Not cached, so an update shows at the next start.
        return web.CreateWebResourceResponse(new MemoryStream(File.ReadAllBytes(file)), 200, "OK",
            $"Content-Type: {type}\r\nCache-Control: no-store");
    }

    public void ShowAgain() => BeginInvoke(() =>
    {
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
    });
}
