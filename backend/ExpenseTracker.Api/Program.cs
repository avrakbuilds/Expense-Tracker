using System.Security.Claims;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Azure.Identity;
using ExpenseTracker.Api.Data;
using ExpenseTracker.Api.Infrastructure;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Serilog;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;
var isDevelopment = builder.Environment.IsDevelopment();

if (config["KeyVault:Uri"] is { Length: > 0 } vault)
    config.AddAzureKeyVault(new Uri(vault), new DefaultAzureCredential());

builder.Services.AddSerilog(log => log.ReadFrom.Configuration(config).Enrich.FromLogContext().WriteTo.Console());

builder.Services.AddHttpContextAccessor();
builder.Services.AddDbContext<AppDbContext>(o => o.UseSqlServer(config.GetConnectionString("Default")));

builder.Services
    .AddIdentityCore<AppUser>(o =>
    {
        o.User.RequireUniqueEmail = true;
        // Length matters more than composition rules, which push people to predictable patterns.
        o.Password.RequiredLength = 10;
        o.Password.RequiredUniqueChars = 4;
        o.Password.RequireDigit = o.Password.RequireLowercase = o.Password.RequireUppercase = o.Password.RequireNonAlphanumeric = false;
        o.Lockout.MaxFailedAccessAttempts = 5;
        o.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(15);
    })
    .AddEntityFrameworkStores<AppDbContext>()
    .AddSignInManager()
    .AddDefaultTokenProviders();

builder.Services.Configure<DataProtectionTokenProviderOptions>(o => o.TokenLifespan = TimeSpan.FromHours(1));
// How soon other sessions end after a password reset.
builder.Services.Configure<SecurityStampValidatorOptions>(o => o.ValidationInterval = TimeSpan.FromMinutes(1));

builder.Services.AddAuthentication(IdentityConstants.ApplicationScheme).AddIdentityCookies();
builder.Services.ConfigureApplicationCookie(o =>
{
    o.Cookie.Name = "et-auth";
    o.Cookie.HttpOnly = true;
    o.Cookie.SecurePolicy = CookieSecurePolicy.Always;
    o.Cookie.SameSite = SameSiteMode.Strict;
    o.ExpireTimeSpan = TimeSpan.FromDays(14);
    o.Events.OnRedirectToLogin = context => Status(context.Response, StatusCodes.Status401Unauthorized);
    o.Events.OnRedirectToAccessDenied = context => Status(context.Response, StatusCodes.Status403Forbidden);
});
builder.Services.AddAuthorization();

builder.Services.AddAntiforgery(o =>
{
    o.HeaderName = "X-CSRF-TOKEN";
    o.Cookie.Name = "et-csrf";
    o.Cookie.HttpOnly = true;
    o.Cookie.SecurePolicy = CookieSecurePolicy.Always;
    o.Cookie.SameSite = SameSiteMode.Strict;
});

// WithViews only because the anti-forgery filter is registered there.
builder.Services
    .AddControllersWithViews(o => o.Filters.Add(new AutoValidateAntiforgeryTokenAttribute()))
    .AddJsonOptions(o => o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter(allowIntegerValues: false)));
builder.Services.AddProblemDetails();
builder.Services.AddOpenApi();
builder.Services.AddHealthChecks().AddDbContextCheck<AppDbContext>(tags: ["ready"]);

builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(context =>
        PerMinute(context.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? Ip(context), "RateLimits:RequestsPerMinute", 300));
    o.AddPolicy("auth", context => PerMinute(Ip(context), "RateLimits:AuthPerMinute", 10));
});

if (config["Smtp:Host"] is { Length: > 0 })
    builder.Services.AddSingleton<IPasswordResetSender, SmtpPasswordResetSender>();
else if (isDevelopment)
    builder.Services.AddSingleton<IPasswordResetSender, LogPasswordResetSender>();
else
    throw new InvalidOperationException("Set Smtp:Host, Smtp:Username, Smtp:Password and Smtp:From so password reset emails can be sent.");

if (string.IsNullOrEmpty(config["App:PublicUrl"]))
    throw new InvalidOperationException("Set App:PublicUrl to the site's address. Password reset links are built from it.");

var app = builder.Build();

app.Use((context, next) =>
{
    var headers = context.Response.Headers;
    // Inline styles are needed by the chart and popover libraries. Inline scripts stay blocked.
    headers.ContentSecurityPolicy =
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; " +
        "base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
    headers.XContentTypeOptions = "nosniff";
    headers["Referrer-Policy"] = "no-referrer";
    return next(context);
});
app.UseSerilogRequestLogging();
app.UseExceptionHandler();
app.UseStatusCodePages();
if (!isDevelopment) app.UseHsts();
app.UseHttpsRedirection();
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseRouting();
app.UseAuthentication();
app.UseRateLimiter();
app.UseAuthorization();

if (isDevelopment) app.MapOpenApi();
app.MapHealthChecks("/health/live", new() { Predicate = _ => false });
app.MapHealthChecks("/health/ready", new() { Predicate = check => check.Tags.Contains("ready") });
app.MapControllers();
app.MapFallback("/api/{**path}", () => Results.Problem(statusCode: StatusCodes.Status404NotFound));
app.MapFallbackToFile("index.html");

if (isDevelopment)
{
    using var scope = app.Services.CreateScope();
    await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.MigrateAsync();
}

app.Run();

static string Ip(HttpContext context) => context.Connection.RemoteIpAddress?.ToString() ?? "unknown";

static Task Status(HttpResponse response, int code)
{
    response.StatusCode = code;
    return Task.CompletedTask;
}

RateLimitPartition<string> PerMinute(string key, string setting, int fallback) =>
    RateLimitPartition.GetFixedWindowLimiter(key, _ => new()
    {
        PermitLimit = config.GetValue(setting, fallback),
        Window = TimeSpan.FromMinutes(1),
    });
