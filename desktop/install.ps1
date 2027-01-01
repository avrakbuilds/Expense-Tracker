# Builds the desktop app, then installs or updates it for the current Windows user. Recorded data is not touched.
$ErrorActionPreference = 'Stop'
$app = Join-Path $env:LOCALAPPDATA 'Programs\Expense Tracker'
$exe = Join-Path $app 'Expense Tracker.exe'
$build = Join-Path $PSScriptRoot 'publish'

if (Get-Process -Name 'Expense Tracker' -ErrorAction SilentlyContinue) { throw 'Close Expense Tracker first, then run this again.' }

if (Test-Path $build) { Remove-Item $build -Recurse -Force }
dotnet publish (Join-Path $PSScriptRoot 'ExpenseTracker.Desktop') -c Release -o $build
if ($LASTEXITCODE -ne 0) { throw 'The build failed, so nothing was installed.' }

# Replaces the program files only. The data is in "%LOCALAPPDATA%\Expense Tracker".
if (Test-Path $app) { Remove-Item $app -Recurse -Force }
Copy-Item $build $app -Recurse

$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Programs')) 'Expense Tracker.lnk'))
$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = $app
$shortcut.Save()
Write-Host 'Installed. Open "Expense Tracker" from the Start menu.'
