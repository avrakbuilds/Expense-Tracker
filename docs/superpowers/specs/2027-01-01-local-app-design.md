# Local app for phone and PC: design

Steps 1 to 7 were approved on 2027-01-01 and are built in `app/`, next to the current apps, which keep working. Steps 8 and 9 still need a yes.

**Intent:** everyone keeps their own copy of the tracker on their own phone or PC. Nobody's data is collected, so a login and a server only get in the way.

**Goals:** one app for Windows, Android and iPhone, installed from a link; opens straight to the dashboard; works without internet after the first visit; today's screens, plus repeating expenses and budgets that carry over.

**Not now:** syncing between devices, bank import, receipt photos, app store versions, a PIN.

**Must never happen:** losing recorded expenses, including through an update or a bad restore; sending expense data off the device.

## Approaches

| Approach | For | Against |
|---|---|---|
| **A. Installable web app (recommended)** | Keeps the React screens. One version for all three systems | The browser looks after the data, so backups matter. Needs a web address to install from |
| B. A, wrapped as store apps | Safer storage on phones | iPhone needs a Mac and a paid Apple account. Can be added on top of A later |
| C. .NET MAUI app | Keeps more of the C# code | The web API does not run on phones, so much is rewritten anyway. iPhone needs a Mac |

## How it works

- **Storage:** IndexedDB, the browser's built-in database, through the small `idb` package. The app asks the browser to keep the data permanently.
- **Amounts:** whole hundredths (12.50 is stored as 1250), so totals are exact.
- **Rules:** search, totals, budget status and repeats become plain TypeScript functions with tests. The existing API tests are the checklist, so the numbers must match today's app.
- **Screens:** they keep using the hooks in `src/lib/queries.ts`. What changes is what those hooks call.
- **Offline:** a small service worker stores the app's own files. It never touches expense data.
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
- On a PC, you pick a folder once and the app saves a backup there on each day it is used. This replaces the desktop app's automatic backups. Phones get only the reminder and the file.

### Excel

A C# library makes the current report. The local app uses `write-excel-file`; `exceljs` was rejected because it depends on packages with known vulnerabilities. The sheets, formulas, figures, trend lines and share bars are the same. Each formula also stores its result, because Excel calculates nothing in files it opens in Protected View.

### Moving data across

The current website and desktop app get a *Move to the new app* button. It saves expenses, categories, budgets and the default currency as the new backup file, which the new app restores. Budgets there were set month by month, so the file marks one as stopped after a past month that had no budget the next month. Past months then look as they did.

## Security

- No accounts or server, so there are no passwords or other people's data to steal.
- A strict Content Security Policy blocks outside scripts and all outside connections.
- Restored files are untrusted: size limit, full validation, shown only as text.
- CSV cells starting with `=`, `+`, `-` or `@` are still neutralised.
- The app needs a web address of its own. Other sites on a shared address could read its data. Changing the address later means moving the data with a backup.
- Anyone who can unlock the device can open the app, and backup files are not encrypted.

## Order of work

On a new branch, `feature/local-app`, made from `feature/desktop-app`. Nothing is pushed unless asked.

1. Storage and rules, with tests copied from the API's.
2. Connect the screens; leave out the login, sign-up and password pages.
3. Repeating expenses and carry-over budgets.
4. Backup, restore and reminders; CSV and Excel.
5. Export from the current apps, then compare every total with made-up data.
6. Installing and working offline, tested on Windows and at phone size.
7. Security review of the whole code, then the React patterns check. Fix what they find.
8. Put it online, once the owner has chosen where. Test on a real phone.
9. Remove the C# backend, the SQL Server setup and the old desktop app. This needs a separate yes, after the owner has moved their data and checked it.

## To confirm while building

- That an installed app on a real iPhone keeps its data. Apple's seven-day clean-up is described as applying to Safari and not to installed apps, but the sources found are old.
- That Edge remembers the backup folder for an installed app, as Chrome's documentation says Chrome does.
