using System.ComponentModel.DataAnnotations;
using System.Globalization;
using System.Linq.Expressions;
using System.Text;
using System.Text.RegularExpressions;
using ExpenseTracker.Api.Data;
using ExpenseTracker.Api.Infrastructure;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace ExpenseTracker.Api.Features;

// PaymentMethod is nullable so that leaving it out is an error, not a silent "Cash".
public record ExpenseRequest(
    [Money] decimal Amount,
    [Required, Currency] string Currency,
    [SaneDate] DateOnly Date,
    Guid CategoryId,
    [Required] PaymentMethod? PaymentMethod,
    [StringLength(500)] string? Note);

public record ExpenseResponse(
    Guid Id, decimal Amount, string Currency, DateOnly Date, Guid CategoryId, string CategoryName, PaymentMethod PaymentMethod, string? Note);

public record PagedResponse<T>(IReadOnlyList<T> Items, int Total);

public enum ExpenseSort { Date, Amount, Category }

public record ExpenseFilter
{
    [StringLength(100)] public string? Search { get; init; }
    public Guid? CategoryId { get; init; }
    public PaymentMethod? PaymentMethod { get; init; }
    [Currency] public string? Currency { get; init; }
    public DateOnly? From { get; init; }
    public DateOnly? To { get; init; }
    public ExpenseSort Sort { get; init; } = ExpenseSort.Date;
    public bool Descending { get; init; } = true;
}

public class ExpensesController(AppDbContext db) : AppController
{
    private static readonly Expression<Func<Expense, ExpenseResponse>> ToResponse = e =>
        new ExpenseResponse(e.Id, e.Amount, e.Currency, e.Date, e.CategoryId, e.Category.Name, e.PaymentMethod, e.Note);

    [HttpGet]
    public async Task<PagedResponse<ExpenseResponse>> List(
        [FromQuery] ExpenseFilter filter,
        [Range(1, 1_000_000)] int page = 1,
        [Range(1, 100)] int pageSize = 20,
        CancellationToken ct = default)
    {
        var query = Apply(filter);
        var items = await query.Skip((page - 1) * pageSize).Take(pageSize).Select(ToResponse).ToListAsync(ct);
        return new(items, await query.CountAsync(ct));
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<ExpenseResponse>> Get(Guid id, CancellationToken ct) =>
        await db.Expenses.Where(e => e.Id == id).Select(ToResponse).FirstOrDefaultAsync(ct) is { } expense ? expense : NotFound();

    /// <summary>Currencies this user has spent in, most used first.</summary>
    [HttpGet("currencies")]
    public Task<List<string>> Currencies(CancellationToken ct) =>
        db.Expenses.GroupBy(e => e.Currency).OrderByDescending(g => g.Count()).ThenBy(g => g.Key).Select(g => g.Key).ToListAsync(ct);

    [HttpPost]
    public async Task<ActionResult<ExpenseResponse>> Create(ExpenseRequest request, CancellationToken ct)
    {
        var expense = new Expense { UserId = db.CurrentUserId, Currency = request.Currency, CreatedAt = DateTime.UtcNow };
        db.Expenses.Add(expense);
        return await Save(expense, request, ct) ?? CreatedAtAction(nameof(Get), new { id = expense.Id }, ToResponse.Compile()(expense));
    }

    [HttpPut("{id:guid}")]
    public async Task<ActionResult<ExpenseResponse>> Update(Guid id, ExpenseRequest request, CancellationToken ct)
    {
        var expense = await db.Expenses.FirstOrDefaultAsync(e => e.Id == id, ct);
        if (expense is null) return NotFound();
        return await Save(expense, request, ct) ?? Ok(ToResponse.Compile()(expense));
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct) =>
        await db.Expenses.Where(e => e.Id == id).ExecuteDeleteAsync(ct) == 0 ? NotFound() : NoContent();

    [HttpGet("export")]
    public async Task<FileContentResult> Export([FromQuery] ExpenseFilter filter, CancellationToken ct)
    {
        // shortcut: the whole file is built in memory, stream it if users reach hundreds of thousands of expenses
        var csv = new StringBuilder("Date,Category,Amount,Currency,Payment method,Note\r\n");
        await foreach (var e in Apply(filter).Select(ToResponse).AsAsyncEnumerable().WithCancellation(ct))
        {
            csv.Append(CultureInfo.InvariantCulture,
                $"{e.Date:yyyy-MM-dd},{Csv.Text(e.CategoryName)},{e.Amount:0.00},{e.Currency},{e.PaymentMethod},{Csv.Text(e.Note)}\r\n");
        }
        // Excel needs the byte order mark to read the file as UTF-8.
        return File([.. Encoding.UTF8.Preamble, .. Encoding.UTF8.GetBytes(csv.ToString())], "text/csv", "expenses.csv");
    }

    /// <summary>An Excel workbook of everything the user has recorded, whatever filters are on screen.</summary>
    [HttpGet("report")]
    public async Task<ActionResult> Report([Required, SaneDate] DateOnly? month, CancellationToken ct)
    {
        // shortcut: built in memory, make it a background job if users reach tens of thousands of expenses
        var expenses = await Apply(new()).Select(ToResponse).ToListAsync(ct);
        if (expenses.Count == 0) return Problem("There are no expenses to export yet.", statusCode: StatusCodes.Status404NotFound);

        var budgets = await db.Budgets.AsNoTracking().Include(b => b.Category)
            .OrderByDescending(b => b.Month).ThenBy(b => b.Category.Name).ThenBy(b => b.Currency).ToListAsync(ct);
        var start = new DateOnly(month!.Value.Year, month.Value.Month, 1);
        return File(ExpenseReport.Build(expenses, budgets, start),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", $"expenses-{start:yyyy-MM}.xlsx");
    }

    /// <summary>Returns null on success, otherwise the error to send.</summary>
    private async Task<ActionResult?> Save(Expense expense, ExpenseRequest request, CancellationToken ct)
    {
        var category = await db.Categories.FirstOrDefaultAsync(c => c.Id == request.CategoryId, ct);
        if (category is null) return Invalid("categoryId", "Choose one of your categories.");

        expense.Amount = request.Amount;
        expense.Currency = request.Currency;
        expense.Date = request.Date;
        expense.Category = category;
        expense.PaymentMethod = request.PaymentMethod!.Value;
        expense.Note = string.IsNullOrWhiteSpace(request.Note) ? null : request.Note.Trim();

        return await db.TrySaveAsync(ct) ? null : Conflict("That category was just deleted. Choose another one.");
    }

    private IQueryable<Expense> Apply(ExpenseFilter f)
    {
        var query = db.Expenses.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(f.Search))
        {
            // Like, because Contains is case-sensitive in SQLite. The escapes make wildcards match literally.
            var search = $"%{Regex.Replace(f.Search.Trim(), @"[\\%_\[]", @"\$0")}%";
            query = query.Where(e => EF.Functions.Like(e.Note!, search, @"\") || EF.Functions.Like(e.Category.Name, search, @"\"));
        }
        if (f.CategoryId is { } categoryId) query = query.Where(e => e.CategoryId == categoryId);
        if (f.PaymentMethod is { } method) query = query.Where(e => e.PaymentMethod == method);
        if (f.Currency is { } currency) query = query.Where(e => e.Currency == currency);
        if (f.From is { } from) query = query.Where(e => e.Date >= from);
        if (f.To is { } to) query = query.Where(e => e.Date <= to);

        var sorted = (f.Sort, f.Descending) switch
        {
            (ExpenseSort.Amount, true) => query.OrderByDescending(e => e.Amount),
            (ExpenseSort.Amount, false) => query.OrderBy(e => e.Amount),
            (ExpenseSort.Category, true) => query.OrderByDescending(e => e.Category.Name),
            (ExpenseSort.Category, false) => query.OrderBy(e => e.Category.Name),
            (_, true) => query.OrderByDescending(e => e.Date),
            (_, false) => query.OrderBy(e => e.Date),
        };
        // The Id makes the order total, so no row repeats or disappears between pages.
        return sorted.ThenByDescending(e => e.Date).ThenByDescending(e => e.CreatedAt).ThenBy(e => e.Id);
    }
}
