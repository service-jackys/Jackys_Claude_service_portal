# Proves the newest backup can be restored. Uses a temporary database and removes it.
param(
  [string]$Root = 'C:\ServicePortal',
  [string]$PgBin = 'C:\Program Files\PostgreSQL\16\bin'
)
$ErrorActionPreference = 'Stop'

$dump = Get-ChildItem -Path (Join-Path $Root 'backups/database') -Filter '*.dump' |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $dump) { throw 'No backup found.' }
Write-Host "Testing $($dump.Name)"

$secure = Read-Host 'Type the postgres password (it is not shown or saved)' -AsSecureString
$env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR(
  [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
$db = 'jackys_restore_test'
try {
  & (Join-Path $PgBin 'createdb') -h localhost -U postgres -w $db
  if ($LASTEXITCODE -ne 0) { throw 'Could not create the test database.' }
  & (Join-Path $PgBin 'pg_restore') -h localhost -U postgres -w -d $db --no-owner --exit-on-error $dump.FullName
  if ($LASTEXITCODE -ne 0) { throw 'RESTORE FAILED.' }
  $tables = & (Join-Path $PgBin 'psql') -h localhost -U postgres -w -d $db -t -A -c "select count(*) from information_schema.tables where table_schema not in ('pg_catalog','information_schema')"
  Write-Host "RESTORE OK: $tables tables restored."
  & (Join-Path $PgBin 'dropdb') -h localhost -U postgres -w $db
}
finally {
  Remove-Item Env:PGPASSWORD
}
