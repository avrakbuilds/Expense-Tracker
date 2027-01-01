# Expense Tracker

Record spending, set monthly budgets per category, and see where the money goes. Everyone has their own copy: the data stays on the device, with no server and no login. Amounts in different currencies are never added together.

- Expenses with search, filters, CSV and Excel export
- Repeating expenses: weekly, monthly or yearly
- Budgets that carry over until they are changed or stopped
- Daily backups, and restore with undo

`app/` holds the screens, rules and storage (React, Vite, Tailwind, shadcn/ui, based on [shadcn-admin](https://github.com/satnaing/shadcn-admin), MIT). `desktop/` is the Windows window that shows them. `docs/design.md` explains the choices.

## Install it on Windows

Needs the .NET 10 SDK and Node 24 to build. Run this in the project folder, to install or to update:

```
powershell -ExecutionPolicy Bypass -File desktop/install.ps1
```

Then open *Expense Tracker* from the Start menu. It works without internet.

The data is in `%LOCALAPPDATA%\Expense Tracker`, which installing does not touch. The `backups` folder in there gets a backup on each day you use the app, and keeps the last 30. Now and then, also save one to another drive from *Settings*. Nothing is encrypted, so anyone who can use your Windows account can read it.

## Run it while developing

The Windows app: open `Expense Tracker.slnx` in Visual Studio and press F5, or:

```
dotnet run --project desktop/ExpenseTracker.Desktop
```

This uses the same data as the installed app. Set `ET_DATA` to another folder to try things without touching it.

The screens alone, in a browser, where changes show at once:

```
cd app
npm install
npm run dev
```

Open http://localhost:5180. A browser keeps its own data, apart from the Windows app. To move it, save a backup in one and restore it in the other.

## Test it

In `app/`:

| What | Command | Needs |
|---|---|---|
| Rules and storage | `npm test` | |
| Screens | `npm run test:e2e` | `npx playwright install chromium` once, or `PW_CHANNEL=msedge` |
| The Windows program | `npm run test:e2e -- desktop.spec` | `ET_EXE` set to the built `Expense Tracker.exe` |

Before a release, also run `npm audit` in `app/`, and `dotnet list package --vulnerable --include-transitive` in `desktop/ExpenseTracker.Desktop`.

## Use it on a phone

The screens can also be installed from a website, and then work offline. Put the contents of `app/dist` (from `npm run build`) on any static host with HTTPS, at an address of its own, and have unknown paths serve `index.html`. `_headers` holds the security headers, for hosts that read that file. Changing the address later means moving the data with a backup.
