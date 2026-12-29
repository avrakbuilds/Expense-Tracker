using System.ComponentModel.DataAnnotations;
using ExpenseTracker.Api.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace ExpenseTracker.Api.Features;

public record CategoryRequest([Required, StringLength(50)] string Name);

public record CategoryResponse(Guid Id, string Name, int ExpenseCount);

public class CategoriesController(AppDbContext db) : AppController
{
    [HttpGet]
    public Task<List<CategoryResponse>> List(CancellationToken ct) =>
        db.Categories.OrderBy(c => c.Name)
            .Select(c => new CategoryResponse(c.Id, c.Name, db.Expenses.Count(e => e.CategoryId == c.Id)))
            .ToListAsync(ct);

    [HttpPost]
    public async Task<ActionResult<CategoryResponse>> Create(CategoryRequest request, CancellationToken ct)
    {
        var category = new Category { UserId = db.CurrentUserId, Name = request.Name.Trim() };
        db.Categories.Add(category);
        return await db.TrySaveAsync(ct)
            ? StatusCode(StatusCodes.Status201Created, new CategoryResponse(category.Id, category.Name, 0))
            : Conflict("You already have a category with that name.");
    }

    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Rename(Guid id, CategoryRequest request, CancellationToken ct)
    {
        var category = await db.Categories.FirstOrDefaultAsync(c => c.Id == id, ct);
        if (category is null) return NotFound();
        category.Name = request.Name.Trim();
        return await db.TrySaveAsync(ct) ? NoContent() : Conflict("You already have a category with that name.");
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        var category = await db.Categories.FirstOrDefaultAsync(c => c.Id == id, ct);
        if (category is null) return NotFound();
        db.Categories.Remove(category);
        return await db.TrySaveAsync(ct)
            ? NoContent()
            : Conflict("This category has expenses. Move or delete them first.");
    }
}
