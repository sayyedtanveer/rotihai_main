#!/bin/bash

# Voice Ordering MVP - Complete Setup & Testing Commands
# Copy and paste commands below to set up and test the entire system

echo "🎉 RotiHai Voice Ordering MVP - Setup & Testing"
echo "=============================================="
echo ""

# ============================================================
# STEP 1: Install Dependencies
# ============================================================
echo "📦 STEP 1: Installing dependencies..."
echo "Command: npm install"
echo ""
echo "If SSL error occurs, run first:"
echo "  npm config set strict-ssl false"
echo ""

# ============================================================
# STEP 2: Database Setup
# ============================================================
echo "🗄️  STEP 2: Database migrations & seeding..."
echo ""
echo "Run migrations (creates 11 new tables):"
echo "  npm run migrate"
echo ""
echo "Seed reference data (53 records):"
echo "  npx tsx scripts/seed-voice-ordering.ts"
echo ""
echo "Expected output:"
echo "  ✨ All seed data successfully populated!"
echo "  Summary:"
echo "   ✓ Cuisines: 5"
echo "   ✓ Spice Levels: 4"
echo "   ✓ Dietary Classifications: 6"
echo "   ✓ Ingredients: 20"
echo "   ✓ Flavor Profiles: 8"
echo "   ✓ Meal Contexts: 4"
echo "   ✓ Preparation Methods: 6"
echo ""

# ============================================================
# STEP 3: Verify Database Setup
# ============================================================
echo "✅ STEP 3: Verify database (optional)..."
echo ""
echo "Connect to PostgreSQL and run:"
echo "  psql -U postgres -d rotihai"
echo ""
echo "Then execute these SQL queries:"
echo "  SELECT COUNT(*) FROM cuisines;              -- Expected: 5"
echo "  SELECT COUNT(*) FROM spice_levels;          -- Expected: 4"
echo "  SELECT COUNT(*) FROM dietary_classifications; -- Expected: 6"
echo "  SELECT COUNT(*) FROM ingredients;           -- Expected: 20"
echo "  SELECT COUNT(*) FROM voice_api_calls;       -- Expected: 0 (will log API calls)"
echo ""

# ============================================================
# STEP 4: Start Development Servers
# ============================================================
echo "🚀 STEP 4: Start development servers..."
echo ""
echo "Open TWO terminals and run:"
echo ""
echo "Terminal 1 (Backend API server on port 5000):"
echo "  npm run dev"
echo ""
echo "Terminal 2 (Frontend dev server on port 5173):"
echo "  npm run dev:client"
echo ""
echo "Both should start without errors."
echo ""

# ============================================================
# STEP 5: Test Voice Ordering in Browser
# ============================================================
echo "🎤 STEP 5: Test voice ordering..."
echo ""
echo "1. Open browser: http://localhost:5173"
echo "2. Look for MICROPHONE BUTTON on home page (top right)"
echo "3. Click the microphone button"
echo "4. Allow browser microphone permission"
echo "5. Record audio: say 'I want paneer butter masala with mild spice for lunch'"
echo "6. Stop recording"
echo "7. See results in Voice Search Modal"
echo "8. Click 'Add to Cart' on a product"
echo "9. Verify product in shopping cart"
echo "10. Proceed through normal checkout"
echo ""

# ============================================================
# STEP 6: Test Admin Dashboard
# ============================================================
echo "👨‍💼 STEP 6: Test admin dashboard..."
echo ""
echo "1. Login as admin"
echo "2. Navigate to admin panel"
echo "3. Look for 'Voice Ordering' management section"
echo "4. URL: /admin/voice-ordering"
echo ""
echo "Admin Dashboard Features:"
echo "  • Stats Overview: Transcriptions, Intents, Searches, Cost, Confidence"
echo "  • Cuisines Tab: View, Add, Edit, Delete cuisines"
echo "  • Attributes Tab: Manage spice levels, dietary types"
echo "  • Products Tab: Product attribute backfill progress"
echo "  • Settings Tab: Rate limits, budget, feature flags"
echo ""

# ============================================================
# STEP 7: Test API Endpoints (curl)
# ============================================================
echo "🔌 STEP 7: Test API endpoints manually..."
echo ""
echo "Get user JWT token first (from login)"
echo ""

echo "Test 1: Intent Extraction"
echo "curl -X POST http://localhost:5000/api/ai/extract-intent \\"
echo "  -H 'Authorization: Bearer YOUR_JWT_TOKEN' \\"
echo "  -H 'Content-Type: application/json' \\"
echo "  -d '{\"text\": \"I want paneer butter masala\"}'"
echo ""

echo "Test 2: Multilingual Search"
echo "curl -X GET 'http://localhost:5000/api/products/search-multilingual?q=paneer' \\"
echo "  -H 'Authorization: Bearer YOUR_JWT_TOKEN'"
echo ""

echo "Test 3: Product Search by Intent"
echo "curl -X POST http://localhost:5000/api/products/search-by-intent \\"
echo "  -H 'Authorization: Bearer YOUR_JWT_TOKEN' \\"
echo "  -H 'Content-Type: application/json' \\"
echo "  -d '{\"cuisine\":\"Indian\",\"spiceLevel\":\"Mild\",\"quantity\":1}'"
echo ""

echo "Test 4: Admin Stats"
echo "curl -X GET http://localhost:5000/api/admin/voice-ordering/stats \\"
echo "  -H 'Authorization: Bearer YOUR_ADMIN_TOKEN'"
echo ""

# ============================================================
# STEP 8: View Database Logs
# ============================================================
echo "📊 STEP 8: View API logs in database..."
echo ""
echo "psql -U postgres -d rotihai"
echo "SELECT * FROM voice_api_calls ORDER BY created_at DESC LIMIT 10;"
echo ""
echo "Shows: user_id, endpoint, call_type, response_time_ms, created_at"
echo ""

# ============================================================
# STEP 9: Rate Limit Testing
# ============================================================
echo "⏱️  STEP 9: Test rate limiting..."
echo ""
echo "Make 101 intent extraction requests (limit is 50/day):"
echo "for i in {1..51}; do"
echo "  curl -X POST http://localhost:5000/api/ai/extract-intent \\"
echo "    -H 'Authorization: Bearer YOUR_JWT_TOKEN' \\"
echo "    -H 'Content-Type: application/json' \\"
echo "    -d '{\"text\": \"paneer butter masala\"}'"
echo "done"
echo ""
echo "On 51st request, should get 429 (Rate Limit Exceeded)"
echo ""

# ============================================================
# STEP 10: Run Performance Tests
# ============================================================
echo "⚡ STEP 10: Run performance tests (optional)..."
echo ""
echo "Install Apache Bench:"
echo "  # macOS: brew install httpd"
echo "  # Linux: sudo apt-get install apache2-utils"
echo "  # Windows: Download from https://httpd.apache.org/"
echo ""
echo "Run 100 requests:"
echo "  ab -n 100 -c 10 http://localhost:5000/api/ai/extract-intent"
echo ""
echo "Expected results:"
echo "  • Requests per second: >50"
echo "  • Mean time: <500ms"
echo "  • 90% below: <1000ms"
echo ""

# ============================================================
# STEP 11: Load Testing (Advanced)
# ============================================================
echo "🔥 STEP 11: Load testing with k6 (optional)..."
echo ""
echo "Install k6: https://k6.io/docs/getting-started/installation/"
echo ""
echo "Create load-test.js:"
echo "  import http from 'k6/http';"
echo "  import { check } from 'k6';"
echo "  export default function () {"
echo "    const response = http.post("
echo "      'http://localhost:5000/api/ai/extract-intent',"
echo "      JSON.stringify({ text: 'paneer butter masala' }),"
echo "      { headers: { 'Content-Type': 'application/json' } }"
echo "    );"
echo "    check(response, { 'status is 200': (r) => r.status === 200 });"
echo "  }"
echo "  export const options = {"
echo "    vus: 50,"
echo "    duration: '1m',"
echo "  };"
echo ""
echo "Run test: k6 run load-test.js"
echo ""

# ============================================================
# STEP 12: Troubleshooting
# ============================================================
echo "🐛 STEP 12: Troubleshooting..."
echo ""
echo "Issue: 'npm: command not found'"
echo "Solution: Install Node.js from https://nodejs.org/"
echo ""

echo "Issue: Database connection error"
echo "Solution: Check DATABASE_URL in .env, verify PostgreSQL is running"
echo ""

echo "Issue: Microphone not working"
echo "Solution: Check browser microphone permissions, try Firefox/Chrome"
echo ""

echo "Issue: API timeout"
echo "Solution: Check backend server logs, verify network connectivity"
echo ""

echo "Issue: Port already in use"
echo "Kill existing process:"
echo "  Windows: netstat -ano | findstr :5000"
echo "  macOS/Linux: lsof -i :5000"
echo ""

# ============================================================
# STEP 13: File Locations
# ============================================================
echo "📁 STEP 13: Key file locations..."
echo ""
echo "Database:"
echo "  • migrations/0030_create_ai_reference_tables.sql"
echo "  • migrations/0031_create_product_mapping_tables.sql"
echo "  • migrations/0032_create_product_aliases_multilingual.sql"
echo "  • migrations/0033_create_voice_search_indexes.sql"
echo ""

echo "Backend:"
echo "  • server/services/voice-transcription.ts"
echo "  • server/services/voice-intent-extraction.ts"
echo "  • server/services/voice-product-search.ts"
echo "  • server/routes/voice-ordering.ts"
echo "  • server/routes/voice-admin.ts"
echo ""

echo "Frontend:"
echo "  • client/src/components/VoiceSearchButton.tsx"
echo "  • client/src/components/VoiceSearchModal.tsx"
echo "  • client/src/hooks/useVoiceSearch.ts"
echo "  • client/src/pages/admin/AdminVoiceOrdering.tsx"
echo ""

echo "Documentation:"
echo "  • VOICE_ORDERING_QUICK_START.md"
echo "  • VOICE_ORDERING_E2E_TEST_GUIDE.md"
echo "  • PHASE_0_BASELINE_READINESS.md"
echo ""

# ============================================================
# STEP 14: Configuration
# ============================================================
echo "⚙️  STEP 14: Configuration..."
echo ""
echo "Current .env settings (mock mode - for testing):"
echo "  DEEPGRAM_API_KEY=                    (empty = use mock)"
echo "  ANTHROPIC_API_KEY=                   (empty = use mock)"
echo "  ENABLE_VOICE_ORDERING=true"
echo "  ENABLE_TRANSCRIPTION_API=true"
echo "  ENABLE_INTENT_EXTRACTION_API=true"
echo ""

echo "To use real APIs (Phase 2+):"
echo "1. Get Deepgram key: https://console.deepgram.com/project/keys"
echo "2. Get Anthropic key: https://console.anthropic.com/account/keys"
echo "3. Add to .env:"
echo "   DEEPGRAM_API_KEY=your_key_here"
echo "   ANTHROPIC_API_KEY=your_key_here"
echo ""

# ============================================================
# Summary
# ============================================================
echo ""
echo "=============================================="
echo "✅ Setup Complete!"
echo "=============================================="
echo ""
echo "Summary:"
echo "  1. npm install - Install dependencies"
echo "  2. npm run migrate - Run database migrations"
echo "  3. npx tsx scripts/seed-voice-ordering.ts - Seed data"
echo "  4. npm run dev (Terminal 1) - Start backend"
echo "  5. npm run dev:client (Terminal 2) - Start frontend"
echo "  6. Open http://localhost:5173 - Test in browser"
echo ""
echo "Next steps:"
echo "  • Follow VOICE_ORDERING_QUICK_START.md for detailed walkthrough"
echo "  • Use VOICE_ORDERING_E2E_TEST_GUIDE.md for comprehensive testing"
echo "  • Check PHASE_0_BASELINE_READINESS.md for architecture details"
echo ""
echo "Ready to test? Start with command: npm install"
echo ""
