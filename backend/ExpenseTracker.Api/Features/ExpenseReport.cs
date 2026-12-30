using ClosedXML.Excel;
using ExpenseTracker.Api.Data;

namespace ExpenseTracker.Api.Features;

/// <summary>
/// Builds the Excel report. Every figure is a formula over the Expenses and Budgets tables, so editing a row
/// updates the rest. Currencies get separate sections and are never added together.
/// </summary>
public class ExpenseReport
{
    private const int FirstBudgetRow = 4;
    private const int Months = 12;
    private const int FirstMonthColumn = 2;
    private const int TotalColumn = FirstMonthColumn + Months;
    private const string MonthFormat = "mmm yyyy";
    private const string SelectedMonth = "Summary!$C$3";

    private static readonly XLColor Green = XLColor.FromHtml("#17573C");
    private static readonly XLColor PaleGreen = XLColor.FromHtml("#E4EFE9");
    private static readonly XLColor Muted = XLColor.FromHtml("#5F6B65");
    private static readonly XLColor Line = XLColor.FromHtml("#D5DCD8");

    private readonly int _lastExpenseRow;
    private readonly int _lastBudgetRow;

    private ExpenseReport(int expenses, int budgets)
    {
        _lastExpenseRow = 1 + expenses;
        _lastBudgetRow = FirstBudgetRow - 1 + budgets;
    }

    /// <param name="month">First day of the month the report opens on, and the last month in the Monthly sheet.</param>
    public static byte[] Build(IReadOnlyList<ExpenseResponse> expenses, IReadOnlyList<Budget> budgets, DateOnly month) =>
        new ExpenseReport(expenses.Count, budgets.Count).Create(expenses, budgets, month);

    private byte[] Create(IReadOnlyList<ExpenseResponse> expenses, IReadOnlyList<Budget> budgets, DateOnly month)
    {
        using var book = new XLWorkbook();
        var summary = book.AddWorksheet("Summary");
        var monthly = book.AddWorksheet("Monthly");
        AddBudgets(book.AddWorksheet("Budgets"), budgets);
        AddExpenses(book.AddWorksheet("Expenses"), expenses);

        var currencies = expenses.GroupBy(e => e.Currency)
            .OrderByDescending(g => g.Count()).ThenBy(g => g.Key)
            .Select(g => (Code: g.Key, Categories: g.GroupBy(e => e.CategoryName)
                .OrderByDescending(c => c.Where(e => e.Date >= month && e.Date < month.AddMonths(1)).Sum(e => e.Amount))
                .ThenByDescending(c => c.Sum(e => e.Amount))
                .Select(c => c.Key).ToList()))
            .ToList();

        AddMonthly(monthly, currencies, month);
        AddSummary(summary, currencies, month, budgets.Count > 0);

        foreach (var sheet in book.Worksheets)
        {
            sheet.PageSetup.PageOrientation = XLPageOrientation.Landscape;
            sheet.PageSetup.FitToPages(1, 0);
        }

        using var stream = new MemoryStream();
        // Downloaded files open in Protected View, where Excel shows stored results and calculates nothing.
        book.SaveAs(stream, new SaveOptions { EvaluateFormulasBeforeSaving = true });
        return stream.ToArray();
    }

    private void AddSummary(
        IXLWorksheet sheet, List<(string Code, List<string> Categories)> currencies, DateOnly month, bool hasBudgets)
    {
        Prepare(sheet, "Expense report");
        sheet.Column(1).Width = 2;
        sheet.Columns(2, 7).Width = 20;

        sheet.Cell("B3").SetValue("Month").Style.Font.SetBold();
        var picker = sheet.Cell("C3").SetValue(ToDate(month));
        picker.Style.NumberFormat.SetFormat(MonthFormat).Font.SetBold().Fill.SetBackgroundColor(PaleGreen)
            .Alignment.SetHorizontal(XLAlignmentHorizontalValues.Center)
            .Border.SetOutsideBorder(XLBorderStyleValues.Thin).Border.SetOutsideBorderColor(Green);
        picker.CreateDataValidation().List($"=Monthly!$B$4:${XLHelper.GetColumnLetterFromNumber(TotalColumn - 1)}$4");
        sheet.Cell("D3").SetValue("Pick another month here and every figure updates.").Style.Font.SetFontColor(Muted);

        var row = 5;
        foreach (var (code, categories) in currencies)
        {
            Band(sheet.Range(row, 2, row, 7), $"Spending in {code}");
            var (labels, values, first) = (row + 1, row + 2, row + 5);
            var last = first + categories.Count - 1;
            var total = $"$B${values}";
            var money = MoneyFormat(code);

            var budgetsOver = hasBudgets
                ? $"COUNTIFS({BudgetColumn("A")},{SelectedMonth},{BudgetColumn("C")},\"{code}\",{BudgetColumn("H")},\"Over budget\")"
                : "0";
            (string Label, string Formula, string Format)[] figures =
            [
                ("Total spent", Spent(code, SelectedMonth), money),
                ("Month before", Spent(code, $"EDATE({SelectedMonth},-1)"), money),
                ("Change", $"IF($C${values}=0,\"-\",({total}-$C${values})/$C${values})", "+0%;-0%;0%"),
                // The current month is only part over, so it is divided by the days so far.
                ("Daily average", $"{total}/IF(EOMONTH({SelectedMonth},0)=EOMONTH(TODAY(),0),DAY(TODAY()),DAY(EOMONTH({SelectedMonth},0)))", money),
                ("Biggest category", $"IF({total}=0,\"-\",INDEX($B${first}:$B${last},MATCH(MAX($C${first}:$C${last}),$C${first}:$C${last},0)))", "@"),
                ("Budgets exceeded", budgetsOver, "0"),
            ];
            for (var i = 0; i < figures.Length; i++)
            {
                sheet.Cell(labels, 2 + i).SetValue(figures[i].Label).Style.Font.SetFontColor(Muted);
                var cell = sheet.Cell(values, 2 + i);
                // Set before the formula: a cell already formatted as text would show the formula itself.
                if (figures[i].Format != "@") cell.Style.NumberFormat.SetFormat(figures[i].Format);
                cell.FormulaA1 = figures[i].Formula;
                cell.Style.Font.SetBold().Font.SetFontSize(14).Alignment.SetShrinkToFit();
            }
            sheet.Range(labels, 2, values, 7).Style.Alignment.SetHorizontal(XLAlignmentHorizontalValues.Left);
            sheet.Row(values).Height = 24;

            Headings(sheet, first - 1, 2, "Category", "Spent", "Share of month");
            sheet.Range(first - 1, 4, first - 1, 7).Merge();
            AlignRight(sheet.Cell(first - 1, 3).AsRange());
            sheet.Cell(first - 1, 4).Style.Alignment.SetIndent(1);
            for (var i = 0; i < categories.Count; i++)
            {
                sheet.Cell(first + i, 2).SetValue(categories[i]);
                sheet.Cell(first + i, 3).SetFormulaA1(Spent(code, SelectedMonth, categories[i])).Style.NumberFormat.SetFormat(money);
                sheet.Range(first + i, 4, first + i, 7).Merge();
                sheet.Cell(first + i, 4).SetFormulaA1($"IF({total}=0,0,C{first + i}/{total})").Style
                    .NumberFormat.SetFormat("0%").Alignment.SetHorizontal(XLAlignmentHorizontalValues.Left).Alignment.SetIndent(1);
            }
            sheet.Range(first, 4, last, 4).AddConditionalFormat().DataBar(XLColor.FromHtml("#8CC5A8"))
                .Minimum(XLCFContentType.Number, 0).Maximum(XLCFContentType.Number, 1);
            row = last + 3;
        }
    }

    private void AddMonthly(IXLWorksheet sheet, List<(string Code, List<string> Categories)> currencies, DateOnly month)
    {
        Prepare(sheet, "Spending by month");
        sheet.Cell("A2").SetValue("Darker cells are the months a category cost more.").Style.Font.SetFontColor(Muted);
        sheet.Column(1).Width = 22;
        sheet.Columns(FirstMonthColumn, TotalColumn).Width = 13;
        sheet.Column(TotalColumn + 1).Width = 22;
        sheet.SheetView.FreezeColumns(1);

        var row = 3;
        foreach (var (code, categories) in currencies)
        {
            Band(sheet.Range(row, 1, row, TotalColumn + 1), code);
            Headings(sheet, row + 1, 1, "Category");
            for (var i = 0; i < Months; i++)
                Headings(sheet, row + 1, FirstMonthColumn + i, ToDate(month.AddMonths(i + 1 - Months)));
            Headings(sheet, row + 1, TotalColumn, "Total", "Trend");
            sheet.Range(row + 1, FirstMonthColumn, row + 1, TotalColumn).Style
                .NumberFormat.SetFormat(MonthFormat).Alignment.SetHorizontal(XLAlignmentHorizontalValues.Right);

            var (first, last) = (row + 2, row + 1 + categories.Count);
            for (var r = first; r <= last + 1; r++)
            {
                var isTotal = r > last;
                sheet.Cell(r, 1).SetValue(isTotal ? "Total" : categories[r - first]);
                for (var c = FirstMonthColumn; c < TotalColumn; c++)
                {
                    var letter = XLHelper.GetColumnLetterFromNumber(c);
                    sheet.Cell(r, c).FormulaA1 = isTotal
                        ? $"SUM({letter}{first}:{letter}{last})"
                        : Spent(code, $"{letter}${row + 1}", categories[r - first]);
                }
                var months = sheet.Range(r, FirstMonthColumn, r, TotalColumn - 1);
                sheet.Cell(r, TotalColumn).FormulaA1 = $"SUM({months.RangeAddress.ToStringRelative()})";
                // Each row has its own scale, otherwise rent would leave everything else white.
                // At least 1, so that a row of zeros stays white too.
                if (!isTotal)
                    months.AddConditionalFormat().ColorScale().Minimum(XLCFContentType.Number, 0, XLColor.White)
                        .Maximum(XLCFContentType.Formula, $"MAX({months.RangeAddress.ToStringFixed()},1)", XLColor.FromHtml("#7DBD9C"));
                sheet.Range(r, FirstMonthColumn, r, TotalColumn).Style.NumberFormat.SetFormat("#,##0.00;-#,##0.00;\"-\"")
                    .Alignment.SetHorizontal(XLAlignmentHorizontalValues.Right);
                sheet.SparklineGroups.Add(sheet.Cell(r, TotalColumn + 1).AsRange(), months)
                    .Single().SparklineGroup.Style.SetSeriesColor(Green);
            }
            sheet.Range(last + 1, 1, last + 1, TotalColumn + 1).Style.Font.SetBold()
                .Border.SetTopBorder(XLBorderStyleValues.Thin).Border.SetTopBorderColor(Green);
            sheet.Column(TotalColumn).Style.Font.SetBold();
            row = last + 4;
        }
    }

    private void AddBudgets(IXLWorksheet sheet, IReadOnlyList<Budget> budgets)
    {
        Prepare(sheet, "Budgets");
        sheet.Column(1).Width = 14;
        sheet.Column(2).Width = 22;
        sheet.Column(3).Width = 11;
        sheet.Columns(4, 8).Width = 15;
        if (budgets.Count == 0)
        {
            sheet.Cell("A3").SetValue("No budgets set yet.").Style.Font.SetFontColor(Muted);
            return;
        }

        string[] headings = ["Month", "Category", "Currency", "Budget", "Spent", "Left", "Used", "Status"];
        for (var i = 0; i < headings.Length; i++) sheet.Cell(3, 1 + i).SetValue(headings[i]);
        for (var i = 0; i < budgets.Count; i++)
        {
            var (r, b) = (FirstBudgetRow + i, budgets[i]);
            sheet.Cell(r, 1).SetValue(ToDate(b.Month)).Style.NumberFormat.SetFormat(MonthFormat)
                .Alignment.SetHorizontal(XLAlignmentHorizontalValues.Left);
            sheet.Cell(r, 2).SetValue(b.Category.Name);
            sheet.Cell(r, 3).SetValue(b.Currency);
            sheet.Cell(r, 4).SetValue(b.Amount);
            sheet.Cell(r, 5).FormulaA1 = Spent(b.Currency, $"A{r}", b.Category.Name);
            sheet.Cell(r, 6).FormulaA1 = $"D{r}-E{r}";
            sheet.Cell(r, 7).SetFormulaA1($"E{r}/D{r}").Style.NumberFormat.SetFormat("0%");
            // The same limits as BudgetResponse.Status.
            sheet.Cell(r, 8).FormulaA1 = $"IF(E{r}>D{r},\"Over budget\",IF(E{r}>=D{r}*0.8,\"Almost used\",\"On track\"))";
            sheet.Range(r, 4, r, 6).Style.NumberFormat.SetFormat(MoneyFormat(b.Currency));
        }
        AsTable(sheet.Range(FirstBudgetRow - 1, 1, _lastBudgetRow, headings.Length), "BudgetData");
        AlignRight(sheet.Range(FirstBudgetRow - 1, 4, FirstBudgetRow - 1, 7));
        sheet.Column(8).Style.Alignment.SetIndent(1);
        sheet.SheetView.FreezeRows(3);

        var status = sheet.Range(FirstBudgetRow, 8, _lastBudgetRow, 8);
        foreach (var (text, fill, font) in new[]
                 { ("Over budget", "#F8D4D0", "#8C1D18"), ("Almost used", "#FCE8C3", "#6B4500"), ("On track", "#D9EEE2", "#17573C") })
        {
            status.AddConditionalFormat().WhenEquals($"\"{text}\"")
                .Fill.SetBackgroundColor(XLColor.FromHtml(fill)).Font.SetFontColor(XLColor.FromHtml(font));
        }
    }

    private static void AddExpenses(IXLWorksheet sheet, IReadOnlyList<ExpenseResponse> expenses)
    {
        string[] headings = ["Date", "Category", "Amount", "Currency", "Payment method", "Note"];
        for (var i = 0; i < headings.Length; i++) sheet.Cell(1, 1 + i).SetValue(headings[i]);
        for (var i = 0; i < expenses.Count; i++)
        {
            var (r, e) = (2 + i, expenses[i]);
            sheet.Cell(r, 1).SetValue(ToDate(e.Date)).Style.NumberFormat.SetFormat("dd mmm yyyy")
                .Alignment.SetHorizontal(XLAlignmentHorizontalValues.Left);
            // SetValue stores text as text, so a note such as =1+1 never becomes a formula.
            sheet.Cell(r, 2).SetValue(e.CategoryName);
            sheet.Cell(r, 3).SetValue(e.Amount).Style.NumberFormat.SetFormat(MoneyFormat(e.Currency));
            sheet.Cell(r, 4).SetValue(e.Currency);
            sheet.Cell(r, 5).SetValue(e.PaymentMethod switch
            {
                PaymentMethod.BankTransfer => "Bank transfer",
                PaymentMethod.Upi => "UPI",
                var other => other.ToString(),
            });
            sheet.Cell(r, 6).SetValue(e.Note ?? "");
        }
        AsTable(sheet.Range(1, 1, 1 + expenses.Count, headings.Length), "ExpenseData");
        AlignRight(sheet.Cell(1, 3).AsRange());
        sheet.Column(4).Style.Alignment.SetIndent(1);
        sheet.SheetView.FreezeRows(1);
        sheet.Column(1).Width = 14;
        sheet.Column(2).Width = 22;
        sheet.Column(3).Width = 16;
        sheet.Column(4).Width = 11;
        sheet.Column(5).Width = 18;
        sheet.Column(6).Width = 50;
    }

    // Plain ranges, because ClosedXML stores 0 for table references like ExpenseData[Amount].
    // They cover whole table columns, so Excel extends them when a row is added to the table.
    private string ExpenseColumn(string column) => $"Expenses!${column}$2:${column}${_lastExpenseRow}";

    private string BudgetColumn(string column) => $"Budgets!${column}${FirstBudgetRow}:${column}${_lastBudgetRow}";

    /// <summary>A formula adding one currency's expenses in the month starting at the given cell.</summary>
    private string Spent(string currency, string month, string? category = null)
    {
        var formula = $"SUMIFS({ExpenseColumn("C")},{ExpenseColumn("D")},\"{currency}\"," +
                      $"{ExpenseColumn("A")},\">=\"&{month},{ExpenseColumn("A")},\"<\"&EDATE({month},1)";
        if (category is null) return formula + ")";

        // SUMIFS reads * and ? as wildcards and a leading < or > as a comparison, so ask for this exact text.
        var exact = category.Replace("~", "~~").Replace("*", "~*").Replace("?", "~?").Replace("\"", "\"\"");
        return $"{formula},{ExpenseColumn("B")},\"={exact}\")";
    }

    // Shared symbols such as the Australian dollar's are written as codes to keep them apart.
    private static string MoneyFormat(string currency) => currency switch
    {
        "USD" => "[$$]#,##0.00",
        "EUR" => "[$€]#,##0.00",
        "GBP" => "[$£]#,##0.00",
        "INR" => "[$₹]#,##0.00",
        _ => $"[${currency}] #,##0.00",
    };

    private static DateTime ToDate(DateOnly date) => date.ToDateTime(TimeOnly.MinValue);

    private static void Prepare(IXLWorksheet sheet, string title)
    {
        sheet.ShowGridLines = false;
        var cell = sheet.Cell(1, sheet.Name == "Summary" ? 2 : 1);
        cell.SetValue(title).Style.Font.SetBold().Font.SetFontSize(18).Font.SetFontColor(Green);
        sheet.Row(1).Height = 28;
    }

    private static void Band(IXLRange range, string text)
    {
        range.Style.Fill.SetBackgroundColor(Green).Font.SetFontColor(XLColor.White).Font.SetBold();
        range.FirstCell().SetValue(text);
    }

    private static void Headings(IXLWorksheet sheet, int row, int column, params XLCellValue[] texts)
    {
        for (var i = 0; i < texts.Length; i++)
        {
            sheet.Cell(row, column + i).SetValue(texts[i]).Style.Font.SetBold().Fill.SetBackgroundColor(PaleGreen);
        }
    }

    private static void AlignRight(IXLRange range) =>
        range.Style.Alignment.SetHorizontal(XLAlignmentHorizontalValues.Right);

    private static void AsTable(IXLRange range, string name)
    {
        var table = range.CreateTable(name);
        table.Theme = XLTableTheme.None;
        table.HeadersRow().Style.Fill.SetBackgroundColor(Green).Font.SetFontColor(XLColor.White).Font.SetBold();
        range.Style.Border.SetBottomBorder(XLBorderStyleValues.Thin).Border.SetBottomBorderColor(Line);
    }
}
