# One-time setup of the local (non-Docker) PostgreSQL for development.
#
#   npm run db:setup-local
#
# Uses the PostgreSQL installed on Windows (service "postgresql-x64-18", port 5432), which starts
# with Windows, so Docker is not needed. Creates the role jain_temple and the databases
# jain_temple + jain_temple_test, restores backups/jain_temple.dump if present (otherwise applies
# the Prisma migrations and seeds), then brings the schema up to date with Prisma.
# Safe to run again: existing role/databases are kept; a restore only happens into an empty database.

$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

$pgBin = $env:PG_BIN
if (-not $pgBin) {
  $pgBin = Get-ChildItem 'C:\Program Files\PostgreSQL' -Directory -ErrorAction SilentlyContinue |
    Sort-Object { [int]($_.Name -replace '\D', '') } -Descending |
    Select-Object -First 1 | ForEach-Object { Join-Path $_.FullName 'bin' }
}
if (-not $pgBin -or -not (Test-Path (Join-Path $pgBin 'psql.exe'))) {
  throw 'PostgreSQL not found under C:\Program Files\PostgreSQL. Install it, or set PG_BIN to its bin folder.'
}
$psql = Join-Path $pgBin 'psql.exe'
$pgRestore = Join-Path $pgBin 'pg_restore.exe'
$pgHost = '127.0.0.1'
$pgPort = if ($env:PG_PORT) { $env:PG_PORT } else { '5432' }

Write-Host "Using PostgreSQL tools in $pgBin (port $pgPort)"
$secure = Read-Host 'Password of the "postgres" superuser (set when PostgreSQL was installed)' -AsSecureString
$env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
  [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))

function Invoke-Admin([string]$sql, [string]$db = 'postgres') {
  $out = & $psql -U postgres -h $pgHost -p $pgPort -d $db -v ON_ERROR_STOP=1 -tAc $sql
  if ($LASTEXITCODE -ne 0) { throw "psql failed: $sql" }
  return $out
}

Invoke-Admin 'select 1' | Out-Null
Write-Host 'Connected as postgres.'

if (-not (Invoke-Admin "select 1 from pg_roles where rolname='jain_temple'")) {
  Invoke-Admin "create role jain_temple login createdb password 'jain_temple'" | Out-Null
  Write-Host 'Created role jain_temple.'
} else {
  Invoke-Admin "alter role jain_temple login createdb password 'jain_temple'" | Out-Null
}

foreach ($db in 'jain_temple', 'jain_temple_test') {
  if (-not (Invoke-Admin "select 1 from pg_database where datname='$db'")) {
    Invoke-Admin "create database $db owner jain_temple" | Out-Null
    Write-Host "Created database $db."
  }
}

# From here on, act as the app user.
$env:PGPASSWORD = 'jain_temple'
$tables = & $psql -U jain_temple -h $pgHost -p $pgPort -d jain_temple -tAc "select count(*) from information_schema.tables where table_schema='public'"
$dump = 'backups\jain_temple.dump'
$restored = $false
if ([int]$tables -eq 0 -and (Test-Path $dump)) {
  Write-Host "Restoring $dump into jain_temple ..."
  & $pgRestore -U jain_temple -h $pgHost -p $pgPort -d jain_temple --no-owner --no-privileges $dump
  if ($LASTEXITCODE -ne 0) { throw 'pg_restore failed.' }
  $restored = $true
}

Write-Host 'Applying Prisma migrations ...'
npx prisma migrate deploy
if ($LASTEXITCODE -ne 0) { throw 'prisma migrate deploy failed.' }

if ([int]$tables -eq 0 -and -not $restored) {
  Write-Host 'Empty database: seeding demo data ...'
  npx prisma db seed
  if ($LASTEXITCODE -ne 0) { throw 'prisma db seed failed.' }
}

Remove-Item Env:PGPASSWORD
Write-Host ''
Write-Host 'Local database ready. Start the API with: npm run start:dev'
