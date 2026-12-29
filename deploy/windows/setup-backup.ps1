# Run once, in PowerShell opened as administrator, from the folder holding backup.ps1.
param(
  [string]$Root = 'C:\ServicePortal',
  [string]$PgBin = 'C:\Program Files\PostgreSQL\16\bin',
  [string]$Time = '02:00'
)
$ErrorActionPreference = 'Stop'

$toolDir = Join-Path $Root 'backup'
$backups = Join-Path $Root 'backups'
New-Item -ItemType Directory -Force -Path $toolDir, $backups, (Join-Path $Root 'logs') | Out-Null

# Only administrators and Windows itself may open the backup folders.
foreach ($dir in $toolDir, $backups) {
  icacls $dir /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Could not lock down $dir" }
}
Copy-Item -Path (Join-Path $PSScriptRoot 'backup.ps1') -Destination $toolDir -Force

# A read-only database login just for backups, with a random password.
$secure = Read-Host 'Type the postgres password (it is not shown or saved)' -AsSecureString
$env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR(
  [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
$chars = [char[]]'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
$bytes = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$password = -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })

$sql = @"
DO `$`$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'jackys_backup') THEN
    CREATE ROLE jackys_backup LOGIN;
  END IF;
END `$`$;
ALTER ROLE jackys_backup PASSWORD '$password';
GRANT pg_read_all_data TO jackys_backup;
"@
$sql | & (Join-Path $PgBin 'psql') -h localhost -U postgres -d postgres -v ON_ERROR_STOP=1 -q -w -f -
$code = $LASTEXITCODE
Remove-Item Env:PGPASSWORD
if ($code -ne 0) { throw 'Could not create the backup login. Check the postgres password.' }

Set-Content -Path (Join-Path $toolDir 'pgpass.conf') -Value "localhost:5432:*:jackys_backup:$password" -Encoding ascii

# Nightly task, run by Windows itself, also when nobody is signed in.
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument ('-NoProfile -ExecutionPolicy Bypass -File "{0}" -Root "{1}"' -f (Join-Path $toolDir 'backup.ps1'), $Root)
$trigger = New-ScheduledTaskTrigger -Daily -At $Time
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable
Register-ScheduledTask -TaskName 'Service Portal backup' -Action $action -Trigger $trigger `
  -Settings $settings -User 'SYSTEM' -RunLevel Highest -Force | Out-Null

Write-Host "Done. A backup will run every day at $Time."
