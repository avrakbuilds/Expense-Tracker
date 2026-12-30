using System.Net;
using System.Net.Http.Json;
using System.Text;
using ExpenseTracker.Api.Features;
using ExpenseTracker.Api.Infrastructure;

namespace ExpenseTracker.Tests;

[Collection("api")]
public class ExpenseTests(ApiFixture api)
{
    [Fact]
    public async Task Create_edit_and_delete()
    {
        var user = await api.NewUser();
        var created = await user.AddExpense(1234.56m, "INR", note: "  weekly shop ");
        Assert.Equal((1234.56m, "weekly shop", "Groceries"), (created.Amount, created.Note, created.CategoryName));

        var url = $"/api/expenses/{created.Id}";
        var response = await user.Send(HttpMethod.Put, url, new
        {
            amount = 99.99, currency = "EUR", date = "2026-11-30", categoryId = await user.CategoryId("Transport"), paymentMethod = "Upi",
        });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var edited = await user.Get<ExpenseResponse>(url);
        Assert.Equal((created.Id, 99.99m, "EUR", "Transport", null), (edited.Id, edited.Amount, edited.Currency, edited.CategoryName, edited.Note));

        Assert.Equal(HttpStatusCode.NoContent, (await user.Send(HttpMethod.Delete, url)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await user.Http.GetAsync(url)).StatusCode);
    }

    [Theory]
    [InlineData("0", "USD", "2026-12-05", "Cash", "Amount")]
    [InlineData("-5", "USD", "2026-12-05", "Cash", "Amount")]
    [InlineData("1.005", "USD", "2026-12-05", "Cash", "Amount")]
    [InlineData("1000000000000", "USD", "2026-12-05", "Cash", "Amount")]
    [InlineData("1", "XYZ", "2026-12-05", "Cash", "Currency")]
    [InlineData("1", "USD", null, "Cash", "Date")]
    [InlineData("1", "USD", "2026-12-05", null, "PaymentMethod")]
    public async Task Bad_input_names_the_field(string amount, string currency, string? date, string? paymentMethod, string field)
    {
        var user = await api.NewUser();
        var body = new Dictionary<string, object?>
        {
            ["amount"] = decimal.Parse(amount, System.Globalization.CultureInfo.InvariantCulture),
            ["currency"] = currency, ["categoryId"] = await user.CategoryId(),
        };
        if (date is not null) body["date"] = date;
        if (paymentMethod is not null) body["paymentMethod"] = paymentMethod;

        var response = await user.Send(HttpMethod.Post, "/api/expenses", body);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<Microsoft.AspNetCore.Mvc.ValidationProblemDetails>();
        Assert.Contains(field, problem!.Errors.Keys, StringComparer.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Filters_sorting_and_paging()
    {
        var user = await api.NewUser();
        await user.AddExpense(10, "USD", "2026-12-01", "Groceries", "milk 50% off");
        await user.AddExpense(30, "USD", "2026-12-02", "Transport", "taxi");
        await user.AddExpense(20, "EUR", "2026-11-15", "Transport", "tram");

        async Task<string> Amounts(string query) => string.Join(",",
            (await user.Get<PagedResponse<ExpenseResponse>>($"/api/expenses?{query}")).Items.Select(e => e.Amount.ToString("0")));

        Assert.Equal("30,10,20", await Amounts(""));
        Assert.Equal("10,20,30", await Amounts("sort=Amount&descending=false"));
        Assert.Equal("10,30,20", await Amounts("sort=Category&descending=false"));
        Assert.Equal("30,20", await Amounts("search=TRANSPORT"));
        Assert.Equal("10", await Amounts("search=%25"));
        Assert.Equal("20", await Amounts("currency=EUR"));
        Assert.Equal("30,10", await Amounts("from=2026-12-01&to=2026-12-02"));
        Assert.Equal("30,20", await Amounts($"categoryId={await user.CategoryId("Transport")}"));
        Assert.Equal("", await Amounts("paymentMethod=Cash"));

        var second = await user.Get<PagedResponse<ExpenseResponse>>("/api/expenses?page=2&pageSize=2");
        Assert.Equal((1, 3), (second.Items.Count, second.Total));
        var past = await user.Get<PagedResponse<ExpenseResponse>>("/api/expenses?page=9&pageSize=2");
        Assert.Equal((0, 3), (past.Items.Count, past.Total));
        Assert.Equal(HttpStatusCode.BadRequest, (await user.Http.GetAsync("/api/expenses?pageSize=1000")).StatusCode);
    }

    [Fact]
    public async Task Export_applies_filters_and_neutralises_formulas()
    {
        var user = await api.NewUser();
        await user.AddExpense(1234.5m, "USD", "2026-12-01", note: "=HYPERLINK(\"http://evil\")");
        await user.AddExpense(5, "EUR", "2026-12-02", note: "café");

        var bytes = await user.Http.GetByteArrayAsync("/api/expenses/export?currency=USD");

        Assert.Equal(Encoding.UTF8.Preamble.ToArray(), bytes[..3]);
        Assert.Equal(
            "Date,Category,Amount,Currency,Payment method,Note\r\n" +
            "2026-12-01,\"Groceries\",1234.50,USD,Card,\"'=HYPERLINK(\"\"http://evil\"\")\"\r\n",
            Encoding.UTF8.GetString(bytes[3..]));
    }

    [Theory]
    [InlineData("=1+1", "\"'=1+1\"")]
    [InlineData("+1", "\"'+1\"")]
    [InlineData("-1", "\"'-1\"")]
    [InlineData("@SUM(A1)", "\"'@SUM(A1)\"")]
    [InlineData("\t=1", "\"'\t=1\"")]
    [InlineData("a=b, \"c\"", "\"a=b, \"\"c\"\"\"")]
    [InlineData(null, "\"\"")]
    public void Csv_text(string? input, string expected) => Assert.Equal(expected, Csv.Text(input));
}
