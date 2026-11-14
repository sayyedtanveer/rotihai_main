# PowerShell Migration Script: Add adjustedDistance column to orders table
# Purpose: Automatically run the SQL migration
# Usage: .\scripts\add-adjusted-distance-column.ps1

param(
    [string]$DbUrl = $env:DATABASE_URL,
    [switch]$Help
)

if ($Help) {
    Write-Host @"
Migration Script: Add adjustedDistance column
=============================================

USAGE:
  .\scripts\add-adjusted-distance-column.ps1

OR with custom database URL:
  .\scripts\add-adjusted-distance-column.ps1 -DbUrl "postgresql://user:pass@host:5432/dbname"

ENVIRONMENT:
  - Reads DATABASE_URL from .env automatically
  - Or pass -DbUrl parameter explicitly

WHAT IT DOES:
  1. Connects to your PostgreSQL database
  2. Adds 'adjusted_distance' column to orders table
  3. Column is NULLABLE (backward compatible)
  4. Verifies the column was added successfully

SAFETY:
  - Non-destructive (uses IF NOT EXISTS)
  - Won't break existing data
  - Won't break existing queries
  - Safe to run multiple times

BEFORE RUNNING:
  1. Make sure DATABASE_URL is set in .env
  2. Backup your database (optional but recommended)
  3. Have PostgreSQL client tools installed (psql)

EXAMPLES:
  .\scripts\add-adjusted-distance-column.ps1
  .\scripts\add-adjusted-distance-column.ps1 -DbUrl "postgresql://localhost/rotihai"
"@
    exit 0
}

function Get-DbUrlFromEnv {
    $envPath = ".env"
    if (-not (Test-Path $envPath)) {
        Write-Host "❌ Error: .env file not found at $envPath" -ForegroundColor Red
        return $null
    }

    $dbUrl = Select-String -Path $envPath -Pattern "^DATABASE_URL=" | Select-Object -First 1 | ForEach-Object {
        $_.Line -replace "^DATABASE_URL=", ""
    }

    if ([string]::IsNullOrEmpty($dbUrl)) {
        Write-Host "❌ Error: DATABASE_URL not found in .env" -ForegroundColor Red
        return $null
    }

    return $dbUrl
}

function Parse-DbUrl {
    param([string]$Url)
    
    # PostgreSQL URL format: postgresql://user:password@host:port/database
    if ($Url -match "postgresql://([^:]+):([^@]+)@([^:]+):(\d+)/(.+)") {
        return @{
            User = $matches[1]
            Password = $matches[2]
            Host = $matches[3]
            Port = $matches[4]
            Database = $matches[5]
        }
    }
    
    return $null
}

function Run-Migration {
    param([hashtable]$DbConfig)
    
    Write-Host "🔗 Connecting to database..." -ForegroundColor Cyan
    Write-Host "   Host: $($DbConfig.Host):$($DbConfig.Port)" -ForegroundColor Gray
    Write-Host "   Database: $($DbConfig.Database)" -ForegroundColor Gray
    
    # Read the SQL migration script
    $sqlPath = Join-Path (Split-Path $PSScriptRoot) "scripts/add-adjusted-distance-column.sql"
    
    if (-not (Test-Path $sqlPath)) {
        Write-Host "❌ Error: SQL migration file not found at $sqlPath" -ForegroundColor Red
        return $false
    }

    $sqlContent = Get-Content $sqlPath -Raw

    # Use PostgreSQL psql command to execute the migration
    # We'll use the connection string directly
    try {
        # Set environment variable for psql password authentication
        $env:PGPASSWORD = $DbConfig.Password

        # Execute the SQL
        Write-Host "📝 Running migration..." -ForegroundColor Cyan
        
        $psqlOutput = $sqlContent | psql `
            -h $DbConfig.Host `
            -p $DbConfig.Port `
            -U $DbConfig.User `
            -d $DbConfig.Database `
            2>&1

        if ($LASTEXITCODE -eq 0) {
            Write-Host "✅ Migration completed successfully!" -ForegroundColor Green
            Write-Host ""
            Write-Host "Output:" -ForegroundColor Green
            Write-Host $psqlOutput
            return $true
        } else {
            Write-Host "❌ Migration failed!" -ForegroundColor Red
            Write-Host "Error:" -ForegroundColor Red
            Write-Host $psqlOutput
            return $false
        }
    }
    catch {
        Write-Host "❌ Error running migration: $_" -ForegroundColor Red
        return $false
    }
    finally {
        # Clear the password from environment
        Remove-Item env:PGPASSWORD -ErrorAction SilentlyContinue
    }
}

# Main execution
Write-Host "================================" -ForegroundColor Cyan
Write-Host "RotiHai Database Migration" -ForegroundColor Cyan
Write-Host "Add adjustedDistance column" -ForegroundColor Cyan
Write-Host "================================" -ForegroundColor Cyan
Write-Host ""

# Get database URL
if ([string]::IsNullOrEmpty($DbUrl)) {
    Write-Host "📖 Reading DATABASE_URL from .env..." -ForegroundColor Yellow
    $DbUrl = Get-DbUrlFromEnv
    
    if ([string]::IsNullOrEmpty($DbUrl)) {
        Write-Host ""
        Write-Host "Run this script with -Help to see examples:" -ForegroundColor Yellow
        Write-Host "  .\scripts\add-adjusted-distance-column.ps1 -Help" -ForegroundColor Yellow
        exit 1
    }
}

# Parse database URL
Write-Host "📖 Parsing database URL..." -ForegroundColor Yellow
$DbConfig = Parse-DbUrl -Url $DbUrl

if ($null -eq $DbConfig) {
    Write-Host "❌ Error: Could not parse DATABASE_URL" -ForegroundColor Red
    Write-Host "Expected format: postgresql://user:password@host:port/database" -ForegroundColor Yellow
    exit 1
}

Write-Host "✅ Database URL parsed successfully" -ForegroundColor Green
Write-Host ""

# Run the migration
$success = Run-Migration -DbConfig $DbConfig

Write-Host ""
if ($success) {
    Write-Host "================================" -ForegroundColor Green
    Write-Host "✅ All done! Database updated." -ForegroundColor Green
    Write-Host "================================" -ForegroundColor Green
    Write-Host ""
    Write-Host "Next steps:" -ForegroundColor Cyan
    Write-Host "  1. Deploy the new code: npm run build && git push" -ForegroundColor Gray
    Write-Host "  2. Restart your application" -ForegroundColor Gray
    Write-Host "  3. Create a test order and verify both distances are shown" -ForegroundColor Gray
    exit 0
} else {
    Write-Host "================================" -ForegroundColor Red
    Write-Host "❌ Migration failed!" -ForegroundColor Red
    Write-Host "================================" -ForegroundColor Red
    Write-Host ""
    Write-Host "Troubleshooting:" -ForegroundColor Yellow
    Write-Host "  1. Verify DATABASE_URL in .env" -ForegroundColor Gray
    Write-Host "  2. Check PostgreSQL is running" -ForegroundColor Gray
    Write-Host "  3. Verify psql is installed: psql --version" -ForegroundColor Gray
    Write-Host "  4. Check database credentials" -ForegroundColor Gray
    exit 1
}
