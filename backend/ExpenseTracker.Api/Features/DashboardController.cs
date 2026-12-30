using System.ComponentModel.DataAnnotations;
using ExpenseTracker.Api.Data;
using ExpenseTracker.Api.Infrastructure;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace ExpenseTracker.Api.Features;

public record CategoryTotal(Guid CategoryId, string Name, decimal Total);

public record MonthTotal(DateOnly Month, decimal Total);

public record DashboardResponse(decimal Total, decimal PreviousTotal, int Count, IReadOnlyList<CategoryTotal> ByCategory, IReadOnlyList<MonthTotal> Trend);

public class DashboardController(AppDbContext db) : AppController
{
    private const int TrendMonths = 6;

    [HttpGet]
    public async Task<DashboardResponse> Get(
        [Required, SaneDate] DateOnly? month, [Required, Currency] string currency, CancellationToken ct)
    {
        var start = new DateOnly(month!.Value.Year, month.Value.Month, 1);
        var end = start.AddMonths(1);
        var trendStart = start.AddMonths(1 - TrendMonths);
        var expenses = db.Expenses.Where(e => e.Currency == currency && e.Date < end);

        var totals = await expenses.Where(e => e.Date >= trendStart)
            .GroupBy(e => new { e.Date.Year, e.Date.Month })
            .Select(g => new { g.Key.Year, g.Key.Month, Total = g.Sum(e => e.Amount), Count = g.Count() })
            .ToDictionaryAsync(g => new DateOnly(g.Year, g.Month, 1), ct);

        var byCategory = await expenses.Where(e => e.Date >= start)
            .GroupBy(e => new { e.CategoryId, e.Category.Name })
            .Select(g => new { g.Key.CategoryId, g.Key.Name, Total = g.Sum(e => e.Amount) })
            .OrderByDescending(g => g.Total)
            .ToListAsync(ct);

        var trend = Enumerable.Range(0, TrendMonths)
            .Select(i => trendStart.AddMonths(i))
            .Select(m => new MonthTotal(m, totals.GetValueOrDefault(m)?.Total ?? 0))
            .ToList();

        return new(trend[^1].Total, trend[^2].Total, totals.GetValueOrDefault(start)?.Count ?? 0,
            [.. byCategory.Select(c => new CategoryTotal(c.CategoryId, c.Name, c.Total))], trend);
    }
}
