# Voice Ordering MVP - End-to-End Test Guide

**Status:** Ready for E2E Testing  
**Date:** October 18, 2026  
**Scope:** Full stack testing covering Database, Backend APIs, Frontend UI, Admin Dashboard

---

## Pre-Test Setup

### 1. Database Setup
```bash
# Run migrations (0030-0033)
npm run migrate

# Seed reference data
npx tsx scripts/seed-voice-ordering.ts
```

### 2. Environment Configuration
Update `.env` file:
```env
DEEPGRAM_API_KEY=                    # Leave empty for mock testing
ANTHROPIC_API_KEY=                   # Leave empty for mock testing
ENABLE_VOICE_ORDERING=true
ENABLE_TRANSCRIPTION_API=true
ENABLE_INTENT_EXTRACTION_API=true
```

### 3. Start Development Servers
```bash
# Terminal 1: Backend
npm run dev

# Terminal 2: Frontend
npm run dev:client
```

---

## Test Scenarios

### Scenario 1: Database & Schema Validation

**Steps:**
1. Connect to PostgreSQL database
```sql
-- Check tables exist
SELECT table_name FROM information_schema.tables 
WHERE table_schema = 'public' 
AND table_name LIKE 'cuisine%' OR table_name LIKE 'spice%';

-- Count seeded records
SELECT COUNT(*) FROM cuisines;
SELECT COUNT(*) FROM spice_levels;
SELECT COUNT(*) FROM dietary_classifications;
```

**Expected Results:**
- ✅ 11 new tables present (cuisines, spice_levels, etc.)
- ✅ 53 seed records populated (5 cuisines, 4 spice levels, etc.)
- ✅ pg_trgm extension enabled
- ✅ All indexes created successfully

---

### Scenario 2: Backend API - Voice Transcription

**Test Case 2.1: Successful Transcription (Mock)**

```bash
# Create a test audio file (or use existing)
curl -X POST http://localhost:5000/api/ai/transcribe \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -F "audio=@test-audio.mp3"
```

**Expected Response (200):**
```json
{
  "text": "[MOCK] I would like paneer butter masala with mild spice level for lunch today",
  "language": "en",
  "confidence": 0.85,
  "duration": 5
}
```

**Test Case 2.2: Rate Limit Enforcement (100/day)**

```bash
# Make 101 transcription requests rapidly
for i in {1..101}; do
  curl -X POST http://localhost:5000/api/ai/transcribe \
    -H "Authorization: Bearer YOUR_JWT_TOKEN" \
    -F "audio=@test-audio.mp3"
done
```

**Expected Response (429 on 101st call):**
```json
{
  "error": "Rate limit exceeded",
  "message": "You have reached your daily transcription limit (100/day)"
}
```

**Test Case 2.3: Missing Audio File**

```bash
curl -X POST http://localhost:5000/api/ai/transcribe \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"
```

**Expected Response (400):**
```json
{
  "error": "No audio file provided"
}
```

---

### Scenario 3: Backend API - Intent Extraction

**Test Case 3.1: Successful Intent Extraction (Mock)**

```bash
curl -X POST http://localhost:5000/api/ai/extract-intent \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "text": "I would like paneer butter masala with mild spice for lunch"
  }'
```

**Expected Response (200):**
```json
{
  "intent": {
    "cuisine": "Indian",
    "spiceLevel": "Mild",
    "dietaryRequirement": null,
    "ingredients": ["paneer", "butter"],
    "mealType": "Lunch",
    "priceRange": null,
    "quantity": 1,
    "keywords": ["would", "like", "paneer", "butter", "masala", "mild", "spice", "lunch"],
    "confidence": 0.85,
    "rawText": "I would like paneer butter masala with mild spice for lunch"
  }
}
```

**Test Case 3.2: Intent Extraction Rate Limit (50/day)**

```bash
# Make 51 intent extraction requests
for i in {1..51}; do
  curl -X POST http://localhost:5000/api/ai/extract-intent \
    -H "Authorization: Bearer YOUR_JWT_TOKEN" \
    -H "Content-Type: application/json" \
    -d '{"text": "paneer butter masala"}'
done
```

**Expected Response (429 on 51st call):**
```json
{
  "error": "Rate limit exceeded",
  "message": "You have reached your daily intent extraction limit (50/day)"
}
```

---

### Scenario 4: Backend API - Product Search

**Test Case 4.1: Search by Intent**

```bash
curl -X POST http://localhost:5000/api/products/search-by-intent \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "cuisine": "Indian",
    "spiceLevel": "Mild",
    "mealType": "Lunch",
    "quantity": 1
  }'
```

**Expected Response (200):**
```json
{
  "status": "success",
  "intent": { /* ... */ },
  "products": [
    {
      "id": "prod-123",
      "name": "Paneer Butter Masala",
      "price": 250,
      "rating": 4.5,
      "isAvailable": true
    }
    /* ... up to 20 products ... */
  ],
  "totalCount": 12,
  "executionTimeMs": 45
}
```

**Test Case 4.2: Multilingual Search (Fuzzy)**

```bash
curl -X GET "http://localhost:5000/api/products/search-multilingual?q=paneer&limit=20" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"
```

**Expected Response (200):**
```json
{
  "products": [
    {
      "id": "prod-123",
      "name": "Paneer Butter Masala",
      "price": 250
    },
    {
      "id": "prod-124",
      "name": "Paneer Tikka Masala",
      "price": 280
    }
  ],
  "totalCount": 5,
  "executionTimeMs": 30
}
```

---

### Scenario 5: API Call Logging & Rate Limiting

**Test Case 5.1: Verify API Calls Logged**

```sql
-- Check voice_api_calls table
SELECT * FROM voice_api_calls 
WHERE user_id = 'your-user-id' 
ORDER BY created_at DESC 
LIMIT 10;
```

**Expected Results:**
- ✅ Each API call logged with: userId, endpoint, callType, responseTime
- ✅ Can track usage per user per day
- ✅ Cost tokens calculated (for real API integration)

---

### Scenario 6: Frontend UI - Voice Search Button

**Steps:**
1. Navigate to home page: `http://localhost:5173`
2. Look for voice search button (microphone icon)
3. Click microphone button

**Expected Behavior:**
- ✅ Browser requests microphone permission
- ✅ Button shows "Listening..." state
- ✅ Record audio (e.g., "I want paneer butter masala")
- ✅ Click button again to stop recording
- ✅ Audio sent to `/api/ai/transcribe`
- ✅ Transcription displayed

**UI Elements:**
- Microphone button (when NOT recording)
- Stop button (red, when recording)
- "Listening..." indicator with animated pulse
- Error toast if microphone denied

---

### Scenario 7: Frontend UI - Voice Search Modal

**Steps:**
1. Start voice search (Scenario 6)
2. Wait for transcription to complete
3. View Voice Search Modal with tabs

**Expected Tabs:**
1. **Record Tab:**
   - Voice button with recording state
   - Transcription text display
   - Loading indicator during intent extraction
   - Error messages if any

2. **Intent Tab:**
   - Cuisine: Indian
   - Spice Level: Mild
   - Meal Type: Lunch
   - Ingredients: paneer, butter
   - Confidence: 85%

3. **Results Tab:**
   - List of matching products (up to 20)
   - Each product card shows: name, description, price
   - "Add to Cart" button per product

**Expected Behavior:**
- ✅ Tab 1 (Record): Always enabled
- ✅ Tab 2 (Intent): Enabled after intent extraction
- ✅ Tab 3 (Results): Enabled after product search
- ✅ Clicking "Add to Cart" adds product to shopping cart
- ✅ Modal closes after adding product

---

### Scenario 8: Admin Dashboard - Voice Ordering Stats

**Steps:**
1. Log in as admin
2. Navigate to: `/admin/voice-ordering` (or admin panel)
3. View "Overview" tab

**Expected Stats Display:**
- Total Transcriptions: 25
- Total Intent Extractions: 15
- Total Product Searches: 150
- Monthly API Cost: $42.50
- Average Confidence: 84%

**Test Case 8.1: Budget Alert**
- If monthly cost > $800, red alert banner appears
- Alert shows: "Monthly API spend ($850) is approaching budget limit of $1,000"

---

### Scenario 9: Admin Dashboard - Manage Cuisines

**Steps:**
1. Navigate to Admin Dashboard
2. Click "Cuisines" tab

**Test Case 9.1: View Existing Cuisines**
- ✅ All 5 seeded cuisines displayed
- ✅ Each shows: name, description, action buttons (Edit, Delete)

**Test Case 9.2: Add New Cuisine**
- Click "Add Cuisine" button
- Fill form: name="Mexican", description="Mexican cuisine"
- Click Save
- ✅ New cuisine appears in list
- ✅ Error if duplicate name

**Test Case 9.3: Edit Cuisine**
- Click Edit button on existing cuisine
- Change description
- Save
- ✅ Changes reflected immediately

**Test Case 9.4: Delete Cuisine**
- Click Delete button
- Confirm deletion
- ✅ Cuisine removed from list

---

### Scenario 10: Admin Dashboard - API Logs

**Steps:**
1. Navigate to Admin Dashboard
2. Click "Settings" tab (or logs view)

**Expected Log View:**
- Timestamp, User ID, Endpoint, Call Type, Response Time
- Filterable by: call type, user, date range
- Shows last 100 entries by default

---

### Scenario 11: Integration Test - End-to-End Flow

**Full User Journey:**

```
1. User clicks microphone button (Frontend)
   ↓
2. Browser requests microphone permission
   ↓
3. User says: "I want paneer butter masala with mild spice for lunch"
   ↓
4. Audio sent to POST /api/ai/transcribe (Backend)
   ↓
5. Deepgram transcribes (or mock returns text)
   ↓
6. Text sent to POST /api/ai/extract-intent (Backend)
   ↓
7. Claude extracts intent structure (or mock returns intent)
   ↓
8. Intent sent to POST /api/products/search-by-intent (Backend)
   ↓
9. Database queried: join products with cuisine/spice/dietary (Backend)
   ↓
10. Results returned to Frontend
    ↓
11. Results displayed in Voice Search Modal (Frontend)
    ↓
12. User clicks "Add to Cart" on Paneer Butter Masala
    ↓
13. Product added to shopping cart (Frontend State)
    ↓
14. User proceeds to checkout (Existing Flow)
    ↓
15. Order placed successfully
    ↓
16. All API calls logged in voice_api_calls table (Backend)
```

**Expected Success Criteria:**
- ✅ All 4 API calls complete within 5 seconds total
- ✅ No errors in browser console
- ✅ Database records updated (voice_api_calls)
- ✅ Product successfully added to cart
- ✅ Order placed normally through existing checkout

---

## Performance Benchmarks

| Metric | Target | Acceptable |
|--------|--------|-----------|
| Transcription API | <2 sec | <5 sec |
| Intent Extraction | <1 sec | <3 sec |
| Product Search | <500ms | <1000ms |
| End-to-End (E2E) | <5 sec | <10 sec |
| p95 Latency | <2 sec | <3 sec |
| Error Rate | <0.1% | <1% |

---

## Security Testing

### Test Case S1: Authentication Required
```bash
# Try accessing without auth token
curl -X POST http://localhost:5000/api/ai/transcribe

# Expected: 401 Unauthorized
```

### Test Case S2: Rate Limit Bypass Prevention
```bash
# Try to bypass rate limit by changing user ID in token
# Expected: Rate limit still enforced per actual user
```

### Test Case S3: SQL Injection
```bash
curl -X GET "http://localhost:5000/api/products/search-multilingual?q='; DROP TABLE products; --"

# Expected: Parameterized query prevents injection
```

---

## Load Testing

### Setup
```bash
# Install Apache Bench or use k6
npm install -g k6

# Or use Apache Bench
ab -n 1000 -c 10 http://localhost:5000/api/ai/extract-intent
```

### Load Test: 1000 concurrent requests
```bash
k6 run - <<EOF
import http from 'k6/http';
import { check } from 'k6';

export default function () {
  const response = http.post(
    'http://localhost:5000/api/ai/extract-intent',
    JSON.stringify({ text: 'paneer butter masala' }),
    {
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer YOUR_TOKEN',
      },
    }
  );

  check(response, {
    'status is 200': (r) => r.status === 200,
    'response time < 3sec': (r) => r.timings.duration < 3000,
  });
}

export const options = {
  stages: [
    { duration: '30s', target: 20 },
    { duration: '1m', target: 100 },
    { duration: '30s', target: 0 },
  ],
};
EOF
```

**Expected Results:**
- ✅ 99% of requests succeed
- ✅ P95 latency < 2 seconds
- ✅ No database connection pool exhaustion
- ✅ Rate limiting works under load

---

## Rollback Plan

If issues occur during testing:

```bash
# Rollback database migrations
npm run migrate:rollback

# Or manually drop tables
psql -U user -d rotihai -c "
  DROP TABLE IF EXISTS voice_api_calls CASCADE;
  DROP TABLE IF EXISTS product_ingredients CASCADE;
  DROP TABLE IF EXISTS product_spice_levels CASCADE;
  DROP TABLE IF EXISTS product_dietary_classifications CASCADE;
  DROP TABLE IF EXISTS product_cuisines CASCADE;
  DROP TABLE IF EXISTS preparation_methods CASCADE;
  DROP TABLE IF EXISTS meal_contexts CASCADE;
  DROP TABLE IF EXISTS flavor_profiles CASCADE;
  DROP TABLE IF EXISTS ingredients CASCADE;
  DROP TABLE IF EXISTS spice_levels CASCADE;
  DROP TABLE IF EXISTS dietary_classifications CASCADE;
  DROP TABLE IF EXISTS cuisines CASCADE;
"
```

---

## Checklist

### Database
- [ ] Migrations executed successfully
- [ ] Seed data populated (53 records)
- [ ] pg_trgm extension enabled
- [ ] All indexes created
- [ ] voice_api_calls table receiving logs

### Backend APIs
- [ ] POST /api/ai/transcribe returns 200
- [ ] POST /api/ai/extract-intent returns intent object
- [ ] POST /api/products/search-by-intent returns results
- [ ] GET /api/products/search-multilingual returns products
- [ ] Rate limiting enforced (100, 50, 500 per day)
- [ ] Error handling working (401, 400, 429, 500)
- [ ] API call logging active

### Frontend UI
- [ ] Voice button visible on home page
- [ ] Microphone permission request works
- [ ] Audio recording starts/stops
- [ ] Transcription displays correctly
- [ ] Voice Search Modal appears with 3 tabs
- [ ] Products list shows correctly
- [ ] "Add to Cart" button functional
- [ ] No console errors

### Admin Dashboard
- [ ] Stats display (transcriptions, intents, searches, cost)
- [ ] Budget alert appears when over threshold
- [ ] Cuisines list view functional
- [ ] Add/Edit/Delete cuisine operations work
- [ ] API logs view shows recent calls
- [ ] Backfill job can be triggered

### Performance
- [ ] Single API call < 2 seconds
- [ ] E2E flow < 5 seconds
- [ ] Load test handles 100 concurrent users
- [ ] No memory leaks

### Security
- [ ] Authentication required on all endpoints
- [ ] Rate limiting prevents abuse
- [ ] SQL injection prevented
- [ ] Sensitive data not logged

---

## Troubleshooting

### Microphone Permission Denied
**Problem:** Browser doesn't request microphone permission  
**Solution:** 
- Check browser settings allow microphone access
- Ensure app running over HTTPS (or localhost)
- Try a different browser

### API Timeout
**Problem:** `/api/ai/transcribe` or `/api/ai/extract-intent` times out  
**Solution:**
- Check network tab in browser DevTools
- Verify Deepgram/Anthropic credentials if using real API
- Check backend server logs for errors
- Verify database connection

### Rate Limit Not Working
**Problem:** Can make more than 100 transcription requests  
**Solution:**
- Check `voice_api_calls` table is being populated
- Verify `checkRateLimit` function is called before API execution
- Check timezone - limits are daily (24 hours from request)

### Products Not Showing in Results
**Problem:** Search returns empty products array  
**Solution:**
- Verify products exist in database: `SELECT COUNT(*) FROM products;`
- Check product availability: `SELECT * FROM products WHERE is_available = false;`
- Run query manually to debug join logic
- Seed additional test products if needed

---

## Sign-Off

**E2E Testing Status:** ✅ READY

**Tested By:** [Your Name]  
**Date:** [Date]  
**Result:** PASS / FAIL  
**Notes:** [Any issues or observations]

---

**End of E2E Test Guide**
