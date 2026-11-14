# PowerShell Script: Run populate-adjusted-distances migration
# Usage: .\scripts\run-populate-distances.ps1

Write-Host "================================" -ForegroundColor Cyan
Write-Host "RotiHai Database Migration" -ForegroundColor Cyan
Write-Host "Populate Adjusted Distances" -ForegroundColor Cyan
Write-Host "================================" -ForegroundColor Cyan
Write-Host ""

# Check if Node.js is installed
Write-Host "🔍 Checking Node.js installation..." -ForegroundColor Yellow
$nodeVersion = node --version
if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Error: Node.js is not installed or not in PATH" -ForegroundColor Red
    Write-Host "   Please install Node.js from https://nodejs.org/" -ForegroundColor Yellow
    exit 1
}

Write-Host "✅ Node.js found: $nodeVersion" -ForegroundColor Green
Write-Host ""

# Run the migration using tsx (handles TypeScript directly)
Write-Host "📝 Running migration script..." -ForegroundColor Cyan
Write-Host "   This will populate adjustedDistance for all existing orders" -ForegroundColor Gray
Write-Host ""

try {
    # Try using npx tsx first (if installed)
    $txsExists = npx tsx --version 2>$null
    
    if ($LASTEXITCODE -eq 0) {
        Write-Host "🚀 Using tsx to run TypeScript..." -ForegroundColor Cyan
        npx tsx scripts/populate-adjusted-distances.ts
    } else {
        # Fallback to ts-node
        Write-Host "🚀 Using ts-node to run TypeScript..." -ForegroundColor Cyan
        npx ts-node scripts/populate-adjusted-distances.ts
    }

    if ($LASTEXITCODE -eq 0) {
        Write-Host ""
        Write-Host "✅ Migration completed successfully!" -ForegroundColor Green
        Write-Host ""
        Write-Host "Next steps:" -ForegroundColor Cyan
        Write-Host "  1. Refresh the admin orders page in your browser (Ctrl+R or Cmd+R)" -ForegroundColor Gray
        Write-Host "  2. Check if distances now show as: '0.8 km → 1.2 km'" -ForegroundColor Gray
        Write-Host "  3. Create a new test order to verify new orders populate the field" -ForegroundColor Gray
    } else {
        Write-Host ""
        Write-Host "❌ Migration failed!" -ForegroundColor Red
        Write-Host "   Check the error messages above" -ForegroundColor Yellow
        exit 1
    }
} catch {
    Write-Host ""
    Write-Host "❌ Error running migration: $_" -ForegroundColor Red
    exit 1
}
