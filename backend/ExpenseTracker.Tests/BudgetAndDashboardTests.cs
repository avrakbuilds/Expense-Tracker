using System.Net;
using ExpenseTracker.Api.Features;

namespace ExpenseTracker.Tests;

[Collection("api")]
public class BudgetAndDashboardTests(ApiFixture api)
{
    [Fact]
    public async Task Category_names_are_unique_and_used_categories_stay()
    {
        var user = await api.NewUser();
        Assert.Equal(8, (await user.Get<List<CategoryResponse>>("/api/categories")).Count);
        Assert.Equal(HttpStatusCode.Conflict, (await user.Send(HttpMethod.Post, "/api/categories", new { name = " groceries " })).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await user.Send(HttpMethod.Post, "/api/categories", new { name = "Pets" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await user.Send(HttpMethod.Post, "/api/categories", new { name = "  " })).StatusCode);

        await user.AddExpense();
        await AddBudget(user, 50, "USD", "Pets");
        Assert.Equal(HttpStatusCode.Conflict, (await user.Send(HttpMethod.Delete, $"/api/categories/{await user.CategoryId()}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await user.Send(HttpMethod.Delete, $"/api/categories/{await user.CategoryId("Pets")}")).StatusCode);
        Assert.Empty(await user.Get<List<BudgetResponse>>("/api/budgets?month=2026-12-01"));
    }

    [Theory]
    [InlineData("79.99", BudgetStatus.Ok)]
    [InlineData("80", BudgetStatus.Warning)]
    [InlineData("100", BudgetStatus.Warning)]
    [InlineData("100.01", BudgetStatus.Over)]
    public async Task Budget_status_follows_spending(string spent, BudgetStatus expected)
    {
        var user = await api.NewUser();
        await user.AddExpense(decimal.Parse(spent, System.Globalization.CultureInfo.InvariantCulture));
        await AddBudget(user, 100, "USD");
        Assert.Equal(expected, Assert.Single(await user.Get<List<BudgetResponse>>("/api/budgets?month=2026-12-20")).Status);
    }

    [Fact]
    public async Task Budgets_count_only_their_own_month_currency_and_category()
    {
        var user = await api.NewUser();
        await user.AddExpense(40, "USD", "2026-12-01");
        await user.AddExpense(2, "USD", "2026-12-31");
        await user.AddExpense(500, "USD", "2026-11-30");
        await user.AddExpense(500, "USD", "2027-01-01");
        await user.AddExpense(500, "INR", "2026-12-10");
        await user.AddExpense(500, "USD", "2026-12-10", "Transport");

        await AddBudget(user, 100, "USD");
        Assert.Equal(HttpStatusCode.Conflict, (await AddBudget(user, 200, "USD")).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await AddBudget(user, 1000, "INR")).StatusCode);

        var budgets = await user.Get<List<BudgetResponse>>("/api/budgets?month=2026-12-01");
        Assert.Equal([("INR", 500m), ("USD", 42m)], budgets.Select(b => (b.Currency, b.Spent)));

        await user.Send(HttpMethod.Put, $"/api/budgets/{budgets[1].Id}", new { amount = 41 });
        Assert.Equal(BudgetStatus.Over, (await user.Get<List<BudgetResponse>>("/api/budgets?month=2026-12-01"))[1].Status);
    }

    [Fact]
    public async Task Dashboard_never_mixes_currencies_and_fills_empty_months()
    {
        var user = await api.NewUser();
        await user.AddExpense(10, "USD", "2026-12-01");
        await user.AddExpense(25, "USD", "2026-12-31", "Transport");
        await user.AddExpense(7, "USD", "2026-11-10");
        await user.AddExpense(3, "USD", "2026-07-01");
        await user.AddExpense(100, "USD", "2026-06-30");
        await user.AddExpense(9999, "INR", "2026-12-02");
        await user.AddExpense(100, "USD", "2027-01-01");

        var d = await user.Get<DashboardResponse>("/api/dashboard?month=2026-12-24&currency=USD");

        Assert.Equal((35m, 7m, 2), (d.Total, d.PreviousTotal, d.Count));
        Assert.Equal([("Transport", 25m), ("Groceries", 10m)], d.ByCategory.Select(c => (c.Name, c.Total)));
        Assert.Equal([3m, 0m, 0m, 0m, 7m, 35m], d.Trend.Select(t => t.Total));
        Assert.Equal(new DateOnly(2026, 7, 1), d.Trend[0].Month);
        Assert.Equal(["USD", "INR"], await user.Get<List<string>>("/api/expenses/currencies"));
    }

    private static async Task<HttpResponseMessage> AddBudget(ApiClient user, decimal amount, string currency, string category = "Groceries") =>
        await user.Send(HttpMethod.Post, "/api/budgets",
            new { categoryId = await user.CategoryId(category), month = "2026-12-15", currency, amount });
}
