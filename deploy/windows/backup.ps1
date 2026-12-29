# Nightly backup of the Service Portal: database dump + uploaded files.
param(
  [string]$Root = 'C:\ServicePortal',
  [string]$Database = 'jackys_service_portal',
  [string]$User = 'jackys_backup',
  [string]$PgBin = 'C:\Program Files\PostgreSQL\16\bin',
  [int]$KeepDays = 30,
  [string]$CopyTo = ''   # optional second place, ideally off this server
)
$ErrorActionPreference = 'Stop'

$dbDir = Join-Path $Root 'backups/database'
$fileDir = Join-Path $Root 'backups/attachments'
$source = Join-Path $Root 'attachments'
$log = Join-Path $Root 'logs/backup.log'
$status = Join-Path $Root 'backups/LAST-BACKUP.txt'
New-Item -ItemType Directory -Force -Path $dbDir, $fileDir, (Split-Path $log) | Out-Null

function Write-Log([string]$text) {
  $line = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $text
  Add-Content -Path $log -Value $line
  Write-Host $line
}

# Copy new and changed files. Nothing is ever deleted from the backup.
function Copy-NewFiles([string]$from, [string]$to) {
  if (-not (Test-Path $from)) { return 0 }
  $base = (Get-Item $from).FullName
  $count = 0
  foreach ($file in Get-ChildItem -Path $base -Recurse -File) {
    $target = Join-Path $to $file.FullName.Substring($base.Length + 1)
    $old = Get-Item -Path $target -ErrorAction SilentlyContinue
    if ($old -and $old.Length -eq $file.Length -and $old.LastWriteTimeUtc -ge $file.LastWriteTimeUtc) { continue }
    New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null
    Copy-Item -Path $file.FullName -Destination $target -Force
    $count++
  }
  return $count
}

try {
  Write-Log 'Backup started'
  $env:PGPASSFILE = Join-Path $Root 'backup/pgpass.conf'
  $name = '{0}_{1}.dump' -f $Database, (Get-Date -Format 'yyyy-MM-dd_HHmm')
  $dump = Join-Path $dbDir $name
  $partial = "$dump.partial"

  & (Join-Path $PgBin 'pg_dump') -h localhost -U $User -d $Database -F c -f $partial -w
  if ($LASTEXITCODE -ne 0) { throw "pg_dump failed (code $LASTEXITCODE)" }
  & (Join-Path $PgBin 'pg_restore') --list $partial | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'The dump file cannot be read back' }
  Move-Item -Path $partial -Destination $dump -Force
  Write-Log ('Database saved: {0} ({1:N1} MB)' -f $name, ((Get-Item $dump).Length / 1MB))

  $copied = Copy-NewFiles $source $fileDir
  Write-Log "Uploaded files copied: $copied"

  # Old dumps go only after today's succeeded; the newest 7 always stay.
  Get-ChildItem -Path $dbDir -Filter '*.dump' | Sort-Object LastWriteTime -Descending |
    Select-Object -Skip 7 |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) } |
    Remove-Item -Force

  if ($CopyTo) {
    New-Item -ItemType Directory -Force -Path $CopyTo | Out-Null
    Copy-Item -Path $dump -Destination $CopyTo -Force
    Copy-NewFiles $fileDir (Join-Path $CopyTo 'attachments') | Out-Null
    Write-Log "Second copy written to $CopyTo"
  }

  Set-Content -Path $status -Value ('OK  {0}  {1}' -f (Get-Date -Format 'dd/MM/yyyy HH:mm'), $name)
  Write-Log 'Backup finished OK'
  exit 0
}
catch {
  Write-Log "BACKUP FAILED: $($_.Exception.Message)"
  Set-Content -Path $status -Value ('FAILED  {0}  see logs\backup.log' -f (Get-Date -Format 'dd/MM/yyyy HH:mm'))
  if ($partial -and (Test-Path $partial)) { Remove-Item $partial -Force }
  exit 1
}
