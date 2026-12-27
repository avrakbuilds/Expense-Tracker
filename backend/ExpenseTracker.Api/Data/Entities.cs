using Microsoft.AspNetCore.Identity;

namespace ExpenseTracker.Api.Data;

public class AppUser : IdentityUser<Guid>
{
    /// <summary>Null means the currency used most often.</summary>
    public string? DefaultCurrency { get; set; }
    public List<Category> Categories { get; set; } = [];
}

public class Category
{
    public static readonly string[] Starter =
        ["Groceries", "Dining out", "Transport", "Housing", "Utilities", "Health", "Entertainment", "Shopping"];

    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public required string Name { get; set; }
}

public class Expense
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public decimal Amount { get; set; }
    public required string Currency { get; set; }
    public DateOnly Date { get; set; }
    public Guid CategoryId { get; set; }
    public Category Category { get; set; } = null!;
    public PaymentMethod PaymentMethod { get; set; }
    public string? Note { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class Budget
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid CategoryId { get; set; }
    public Category Category { get; set; } = null!;

    /// <summary>Always the first day of the month.</summary>
    public DateOnly Month { get; set; }
    public required string Currency { get; set; }
    public decimal Amount { get; set; }
}

public enum PaymentMethod { Cash, Card, BankTransfer, Upi, Wallet, Other }
