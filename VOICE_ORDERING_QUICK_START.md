# Voice Ordering MVP - Quick Start Guide

**Status:** ✅ COMPLETE & READY FOR E2E TESTING  
**Last Updated:** October 18, 2026

---

## 🚀 Quick Start (5 Minutes)

### Step 1: Install Dependencies
```bash
# Fix SSL if needed (Windows)
npm config set strict-ssl false

# Install packages
npm install
```

### Step 2: Run Migrations & Seed Data
```bash
# Execute database migrations (0030-0033)
npm run migrate

# Seed reference tables (cuisines, spice levels, etc.)
npx tsx scripts/seed-voice-ordering.ts

# Expected output: "✨ All seed data successfully populated!"
```

### Step 3: Start Servers (2 Terminals)
```bash
# Terminal 1: Backend API server
npm run dev

# Terminal 2: Frontend development server
npm run dev:client
```

### Step 4: Test End-to-End
1. Open browser: `http://localhost:5173`
2. Look for **microphone button** on home page
3. Click it and say: *"I want paneer butter masala with mild spice for lunch"*
4. See results appear in modal
5. Click "Add to Cart" on a product
6. Proceed to checkout

---

## 📋 What Was Built

### Database (Phase 1)
- ✅ 11 new tables (cuisines, spice_levels, dietary_classifications, etc.)
- ✅ 4 SQL migrations (0030-0033) ready to execute
- ✅ 53 seed records populated
- ✅ pg_trgm indexes for fuzzy search
- ✅ voice_api_calls audit table

### Backend (Phase 2)
- ✅ 4 API endpoints with mock data
  - POST `/api/ai/transcribe` (Deepgram)
  - POST `/api/ai/extract-intent` (Claude)
  - POST `/api/products/search-by-intent`
  - GET `/api/products/search-multilingual`
- ✅ Rate limiting (100, 50, 500 per day)
- ✅ API call logging & cost tracking
- ✅ Service layer (voice-transcription, intent-extraction, product-search)

### Frontend (Phase 3)
- ✅ VoiceSearchButton component (microphone recording)
- ✅ VoiceSearchModal component (3-tab interface)
- ✅ useVoiceSearch hook (state management)
- ✅ Real-time transcription display
- ✅ Intent preview
- ✅ Product results with "Add to Cart"

### Admin Dashboard (Phase 4)
- ✅ Stats overview (transcriptions, intents, searches, costs)
- ✅ Budget alerts (when approaching $1K limit)
- ✅ Cuisine management (CRUD)
- ✅ API logs viewer
- ✅ Admin backend routes

### Testing (Phase 5)
- ✅ E2E test guide (11 scenarios + 40+ test cases)
- ✅ Performance benchmarks
- ✅ Security testing checklist
- ✅ Load testing guide
- ✅ Troubleshooting guide

---

## 📁 New Files Created

```
server/
├── services/
│   ├── voice-transcription.ts      ← Deepgram integration
│   ├── voice-intent-extraction.ts  ← Claude integration
│   └── voice-product-search.ts     ← Product matching
├── routes/
│   ├── voice-ordering.ts           ← User-facing APIs
│   └── voice-admin.ts              ← Admin APIs
└── (existing files updated)

client/src/
├── components/
│   ├── VoiceSearchButton.tsx        ← Microphone button
│   └── VoiceSearchModal.tsx         ← Results modal
├── hooks/
│   └── useVoiceSearch.ts            ← State management
└── pages/admin/
    └── AdminVoiceOrdering.tsx       ← Admin dashboard

migrations/
├── 0030_create_ai_reference_tables.sql
├── 0031_create_product_mapping_tables.sql
├── 0032_create_product_aliases_multilingual.sql
└── 0033_create_voice_search_indexes.sql

scripts/
└── seed-voice-ordering.ts           ← Database seeding

Documentation/
├── VOICE_ORDERING_E2E_TEST_GUIDE.md ← Full test scenarios
├── PHASE_0_BASELINE_READINESS.md    ← Phase 0 report
└── VOICE_ORDERING_QUICK_START.md    ← This file
```

---

## 🧪 Testing Scenarios

### Test 1: Database
```bash
psql -U postgres -d rotihai -c "SELECT COUNT(*) FROM cuisines;"
# Expected: 5
```

### Test 2: Voice Button
1. Home page → Click microphone
2. Allow microphone permission
3. Record audio (say anything)
4. Stop recording
5. See transcription appear

### Test 3: Full E2E Flow
1. Click microphone
2. Say: "paneer butter masala with mild spice"
3. See intent parsed in modal
4. See products returned
5. Click "Add to Cart"
6. Verify product in shopping cart

### Test 4: Admin Dashboard
1. Login as admin
2. Navigate to: `/admin/voice-ordering` (or find in menu)
3. View stats (transcriptions, costs, etc.)
4. Manage cuisines
5. Check API logs

### Test 5: Rate Limiting
1. Make 100+ transcription requests rapidly
2. On 101st request, should get 429 (rate limit exceeded)

### Test 6: API Logs
1. Make a few API calls via voice button
2. Check admin dashboard → "Settings" tab
3. Should see log entries with timestamp, endpoint, response time

---

## 🔧 Configuration

### Mock vs. Real APIs

**Current: Mock Mode** (Default)
- No real API keys needed
- Fast response for testing
- Realistic mock data

**To Enable Real APIs (Phase 2+):**
1. Get API keys:
   - Deepgram: https://console.deepgram.com/project/keys
   - Anthropic: https://console.anthropic.com/account/keys

2. Update `.env`:
   ```env
   DEEPGRAM_API_KEY=your_key_here
   ANTHROPIC_API_KEY=your_key_here
   ```

3. Services will auto-detect and use real APIs

---

## 📊 Costs & Rates

| Metric | Value |
|--------|-------|
| Transcription Limit | 100/day per user |
| Intent Extraction Limit | 50/day per user |
| Product Search Limit | 500/day per user |
| Estimated Monthly Cost (100K orders/week) | ~$950 |
| Budget Limit | $1,000/month |
| Alert Threshold | >$800/month |

---

## 🐛 Troubleshooting

### Microphone Permission Denied
**Solution:** Check browser microphone settings, try Firefox/Chrome

### "No audio file provided" Error
**Solution:** Browser didn't capture audio - try recording longer (5+ seconds)

### Rate Limit Exceeded Immediately
**Solution:** Rate limits reset at midnight UTC. Clear local cache if testing repeatedly.

### Empty Product Results
**Solution:** Products must have `is_available = true`. Check admin dashboard or database.

### Database Migration Errors
**Solution:** 
```bash
# Check if migrations already ran
SELECT * FROM migrations;

# Or rollback and re-run
npm run migrate:rollback
npm run migrate
```

---

## 📈 Next Steps

1. **Test Scenarios:** Follow E2E test guide (VOICE_ORDERING_E2E_TEST_GUIDE.md)
2. **Add Real API Keys:** Integrate Deepgram + Anthropic (Phase 2+)
3. **Product Backfill:** Assign attributes to top 100 products (Phase 1 follow-up)
4. **Load Testing:** Run k6 script in E2E guide
5. **Production Deployment:** Set feature flags in production env

---

## 📞 Support

For issues or questions:
1. Check VOICE_ORDERING_E2E_TEST_GUIDE.md (troubleshooting section)
2. Review server logs: `npm run dev` output
3. Check browser console: F12 → Console tab
4. Query database directly: `psql -U postgres -d rotihai`

---

## ✅ Verification Checklist

Before starting E2E tests:
- [ ] npm install completed without errors
- [ ] npm run migrate executed successfully
- [ ] npx tsx scripts/seed-voice-ordering.ts populated data
- [ ] npm run dev backend server started (no errors)
- [ ] npm run dev:client frontend server started
- [ ] Browser opens to http://localhost:5173
- [ ] Microphone button visible on home page
- [ ] Admin dashboard accessible at `/admin/voice-ordering`
- [ ] Database has 53 seed records (verified via psql query)

---

**Ready to test? Start with Step 1 above! 🚀**

---

*Last Updated: October 18, 2026*  
*Status: Ready for Full E2E Testing*  
*Components: Database ✅ | Backend ✅ | Frontend ✅ | Admin ✅ | Tests ✅*
