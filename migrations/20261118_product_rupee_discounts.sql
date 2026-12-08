-- MANUAL, ONE-TIME DATA CONVERSION. No new column or table.
-- Use only while products.offer_percentage still contains the OLD percentages.
-- Do not run again after conversion or after entering rupee discounts in Admin Products.
-- Existing column/API names are retained; the value now means rupees off one listed product/bundle.
-- Review the preview and take a database backup before executing the UPDATE.
SELECT id, name, price, offer_percentage AS old_percentage,
 GREATEST(0, price - ROUND(price * (1 - offer_percentage / 100.0)))::integer AS rupee_discount
FROM products WHERE offer_percentage > 0;

BEGIN;
UPDATE products
SET offer_percentage = GREATEST(0, price - ROUND(price * (1 - offer_percentage / 100.0)))::integer
WHERE offer_percentage > 0;
COMMIT;
-- Product-level rupee discount applies to all selected sizes. Review variant-product offers manually.
-- If the previously proposed offer_amount column was already added manually, this code does not use it.
