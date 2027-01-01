using System.Security.Claims;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.Data.SqlClient;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace ExpenseTracker.Api.Data;

public class AppDbContext(DbContextOptions options, IHttpContextAccessor http)
    : IdentityUserContext<AppUser, Guid>(options)
{
    // Read on every query: Identity can create this context before the request's user is known.
    public Guid CurrentUserId =>
        Guid.TryParse(http.HttpContext?.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : Guid.Empty;

    public DbSet<Category> Categories => Set<Category>();
    public DbSet<Expense> Expenses => Set<Expense>();
    public DbSet<Budget> Budgets => Set<Budget>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);
        builder.Entity<AppUser>(e =>
        {
            e.ToTable("Users");
            e.Property(u => u.DefaultCurrency).HasMaxLength(3).IsFixedLength().IsUnicode(false);
        });

        // The query filters are what keeps users apart. Never call IgnoreQueryFilters in request code.
        // The composite keys make the database itself reject a link to another user's category.
        builder.Entity<Category>(e =>
        {
            e.HasQueryFilter(c => c.UserId == CurrentUserId);
            e.Property(c => c.Name).HasMaxLength(50);
            e.HasIndex(c => new { c.UserId, c.Name }).IsUnique();
            e.HasAlternateKey(c => new { c.Id, c.UserId });
            e.HasOne<AppUser>().WithMany(u => u.Categories).HasForeignKey(c => c.UserId);
        });

        builder.Entity<Expense>(e =>
        {
            e.HasQueryFilter(x => x.UserId == CurrentUserId);
            e.Property(x => x.Amount).HasPrecision(18, 2);
            e.Property(x => x.Currency).HasMaxLength(3).IsFixedLength().IsUnicode(false);
            e.Property(x => x.PaymentMethod).HasConversion<string>().HasMaxLength(20);
            e.Property(x => x.Note).HasMaxLength(500);
            e.HasIndex(x => new { x.UserId, x.Currency, x.Date });
            e.HasOne(x => x.Category).WithMany()
                .HasForeignKey(x => new { x.CategoryId, x.UserId })
                .HasPrincipalKey(c => new { c.Id, c.UserId })
                .OnDelete(DeleteBehavior.Restrict);
        });

        builder.Entity<Budget>(e =>
        {
            e.HasQueryFilter(b => b.UserId == CurrentUserId);
            e.Property(b => b.Amount).HasPrecision(18, 2);
            e.Property(b => b.Currency).HasMaxLength(3).IsFixedLength().IsUnicode(false);
            e.HasIndex(b => new { b.UserId, b.Month, b.Currency, b.CategoryId }).IsUnique();
            e.HasOne(b => b.Category).WithMany()
                .HasForeignKey(b => new { b.CategoryId, b.UserId })
                .HasPrincipalKey(c => new { c.Id, c.UserId })
                .OnDelete(DeleteBehavior.Cascade);
        });
    }

    /// <summary>Saves, returning false when a unique index or foreign key rejects the change.</summary>
    public async Task<bool> TrySaveAsync(CancellationToken ct)
    {
        try
        {
            await SaveChangesAsync(ct);
            return true;
        }
        catch (DbUpdateException ex) when (ex.InnerException
            is SqlException { Number: 547 or 2601 or 2627 } or SqliteException { SqliteErrorCode: 19 })
        {
            return false;
        }
    }
}
