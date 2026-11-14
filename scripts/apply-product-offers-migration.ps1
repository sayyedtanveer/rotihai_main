# Apply Product Offers Migration

# Parse .env file
$env_file = ".env"
$env_vars = @{}

Get-Content $env_file | ForEach-Object {
    if ($_ -match "^([^#=]+)=(.*)$") {
        $key = $matches[1].Trim()
        $value = $matches[2].Trim()
        $env_vars[$key] = $value
    }
}

$databaseUrl = $env_vars["DATABASE_URL"]
Write-Host "Database: $($databaseUrl -replace ':[^@]*@', ':***@')" -ForegroundColor Green

# Parse URL
$pattern = "postgresql://([^:]+):([^@]+)@([^:]+):(\d+)/(\w+)"
if ($databaseUrl -match $pattern) {
    $user = $matches[1]
    $password = $matches[2]
    $host = $matches[3]
    $port = $matches[4]
    $database = $matches[5]
} else {
    Write-Host "Error: Could not parse DATABASE_URL" -ForegroundColor Red
    exit 1
}

# Create SQL file
$sqlContent = @'
CREATE TABLE IF NOT EXISTS product_offers (
  id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  promotional_price INTEGER NOT NULL,
  max_discounted_quantity INTEGER NOT NULL,
  max_order_quantity INTEGER,
  valid_from TIMESTAMP WITH TIME ZONE NOT NULL,
  valid_until TIMESTAMP WITH TIME ZONE NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  activated_at TIMESTAMP WITH TIME ZONE,
  deactivated_at TIMESTAMP WITH TIME ZONE,
  max_redemptions INTEGER,
  redemption_count INTEGER NOT NULL DEFAULT 0,
  created_by_admin_id VARCHAR(36),
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_product_offers_active_product 
  ON product_offers(product_id, is_active) WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_product_offers_product_id ON product_offers(product_id);
CREATE INDEX IF NOT EXISTS idx_product_offers_active ON product_offers(is_active);
CREATE INDEX IF NOT EXISTS idx_product_offers_validity ON product_offers(valid_from, valid_until);
CREATE INDEX IF NOT EXISTS idx_product_offers_created ON product_offers(created_at);

CREATE TABLE IF NOT EXISTS offer_usages (
  id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  offer_id VARCHAR(36) NOT NULL REFERENCES product_offers(id) ON DELETE CASCADE,
  order_id VARCHAR(36) NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  ordered_quantity INTEGER NOT NULL,
  discounted_quantity INTEGER NOT NULL,
  regular_quantity INTEGER NOT NULL,
  promotional_price INTEGER NOT NULL,
  regular_price INTEGER NOT NULL,
  line_discount INTEGER NOT NULL,
  line_total INTEGER NOT NULL,
  used_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_offer_usages_offer_id ON offer_usages(offer_id);
CREATE INDEX IF NOT EXISTS idx_offer_usages_order_id ON offer_usages(order_id);
CREATE INDEX IF NOT EXISTS idx_offer_usages_product_id ON offer_usages(product_id);
CREATE INDEX IF NOT EXISTS idx_offer_usages_created ON offer_usages(used_at);

CREATE UNIQUE INDEX IF NOT EXISTS uq_offer_usages_offer_order 
  ON offer_usages(offer_id, order_id);
'@

$sqlFile = "migration.sql"
$sqlContent | Set-Content $sqlFile

Write-Host "`nApplying migration..." -ForegroundColor Cyan
$env:PGPASSWORD = $password

& psql -h $host -U $user -d $database -p $port -f $sqlFile

$exitCode = $LASTEXITCODE
Remove-Item $sqlFile -Force

if ($exitCode -eq 0) {
    Write-Host "`nSuccess! Tables created:" -ForegroundColor Green
    Write-Host "  - product_offers" -ForegroundColor Green
    Write-Host "  - offer_usages" -ForegroundColor Green
    Write-Host "`nRestart server: npm run dev" -ForegroundColor Yellow
} else {
    Write-Host "`nFailed with exit code: $exitCode" -ForegroundColor Red
}

exit $exitCode
