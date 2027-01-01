# Design

**Intent:** everyone keeps their own copy of the tracker on their own phone or PC. Nobody's data is collected, so a login and a server only get in the way.

**Goals:** the same screens on Windows, Android and iPhone; opens straight to the dashboard; works without internet.

**Not now:** syncing between devices, bank import, receipt photos, app store versions, a PIN.

**Must never happen:** losing recorded expenses, including through an update or a bad restore; sending expense data off the device.

## Approaches

| Approach | For | Against |
|---|---|---|
| **Web screens in a small Windows window, and installable from a website on phones (chosen)** | One set of screens for all systems. Needs no server | The browser engine looks after the data, so backups matter. Phones need a web address to install from |
| The same screens as store apps | Safer storage on phones | iPhone needs a Mac and a paid Apple account. Can be added later |
| .NET MAUI app | One C# app | Every screen and rule written again. iPhone needs a Mac |

An earlier version had an ASP.NET Core API, SQL Server and accounts. It was removed because nothing is shared between people.

## How it works

- **Windows:** `desktop/` is a WebView2 window. It answers the page's requests from the built files next to the program, so there is no web server and no open port.
- **Storage:** IndexedDB, the browser's built-in database, through the small `idb` package. The app asks the browser to keep the data permanently.
- **Amounts:** whole hundredths (12.50 is stored as 1250), so totals are exact.
- **Rules:** search, totals, budget status and repeats are plain TypeScript functions with tests.
- **Offline in a browser:** a small service worker stores the app's own files. It never touches expense data.
- **Several windows:** a change in one window refreshes the others.

### Repeating expenses

- "Repeat" in the expense form: weekly, monthly or yearly, with an optional end date.
- Due expenses are added when the app opens, including any missed while it was closed, and each only once.
- An expense on the 31st falls on the last day of shorter months, then returns to the 31st.
- Deleting one added expense does not bring it back. Editing or stopping a repeat leaves past expenses alone.

### Budgets that carry over

- A budget applies from its month onwards until it is changed or stopped.
- Changing it in March leaves January and February as they were.

### Backup and restore

- One backup file holds everything and works on any device. Restoring checks the whole file before replacing anything, and keeps a copy of what it replaces.
- The app reminds you when the last backup is more than 7 days old and something has changed.
- The Windows app saves a backup to its own folder on each day it is used. In Edge or Chrome on a PC, you pick a folder once. Phones get only the reminder and the file.

### Excel

The report uses `write-excel-file`; `exceljs` was rejected because it depends on packages with known vulnerabilities. Each formula also stores its result, because Excel calculates nothing in files it opens in Protected View.

## Security

- No accounts or server, so there are no passwords or other people's data to steal.
- A strict Content Security Policy blocks outside scripts and all outside connections.
- Restored files are untrusted: size limit, full validation, shown only as text.
- CSV cells starting with `=`, `+`, `-` or `@` are still neutralised.
- On a website, the app needs an address of its own. Other sites on a shared address could read its data. Changing the address later means moving the data with a backup.
- Anyone who can unlock the device can open the app, and backup files are not encrypted.

## Not confirmed yet

- That an installed app on a real iPhone keeps its data. Apple's seven-day clean-up is described as applying to Safari and not to installed apps, but the sources found are old.
- That Edge remembers the backup folder for an installed app, as Chrome's documentation says Chrome does.
