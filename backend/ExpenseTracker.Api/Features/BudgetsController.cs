using System.ComponentModel.DataAnnotations;
using ExpenseTracker.Api.Data;
using ExpenseTracker.Api.Infrastructure;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace ExpenseTracker.Api.Features;

public record BudgetRequest(Guid CategoryId, [SaneDate] DateOnly Month, [Required, Currency] string Currency, [Money] decimal Amount);

public record BudgetAmountRequest([Money] decimal Amount);

public enum BudgetStatus { Ok, Warning, Over }

public record BudgetResponse(Guid Id, Guid CategoryId, string CategoryName, string Currency, decimal Amount, decimal Spent)
{
    public BudgetStatus Status =>
        Spent > Amount ? BudgetStatus.Over : Spent >= Amount * 0.8m ? BudgetStatus.Warning : BudgetStatus.Ok;
}

public class BudgetsController(AppDbContext db) : AppController
{
    [HttpGet]
    public Task<List<BudgetResponse>> List([Required, SaneDate] DateOnly? month, CancellationToken ct)
    {
        var start = FirstDay(month!.Value);
        var end = start.AddMonths(1);
        return db.Budgets.Where(b => b.Month == start)
            .OrderBy(b => b.Category.Name).ThenBy(b => b.Currency)
            .Select(b => new BudgetResponse(b.Id, b.CategoryId, b.Category.Name, b.Currency, b.Amount,
                db.Expenses.Where(e => e.CategoryId == b.CategoryId && e.Currency == b.Currency && e.Date >= start && e.Date < end)
                    .Sum(e => e.Amount)))
            .ToListAsync(ct);
    }

    [HttpPost]
    public async Task<IActionResult> Create(BudgetRequest request, CancellationToken ct)
    {
        if (!await db.Categories.AnyAsync(c => c.Id == request.CategoryId, ct))
            return Invalid("categoryId", "Choose one of your categories.");

        var budget = new Budget
        {
            UserId = db.CurrentUserId,
            CategoryId = request.CategoryId,
            Month = FirstDay(request.Month),
            Currency = request.Currency,
            Amount = request.Amount,
        };
        db.Budgets.Add(budget);
        return await db.TrySaveAsync(ct)
            ? StatusCode(StatusCodes.Status201Created, new { budget.Id })
            : Conflict("That category already has a budget in this currency for this month.");
    }

    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(Guid id, BudgetAmountRequest request, CancellationToken ct) =>
        await db.Budgets.Where(b => b.Id == id).ExecuteUpdateAsync(s => s.SetProperty(b => b.Amount, request.Amount), ct) == 0
            ? NotFound() : NoContent();

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct) =>
        await db.Budgets.Where(b => b.Id == id).ExecuteDeleteAsync(ct) == 0 ? NotFound() : NoContent();

    private static DateOnly FirstDay(DateOnly date) => new(date.Year, date.Month, 1);
}
