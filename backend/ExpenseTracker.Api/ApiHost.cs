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

namespace ExpenseTracker.Api;

public static class ApiHost
{
    /// <param name="desktop">Set when the API runs inside the desktop app. Null for the website.</param>
    public static WebApplication Create(string[] args, DesktopOptions? desktop = null)
    {
        var builder = desktop is null ? WebApplication.CreateBuilder(args) : WebApplication.CreateBuilder(new WebApplicationOptions
        {
            Args = args,
            EnvironmentName = Environments.Production,
            ContentRootPath = AppContext.BaseDirectory,
            // Controllers are looked up in this assembly, not in the desktop program that started it.
            ApplicationName = typeof(ApiHost).Assembly.GetName().Name,
        });
        var config = builder.Configuration;
        var isDevelopment = builder.Environment.IsDevelopment();

        if (config["KeyVault:Uri"] is { Length: > 0 } vault)
            config.AddAzureKeyVault(new Uri(vault), new DefaultAzureCredential());

        builder.Services.AddSerilog(log =>
        {
            log.ReadFrom.Configuration(config).Enrich.FromLogContext();
            if (desktop is null) log.WriteTo.Console();
            else log.WriteTo.File(Path.Combine(desktop.DataFolder, "logs", "log-.txt"), rollingInterval: RollingInterval.Day, retainedFileCountLimit: 7);
        });

        builder.Services.AddHttpContextAccessor();
        if (desktop is null) builder.Services.AddDbContext<AppDbContext>(o => o.UseSqlServer(config.GetConnectionString("Default")));
        else builder.Services.AddDesktop(desktop);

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
            // The desktop app talks to itself over plain HTTP, which never leaves the computer.
            o.Cookie.SecurePolicy = desktop is null ? CookieSecurePolicy.Always : CookieSecurePolicy.SameAsRequest;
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
        else if (isDevelopment || desktop is not null)
            builder.Services.AddSingleton<IPasswordResetSender, LogPasswordResetSender>();
        else
            throw new InvalidOperationException("Set Smtp:Host, Smtp:Username, Smtp:Password and Smtp:From so password reset emails can be sent.");

        if (desktop is null && string.IsNullOrEmpty(config["App:PublicUrl"]))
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
            // Keeps one person's expenses out of the browser cache of a shared computer.
            if (context.Request.Path.StartsWithSegments("/api")) headers.CacheControl = "no-store";
            return next(context);
        });
        app.UseSerilogRequestLogging();
        app.UseExceptionHandler();
        app.UseStatusCodePages();
        if (desktop is null)
        {
            if (!isDevelopment) app.UseHsts();
            app.UseHttpsRedirection();
        }
        app.UseDefaultFiles();
        app.UseStaticFiles();
        app.UseRouting();
        app.UseAuthentication();
        if (desktop is not null) app.UseDesktopKey(desktop);
        app.UseRateLimiter();
        app.UseAuthorization();

        if (isDevelopment) app.MapOpenApi();
        app.MapHealthChecks("/health/live", new() { Predicate = _ => false });
        app.MapHealthChecks("/health/ready", new() { Predicate = check => check.Tags.Contains("ready") });
        app.MapControllers();
        app.MapFallback("/api/{**path}", () => Results.Problem(statusCode: StatusCodes.Status404NotFound));
        app.MapFallbackToFile("index.html");

        return app;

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
    }
}
