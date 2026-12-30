namespace ExpenseTracker.Api.Infrastructure;

public static class Csv
{
    /// <summary>Quotes user text, first stopping spreadsheets from running it as a formula.</summary>
    public static string Text(string? value)
    {
        value ??= "";
        if (value.TrimStart() is ['=' or '+' or '-' or '@', ..]) value = "'" + value;
        return $"\"{value.Replace("\"", "\"\"")}\"";
    }
}
