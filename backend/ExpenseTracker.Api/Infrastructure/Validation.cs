using System.ComponentModel.DataAnnotations;

namespace ExpenseTracker.Api.Infrastructure;

public class MoneyAttribute : ValidationAttribute
{
    public override bool IsValid(object? value) =>
        value is decimal d && d is >= 0.01m and <= 999_999_999_999.99m && decimal.Round(d, 2) == d;

    public override string FormatErrorMessage(string name) =>
        $"{name} must be between 0.01 and 999,999,999,999.99 with at most two decimals.";
}

public class CurrencyAttribute : ValidationAttribute
{
    // Mirrored in frontend/src/lib/money.ts. Three-decimal currencies are left out: amounts are stored with two.
    private static readonly HashSet<string> Codes =
    [
        "AED", "AUD", "BRL", "CAD", "CHF", "CNY", "DKK", "EUR", "GBP", "HKD",
        "INR", "JPY", "MXN", "NOK", "NZD", "SEK", "SGD", "THB", "USD", "ZAR",
    ];

    public override bool IsValid(object? value) => value is null || (value is string s && Codes.Contains(s));

    public override string FormatErrorMessage(string name) => $"{name} is not a supported currency code.";
}

public class SaneDateAttribute : ValidationAttribute
{
    public override bool IsValid(object? value) => value is null || value is DateOnly { Year: >= 1970 and <= 2100 };

    public override string FormatErrorMessage(string name) => $"{name} must be between 1970 and 2100.";
}
