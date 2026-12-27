using ExpenseTracker.Api.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace ExpenseTracker.Api.Features;

[ApiController]
[Authorize]
[Route("api/[controller]")]
public abstract class AppController : ControllerBase
{
    protected ObjectResult Conflict(string detail) => Problem(detail, statusCode: StatusCodes.Status409Conflict);

    protected ActionResult Invalid(string field, string message)
    {
        ModelState.AddModelError(field, message);
        return ValidationProblem(ModelState);
    }
}
