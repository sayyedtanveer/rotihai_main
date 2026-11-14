#!/usr/bin/env node
/**
 * Simple migration runner for product_offers table
 * Run with: node run-migration.js
 */

import { Pool } from 'pg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function runMigration() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
  });

  try {
    console.log('📋 Reading migration file...');
    const migrationPath = path.join(__dirname, 'migrations', '0015_product_offers.sql');
    const sql = fs.readFileSync(migrationPath, 'utf8');

    console.log('🚀 Running migration...');
    const result = await pool.query(sql);
    
    console.log('✅ Migration completed successfully!');
    console.log('Created tables:');
    console.log('  - product_offers');
    console.log('  - offer_usages');
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Migration failed:', error.message);
    console.error(error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

runMigration();
