# Expense Tracker

Record spending, set monthly budgets per category, and see where the money goes. Amounts in different currencies are never added together.

There are two versions. The local app in `app/` is the newer one: everyone has their own copy on their phone or PC, with no server and no login. The website and Windows app share the API in `backend/`.

- `app/`: local app for phone and PC. React, Vite, data kept in the browser on the device
- `backend/`: ASP.NET Core 10 API, EF Core, SQL Server
- `frontend/`: the website's screens. React, Vite, Tailwind, shadcn/ui (based on [shadcn-admin](https://github.com/satnaing/shadcn-admin), MIT)
- `desktop/`: Windows app that runs the same API and screens offline, with a SQLite file
- `docs/`: design

## Local app

Needs Node 24.

```
cd app
npm install
npm run dev
```

Open http://localhost:5180. Installing and offline use work only in the built app: `npm run build`, then `npx vite preview`. Both use the same address, so they share the same data.

The data belongs to one browser at one address, and is not encrypted. Clearing that browser's site data deletes it, so save backups from *Settings*. On a PC, Edge and Chrome can save one to a folder each day.

To move from the website or the Windows app, open *Profile* (or *Settings*) there and choose *Save the file* under *Move to the new app*. Then restore that file in the local app's *Settings*.

To publish it, put the contents of `app/dist` on any static host with HTTPS, at an address of its own, and have unknown paths serve `index.html`. `_headers` holds the security headers, for hosts that read that file. Changing the address later means moving the data with a backup.

## Run the website

Needs the .NET 10 SDK, Node 24 and SQL Server LocalDB. The API creates its database on first start.

```
dotnet dev-certs https --trust
dotnet run --project backend/ExpenseTracker.Api --launch-profile https
```

In a second terminal:

```
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. In development, password reset links are written to the API's console. The API description is at https://localhost:7282/openapi/v1.json.

For another SQL Server, keep the connection string out of the repository:

```
dotnet user-secrets --project backend/ExpenseTracker.Api set "ConnectionStrings:Default" "<connection string>"
```

## Desktop app

Works offline, without a login. To install or update it, with the .NET 10 SDK and Node 24:

```
powershell -ExecutionPolicy Bypass -File desktop/install.ps1
```

Then open *Expense Tracker* from the Start menu. The data and daily backups are in `%LOCALAPPDATA%\Expense Tracker`, which installing does not touch. They are not encrypted, so anyone who can use your Windows account can read them. Set `ET_DATA` to another folder to try things without touching your data.

## Change the database

The website and the desktop app each have their own migrations, so a change to an entity needs both:

```
dotnet ef migrations add <Name> --project backend/ExpenseTracker.Api --context AppDbContext -o Data/Migrations
dotnet ef migrations add <Name> --project backend/ExpenseTracker.Api --context DesktopDbContext -o Data/DesktopMigrations
```

## Test it

| What | Command | Needs |
|---|---|---|
| API | `dotnet test` | Docker, or a server in `ET_TEST_SQL` |
| Rules and storage | `npm test` in `app/` or `frontend/` | |
| Browser | `npm run test:e2e` in `app/` or `frontend/` | `npx playwright install chromium` once, or `PW_CHANNEL=msedge` |

Without Docker, in PowerShell:

```
$env:ET_TEST_SQL = 'Server=(localdb)\MSSQLLocalDB;Trusted_Connection=True'
dotnet test
```

Set it to `sqlite` to run the same tests on the desktop app's database.

Before a release, also run `dotnet list package --vulnerable --include-transitive` and `npm audit`.

## Deploy the website to Azure App Service

1. Build one package holding the API and the built frontend: `dotnet publish backend/ExpenseTracker.Api -c Release -o publish`
2. Create an App Service, an Azure SQL database and a Key Vault. Give the App Service a managed identity with the *Key Vault Secrets User* role.
3. Add the secrets to Key Vault: `ConnectionStrings--Default`, `Smtp--Username`, `Smtp--Password`.
4. Set the App Service settings:

   | Setting | Value |
   |---|---|
   | `KeyVault__Uri` | the vault's address |
   | `App__PublicUrl` | the site's address, without a trailing slash |
   | `Smtp__Host`, `Smtp__Port`, `Smtp__From` | your mail provider's (port defaults to 587) |
   | `AllowedHosts` | the site's host name |
   | `ASPNETCORE_FORWARDEDHEADERS_ENABLED` | `true` on Linux, so HTTPS and per-address rate limits work behind the proxy |

5. Update the database before each release. Production does not do this by itself: `dotnet ef migrations script --idempotent --context AppDbContext --project backend/ExpenseTracker.Api -o migrate.sql`, then run the script.
6. Deploy the `publish` folder, turn on *HTTPS only*, and point the health check at `/health/ready`.

Rate limits are counted per instance, so they loosen if you scale out.
