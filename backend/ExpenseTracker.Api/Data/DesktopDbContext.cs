using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace ExpenseTracker.Api.Data;

/// <summary>The same data in a SQLite file, for the desktop app. A separate class because each database needs its own migrations.</summary>
public class DesktopDbContext(DbContextOptions<DesktopDbContext> options, IHttpContextAccessor http) : AppDbContext(options, http)
{
    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);
        // SQL Server ignores case by default. SQLite has to be told, for unique names and for sorting.
        builder.Entity<Category>().Property(c => c.Name).UseCollation("NOCASE");
    }
}

/// <summary>Lets "dotnet ef migrations add" create this context, which the website never registers.</summary>
public class DesktopDbContextFactory : IDesignTimeDbContextFactory<DesktopDbContext>
{
    public DesktopDbContext CreateDbContext(string[] args) =>
        new(new DbContextOptionsBuilder<DesktopDbContext>().UseSqlite().Options, new HttpContextAccessor());
}
