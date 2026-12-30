using System.Net;
using ClosedXML.Excel;

namespace ExpenseTracker.Tests;

[Collection("api")]
public class ReportTests(ApiFixture api)
{
    [Fact]
    public async Task Report_figures_match_the_expenses()
    {
        var user = await api.NewUser();
        await user.Send(HttpMethod.Post, "/api/categories", new { name = "Food*" });
        await user.Send(HttpMethod.Post, "/api/categories", new { name = "Food \"extra\"" });
        await user.AddExpense(100, "USD", "2025-11-30", "Transport");
        await user.AddExpense(40, "USD", "2025-11-01", "Food*", "=1+1");
        await user.AddExpense(7, "USD", "2025-11-02", "Food \"extra\"");
        await user.AddExpense(50, "USD", "2025-10-31", "Transport");
        await user.AddExpense(999, "USD", "2025-12-01", "Transport");
        await user.AddExpense(5000, "INR", "2025-11-05", "Transport");
        await user.Send(HttpMethod.Post, "/api/budgets",
            new { categoryId = await user.CategoryId("Transport"), month = "2025-11-01", currency = "USD", amount = 90 });

        using var book = await Open(user, "2025-11-15");
        var summary = book.Worksheet("Summary");

        // Cached results, because that is what Excel shows for a downloaded file.
        XLCellValue Figure(string currency, string label)
        {
            var band = summary.CellsUsed(c => c.CachedValue.ToString() == $"Spending in {currency}").Single().Address.RowNumber;
            var column = summary.Row(band + 1).CellsUsed(c => c.CachedValue.ToString() == label).Single().Address.ColumnNumber;
            return summary.Cell(band + 2, column).CachedValue;
        }
        Assert.Equal(147d, Figure("USD", "Total spent"));
        Assert.Equal(50d, Figure("USD", "Month before"));
        Assert.Equal(1.94, Figure("USD", "Change").GetNumber(), 6);
        Assert.Equal(4.9, Figure("USD", "Daily average").GetNumber(), 6);
        Assert.Equal("Transport", Figure("USD", "Biggest category"));
        Assert.Equal(1d, Figure("USD", "Budgets exceeded"));
        Assert.Equal(5000d, Figure("INR", "Total spent"));
        Assert.Equal(0d, Figure("INR", "Budgets exceeded"));

        // The wildcard in "Food*" must not also count the other Food category.
        Assert.Equal(40d, summary.CellsUsed(c => c.CachedValue.ToString() == "Food*").First().CellRight().CachedValue);
        Assert.Equal(7d, summary.CellsUsed(c => c.CachedValue.ToString() == "Food \"extra\"").First().CellRight().CachedValue);

        var budget = book.Worksheet("Budgets").Row(4);
        Assert.Equal((100d, "Over budget"), (budget.Cell(5).CachedValue.GetNumber(), budget.Cell(8).CachedValue.GetText()));

        var note = book.Worksheet("Expenses").CellsUsed(c => c.CachedValue.ToString() == "=1+1").Single();
        Assert.False(note.HasFormula);
        Assert.DoesNotContain(book.Worksheets.SelectMany(s => s.CellsUsed()), c => c.CachedValue.IsError);
    }

    [Fact]
    public async Task Report_works_without_budgets_and_holds_only_own_data()
    {
        var (a, b) = (await api.NewUser(), await api.NewUser());
        await b.AddExpense(note: "private to b");
        Assert.Equal(HttpStatusCode.NotFound, (await a.Http.GetAsync("/api/expenses/report?month=2026-12-01")).StatusCode);

        await a.AddExpense(note: "mine");
        using var book = await Open(a, "2026-12-01");
        Assert.Equal(["Summary", "Monthly", "Budgets", "Expenses"], book.Worksheets.Select(s => s.Name));
        Assert.Equal(2, book.Worksheet("Expenses").RowsUsed().Count());
        Assert.Equal("mine", book.Worksheet("Expenses").Cell("F2").GetString());
    }

    private static async Task<XLWorkbook> Open(ApiClient user, string month) =>
        new(new MemoryStream(await user.Http.GetByteArrayAsync($"/api/expenses/report?month={month}")));
}
