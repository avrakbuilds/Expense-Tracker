using System.Net;
using ExpenseTracker.Api.Features;

namespace ExpenseTracker.Tests;

/// <summary>User A must never see or change what belongs to user B.</summary>
[Collection("api")]
public class IsolationTests(ApiFixture api)
{
    [Fact]
    public async Task Expenses_are_private()
    {
        var (a, b) = (await api.NewUser(), await api.NewUser());
        var secret = await b.AddExpense(note: "private to b");
        var url = $"/api/expenses/{secret.Id}";
        var edit = new { amount = 1, currency = "USD", date = "2026-12-05", categoryId = await a.CategoryId(), paymentMethod = "Cash" };

        Assert.Equal(HttpStatusCode.NotFound, (await a.Http.GetAsync(url)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await a.Send(HttpMethod.Put, url, edit)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await a.Send(HttpMethod.Delete, url)).StatusCode);

        Assert.Equal(0, (await a.Get<PagedResponse<ExpenseResponse>>("/api/expenses")).Total);
        Assert.Empty(await a.Get<List<string>>("/api/expenses/currencies"));
        Assert.DoesNotContain("private to b", await a.Http.GetStringAsync("/api/expenses/export"));
        Assert.Equal(0, (await a.Get<DashboardResponse>("/api/dashboard?month=2026-12-01&currency=USD")).Total);
        Assert.Equal(secret, await b.Get<ExpenseResponse>(url));
    }

    [Fact]
    public async Task Another_users_category_cannot_be_used_or_changed()
    {
        var (a, b) = (await api.NewUser(), await api.NewUser());
        var theirs = await b.CategoryId();
        var mine = await a.AddExpense();
        var expense = new { amount = 1, currency = "USD", date = "2026-12-05", categoryId = theirs, paymentMethod = "Cash" };

        Assert.Equal(HttpStatusCode.BadRequest, (await a.Send(HttpMethod.Post, "/api/expenses", expense)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.Send(HttpMethod.Put, $"/api/expenses/{mine.Id}", expense)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.Send(HttpMethod.Post, "/api/budgets",
            new { categoryId = theirs, month = "2026-12-01", currency = "USD", amount = 5 })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await a.Send(HttpMethod.Put, $"/api/categories/{theirs}", new { name = "Mine" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await a.Send(HttpMethod.Delete, $"/api/categories/{theirs}")).StatusCode);
        Assert.Equal(theirs, await b.CategoryId());
    }

    [Fact]
    public async Task Budgets_are_private()
    {
        var (a, b) = (await api.NewUser(), await api.NewUser());
        await b.Send(HttpMethod.Post, "/api/budgets",
            new { categoryId = await b.CategoryId(), month = "2026-12-01", currency = "USD", amount = 100 });
        var budget = Assert.Single(await b.Get<List<BudgetResponse>>("/api/budgets?month=2026-12-01"));

        Assert.Empty(await a.Get<List<BudgetResponse>>("/api/budgets?month=2026-12-01"));
        Assert.Equal(HttpStatusCode.NotFound, (await a.Send(HttpMethod.Put, $"/api/budgets/{budget.Id}", new { amount = 1 })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await a.Send(HttpMethod.Delete, $"/api/budgets/{budget.Id}")).StatusCode);
        Assert.Equal(budget, Assert.Single(await b.Get<List<BudgetResponse>>("/api/budgets?month=2026-12-01")));
    }

    [Fact]
    public async Task A_user_id_in_the_body_is_ignored()
    {
        var (a, b) = (await api.NewUser(), await api.NewUser());
        var id = Guid.NewGuid();
        var response = await a.Send(HttpMethod.Post, "/api/expenses", new
        {
            id, userId = Guid.NewGuid(), amount = 1, currency = "USD", date = "2026-12-05",
            categoryId = await a.CategoryId(), paymentMethod = "Cash",
        });

        response.EnsureSuccessStatusCode();
        var saved = Assert.Single((await a.Get<PagedResponse<ExpenseResponse>>("/api/expenses")).Items);
        Assert.NotEqual(id, saved.Id);
        Assert.Equal(0, (await b.Get<PagedResponse<ExpenseResponse>>("/api/expenses")).Total);
    }
}
