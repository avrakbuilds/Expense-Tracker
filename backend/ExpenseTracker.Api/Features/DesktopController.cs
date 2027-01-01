using System.Diagnostics;
using ExpenseTracker.Api.Infrastructure;
using Microsoft.AspNetCore.Mvc;

namespace ExpenseTracker.Api.Features;

/// <summary>Backups for the desktop app. On the website every action answers 404.</summary>
public class DesktopController(IServiceProvider services) : AppController
{
    private readonly DesktopData? _data = services.GetService<DesktopData>();

    [HttpGet("backup")]
    public async Task<IActionResult> BackUp()
    {
        if (_data is null) return NotFound();
        var path = Path.Combine(Path.GetTempPath(), $"expense-tracker-{Guid.NewGuid():N}.db");
        await _data.BackUp(path);
        var file = new FileStream(path, new FileStreamOptions { Options = FileOptions.DeleteOnClose | FileOptions.Asynchronous });
        return File(file, "application/octet-stream", $"expense-tracker-{DateTime.Now:yyyy-MM-dd}.db");
    }

    [HttpPost("restore"), RequestSizeLimit(500_000_000)]
    public async Task<IActionResult> Restore(CancellationToken ct)
    {
        if (_data is null) return NotFound();
        return await _data.Restore(Request.Body, ct) is { } problem
            ? Problem(problem, statusCode: StatusCodes.Status400BadRequest)
            : NoContent();
    }

    [HttpPost("backup-folder")]
    public IActionResult OpenBackupFolder()
    {
        if (services.GetService<DesktopOptions>() is not { } options) return NotFound();
        Process.Start(new ProcessStartInfo(options.BackupFolder) { UseShellExecute = true });
        return NoContent();
    }
}
