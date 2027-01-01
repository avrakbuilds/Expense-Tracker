using ExpenseTracker.Api;
using ExpenseTracker.Api.Data;
using Microsoft.EntityFrameworkCore;

var app = ApiHost.Create(args);

if (app.Environment.IsDevelopment())
{
    using var scope = app.Services.CreateScope();
    await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.MigrateAsync();
}

app.Run();
