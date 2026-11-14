# Database Migration Guide: Add adjustedDistance Column

## Overview
This migration adds a new `adjustedDistance` column to the `orders` table to store the distance after the road distance multiplier is applied.

**Status**: ✅ Ready to run
**Type**: Backward compatible (non-breaking)
**Time**: < 1 second on any database size
**Risk**: None - column is NULLABLE

---

## What Gets Changed

### Before
```sql
CREATE TABLE orders (
  id VARCHAR PRIMARY KEY,
  distance DECIMAL(5, 2),
  deliveryFee INTEGER,
  ...
);
```

### After
```sql
CREATE TABLE orders (
  id VARCHAR PRIMARY KEY,
  distance DECIMAL(5, 2),              -- Raw Haversine distance (0.8 km)
  adjustedDistance DECIMAL(5, 2),      -- After multiplier (1.2 km) ← NEW
  deliveryFee INTEGER,
  ...
);
```

---

## How to Run

### Option 1: PowerShell Script (Recommended)

**Prerequisites**:
- PostgreSQL command-line tools installed (`psql`)
- `.env` file with `DATABASE_URL` set

**Run**:
```powershell
.\scripts\add-adjusted-distance-column.ps1
```

**With custom database URL**:
```powershell
.\scripts\add-adjusted-distance-column.ps1 -DbUrl "postgresql://user:pass@host:5432/dbname"
```

**Get help**:
```powershell
.\scripts\add-adjusted-distance-column.ps1 -Help
```

---

### Option 2: Manual SQL Execution

**Using pgAdmin (GUI)**:
1. Connect to your RotiHai database
2. Open "Query Tool"
3. Copy content from `scripts/add-adjusted-distance-column.sql`
4. Paste into query editor
5. Click "Execute"

**Using psql (CLI)**:
```bash
# From the project root
psql $DATABASE_URL < scripts/add-adjusted-distance-column.sql
```

**Using DBeaver**:
1. Right-click database → "SQL Editor" → "Open SQL script"
2. Open `scripts/add-adjusted-distance-column.sql`
3. Click "Execute"

---

## What the Migration Does

```sql
-- 1. Add the column (if it doesn't already exist)
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "adjusted_distance" DECIMAL(5, 2);

-- 2. Add documentation comment
COMMENT ON COLUMN "orders"."adjusted_distance" IS '...';

-- 3. Verify it was created
SELECT ... FROM information_schema.columns WHERE ...
```

**Key Points**:
- Uses `IF NOT EXISTS` - safe to run multiple times
- Column is NULLABLE - old orders can have NULL value
- No data is modified
- Backward compatible - zero impact on existing code

---

## Verification

### After Running Migration

**Check the column was created**:
```sql
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_name = 'orders'
AND column_name IN ('distance', 'adjusted_distance');
```

**Expected output**:
```
column_name        | data_type | is_nullable
---|---|---
distance           | numeric   | YES
adjusted_distance  | numeric   | YES
```

**Count orders**:
```sql
SELECT COUNT(*) FROM orders;
```

If your database is running, all queries should execute without error.

---

## Rollback (If Needed)

If you need to undo this migration:

```sql
-- Drop the column
ALTER TABLE "orders" DROP COLUMN IF EXISTS "adjusted_distance";

-- Verify it's gone
SELECT COUNT(*) FROM information_schema.columns 
WHERE table_name = 'orders' AND column_name = 'adjusted_distance';
-- Should return: 0
```

---

## Timeline

1. **Before Deploying Code**:
   - Run this migration ← YOU ARE HERE
   - Database now has the column

2. **Deploy Code**:
   ```bash
   npm run build
   git push
   ```

3. **After Deployment**:
   - Application uses both `distance` and `adjustedDistance`
   - New orders populate both fields
   - Admin sees both values
   - Customer sees both distances at checkout

---

## FAQ

### Q: What happens to old orders?
**A**: Their `adjustedDistance` will be NULL. This is fine - the app handles NULL gracefully. You don't need to migrate historical data.

### Q: Will this break anything?
**A**: No. The column is completely optional. All existing code continues to work.

### Q: Can I run this multiple times?
**A**: Yes, it's safe. The script uses `IF NOT EXISTS` so it's idempotent.

### Q: How long does it take?
**A**: < 1 second, even on large databases (millions of orders).

### Q: What if I have replication?
**A**: Migration is safe for replicated databases. Apply to primary, replicates automatically.

### Q: Do I need a backup?
**A**: This migration is so low-risk a backup isn't necessary, but it's always good practice to backup before any database change.

---

## Testing After Migration

### 1. Verify Column Exists
```sql
SELECT column_name FROM information_schema.columns 
WHERE table_name = 'orders';
```
Should see `adjusted_distance` in the list.

### 2. Create a Test Order
```bash
# Start your app
npm run dev

# Place an order through the UI
# OR use the API directly
```

### 3. Check the Database
```sql
SELECT distance, adjustedDistance, deliveryFee 
FROM orders 
ORDER BY createdAt DESC 
LIMIT 1;
```

**Expected with multiplier enabled (1.5x)**:
```
distance | adjustedDistance | deliveryFee
---------|------------------|----------
0.8      | 1.2              | 75
```

### 4. Verify Admin Display
- Go to Admin > Orders
- Should see: `0.8 km → 1.2 km`

---

## Troubleshooting

### psql: command not found
**Solution**: Install PostgreSQL client tools
```bash
# macOS
brew install libpq

# Windows (already installed if you have PostgreSQL)
# Ubuntu/Debian
sudo apt install postgresql-client
```

### Connection refused
**Solution**: Check DATABASE_URL in `.env`
```bash
# Verify the URL
cat .env | grep DATABASE_URL

# Test connection manually
psql $DATABASE_URL -c "SELECT 1"
```

### Permission denied
**Solution**: Verify database user has ALTER TABLE permission
```sql
-- User must have at least these permissions:
GRANT USAGE ON SCHEMA public TO your_user;
GRANT CREATE ON SCHEMA public TO your_user;
```

### Column already exists
**Solution**: This is fine! The script handles it gracefully. Just run migration again:
```powershell
.\scripts\add-adjusted-distance-column.ps1
```

---

## Next Steps

After running migration:

1. ✅ Run the migration (you're here)
2. Deploy code:
   ```bash
   npm run build
   git push
   ```
3. Restart application
4. Test by creating a new order
5. Verify admin displays both distances
6. Enable multiplier in admin settings (optional)

---

## Support

If something goes wrong:

1. Check `.env` DATABASE_URL is correct
2. Verify PostgreSQL is running
3. Run: `psql $DATABASE_URL -c "SELECT 1"` to test connection
4. Check error message in the terminal
5. Review troubleshooting section above
