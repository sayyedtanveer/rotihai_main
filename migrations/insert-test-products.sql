-- Insert test products for offer creation
-- Make sure you have a valid chef_id and category_id first

-- Check existing chefs and categories
-- SELECT id, name FROM chefs LIMIT 5;
-- SELECT id, name FROM categories LIMIT 5;

-- Insert test products (adjust chef_id and category_id as needed)
INSERT INTO products (id, name, price, hotel_price, chef_id, category_id, is_available, created_at, updated_at)
VALUES 
  (gen_random_uuid()::text, 'Butter Roti', 1000, 800, (SELECT id FROM chefs LIMIT 1), (SELECT id FROM categories LIMIT 1), true, NOW(), NOW()),
  (gen_random_uuid()::text, 'Garlic Roti', 1200, 1000, (SELECT id FROM chefs LIMIT 1), (SELECT id FROM categories LIMIT 1), true, NOW(), NOW()),
  (gen_random_uuid()::text, 'Paneer Naan', 1500, 1200, (SELECT id FROM chefs LIMIT 1), (SELECT id FROM categories LIMIT 1), true, NOW(), NOW()),
  (gen_random_uuid()::text, 'Plain Dosa', 800, 600, (SELECT id FROM chefs LIMIT 1), (SELECT id FROM categories LIMIT 1), true, NOW(), NOW()),
  (gen_random_uuid()::text, 'Masala Dosa', 1000, 800, (SELECT id FROM chefs LIMIT 1), (SELECT id FROM categories LIMIT 1), true, NOW(), NOW())
ON CONFLICT DO NOTHING;

-- Verify
SELECT COUNT(*), name FROM products GROUP BY name;
