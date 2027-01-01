# Desktop app: design

Approved 2027-01-01.

**Intent:** use the tracker every day on one Windows PC, offline, with the data kept on that PC.

**Goals:** the web app's features in a normal window; no login, server or browser to set up; one data file; automatic daily backups and a restore option.

**Not now:** syncing with the web version, bank import, income, a PIN, a signed installer.

**Must never happen:** losing recorded expenses, including through an update or a bad restore; another program or website reading the data through the app.

## Approaches

| Question | Picked | Rejected |
|---|---|---|
| Window | Small WinForms window with WebView2, running the API inside it | Electron: a second browser engine and a much larger app. A native rewrite: every screen twice |
| Database | SQLite, one file | LocalDB: needs SQL Server installed |
| Schema | Own migrations in `Data/DesktopMigrations` | Creating tables without migrations: a later version could not update existing data |
| Login | A random key made at each start, known only to the window | An open local port: any program or website on the PC could use it |

## Rules

- The API listens on `127.0.0.1` with a random port. Every `/api` request needs the key, which the window holds in an `HttpOnly` cookie.
- Data lives in `%LOCALAPPDATA%\Expense Tracker`, apart from the program files, so reinstalling does not touch it.
- A backup is made once a day, and before an update changes the database. The latest 30 daily backups are kept.
- A restore is checked and updated in a temporary copy first. The current data is backed up before it is replaced.
- Any change to an entity needs a migration for both databases (see the README).
