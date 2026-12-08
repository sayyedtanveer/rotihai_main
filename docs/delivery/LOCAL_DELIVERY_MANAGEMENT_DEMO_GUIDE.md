# Local Delivery Management demo guide

Kiro Admin ran on localhost:5174 and the QA API on localhost:5002. The database was verified as loopback PostgreSQL on port 5432, database rotihai, schema public. Five drafts were saved through the Admin UI, reopened in Kiro and verified by read-only PostgreSQL after the API restarted. Each has a blank effective date.

## 1. Global Delivery Pricing

[Open pricing](http://localhost:5174/admin/delivery-settings?view=pricing) · [Saved draft](local-demo-screenshots/pricing-draft.png) · [Existing slabs](local-demo-screenshots/pricing-slabs.png)

**Demo draft v1** uses the global kilometre schedule and proposes removing ordinary subtotal waivers. Key **default**, policy ID **17b00e3f-adb8-4731-9dd5-311d1945464c**. **Current checkout** uses Delivery Fee V1 and PIN-code overrides first. The existing global slabs are:

| Distance label | Saved fee | Legacy free-delivery minimum | Slab ID |
|---|---:|---:|---|
| 0.00–0.50 km | ₹21 | ₹100 | 1d0a6581-2a5f-4c70-a892-7777f6c9c7d9 |
| 0.50–1.00 km | ₹28 | ₹120 | a413ff5f-1abf-48f5-b779-7a879f79a2c5 |
| 1.00–2.00 km | ₹31 | ₹100 | e01e676b-d468-4027-9f73-58dba0fb3673 |

**Range Name** pehchan ke liye. **Min/Max distance** chargeable distance ka band hai. **Delivery Fee** us band ka customer tariff hai. **Legacy minimum** V1 waiver rule ka input hai. Exact customer fee ke liye neeche real Coverage Preview dekhein. **Rate selection** se decide hota hai kaunsi schedule pehle dekhi jayegi. V2 waiver switch ordinary checkout par subtotal-based waiver remove karne ka proposal hai. Approval, effective time aur runtime setup alag hain. Existing bands share endpoints, so strict global rollout approval can require a separate review of the saved boundaries.

## 2. Hotel / Rider Payouts

[Open payouts](http://localhost:5174/admin/delivery-settings?view=payouts) · [Hotel payout fields](local-demo-screenshots/payout-hotel.png) · [Shortfall funding fields](local-demo-screenshots/payout-rider.png)

**Current saved Rider rates** for PIN 400070 are ₹10 for 0–1.30 km (ID **93307c69-df7f-4449-a152-11586311247d**) and ₹20 for 1.30–2.00 km (ID **eeb8eb18-8eba-4673-b1ad-ec4ac76480f5**). Both are active. **Saved Demo Drafts** (version 1, no effective date or approver):

| Policy | Saved settings | Policy ID |
|---|---|---|
| Hotel payout | Key **LOCAL_QA_HOTEL_PAYOUT_20261206**, reference **LOCAL-QA-HOTEL-AGREEMENT-20261206-001**, below-minimum **₹25**, maximum **₹30**, no slab override | **31c149ed-473a-43fb-ab87-7217cde53a4e** |
| Rider funding | Key **default**, reference **LOCAL-QA-RIDER-FUNDING-20261206-001**, sponsor **RotiHai**, shortfall limit **₹5** | **e25228a4-3847-44e5-a517-088a384f0682** |

| Field | Hinglish explanation |
|---|---|
| Hotel payout policy key | Chhota unique naam jisse Hotel policy correct compensation rules select karti hai. |
| Commercial agreement reference | Commercial document ko identify karta hai. Draft mein local QA label ya blank allowed hai. Approval ke liye authorized approver actual approved document verify karta hai. |
| Below-minimum compensation | Eligible self-delivery mein agreed food minimum se neeche Hotel ko milne wali amount. Saved demo value ₹25. |
| Maximum Hotel payout | Hotel compensation ki upper limit. Saved demo cap ₹30. |
| Slab override | Optional amount for one existing distance slab. |
| Rider slab | PIN, distance band, rate aur active status se Rider ki configured earning select hoti hai. ₹22 was requested as an example and is illustrative. |
| Shortfall sponsor | Approved funding arrangement mein gap kaun bear karega. |
| Maximum Rider shortfall | Funded gap ki upper limit. Example arithmetic only. ₹22 payout and ₹20 customer fee leave ₹2. |
| Funding agreement reference | Funding arrangement ko identify karta hai. Approval ke liye authorized approver actual approved document verify karta hai. |

These fields are free-text identifiers inside policy JSON. There is no agreement lookup or foreign key for either field. Drafts can have a blank reference. Approval requires a nonblank reference and explicit verification by the authorized approver. The API rejects LOCAL-QA references for approval, and live payout dependency selection requires an approved, effective revision. The ₹5 cap is funding headroom. Rider ki actual earning distance slab se aati hai; ₹22 remains illustrative.

## 3. Coverage Preview

[Open coverage preview](http://localhost:5174/admin/delivery-settings?view=coverage) · [₹150 backend result](local-demo-screenshots/coverage-150.png) · [₹250 inputs](local-demo-screenshots/coverage-250.png)

Use **Kurla West**, PIN **400070**, **Quick Meals Expert**, **Current checkout pricing**, and **Test straight-line distance 0.75 km**. The PIN and kitchen were existing records. The test distance is an input, so no customer coordinates are needed.

| Food subtotal | Backend result |
|---|---|
| ₹150 | **Serviceable**, **1.13 km chargeable**, matched **kurla west** slab (1.00–2.00 km), **₹31 customer fee**, **₹10 configured Rider rate**, Delivery Fee V1 and PIN-code overrides first. |
| ₹250 | Screenshot shows entered inputs only. Backend result was not captured before computer-use verification stopped. |

**Current checkout pricing** uses the active runtime settings. **Proposed global pricing** simulates the global schedule. **Pickup kitchen** supplies the pickup location and delivery limits. **Food subtotal** lets current pricing evaluate any applicable subtotal treatment. **Chargeable distance** is calculated by the backend from the submitted distance. **Serviceable** shows the coverage result. The configured Rider rate is a rate lookup and creates no assignment or payment.

## 4. Business Type Policies

[Home Chef](http://localhost:5174/admin/delivery-settings?view=business&type=home) · [Home Chef draft](local-demo-screenshots/business-home.png) · [Restaurant](http://localhost:5174/admin/delivery-settings?view=business&type=restaurant) · [Restaurant effective policy](local-demo-screenshots/business-restaurant.png)

- **Demo draft** Home Chef v1, key **home**, policy ID **e532e2e2-5a54-4c21-b26f-7bbb50adae05**. RotiHai Rider only is also the built-in rule.
- **Current effective** Restaurant v2, key **restaurant**, policy ID **fa584fc2-1d71-4adf-8206-e2f9da718e1b**, effective **5 Dec 2026, 12:06 am IST**. RotiHai Rider Only and Hybrid allowed. Hotel Only is unavailable under this version.
- **Allowed modes** category ki permission batate hain. Specific Hotel ko apna approved policy, agreement aur readiness chahiye. **Save draft for review** proposal record karta hai. **Effective date** approval ke lagu hone ka time hai. **Reason for change** mein business purpose likhein.

## 5. Hotel Delivery Policies

[Open QA Hearth Kitchen](http://localhost:5174/admin/delivery-settings?view=hotel&hotel=qa-cb-menu-v1-chef-home) · [Current approval and saved draft](local-demo-screenshots/hotel-draft.png) · [Saved fields](local-demo-screenshots/hotel-fields.png)

**Demo draft v1**, policy ID **ebaf6698-b710-4adc-a4cd-830a1a155098**, Hotel key **qa-cb-menu-v1-chef-home**. **Current effective delivery** observed in Kiro was Platform Only, with no effective Hotel approval.

| Field | Saved value and effect |
|---|---|
| Delivery method | **Hybrid** proposal. Hotel self-delivery fields become available. |
| Agreed food subtotal minimum | **₹200**. Hotel contract calculation ki food value threshold. |
| Self-delivery radius | **5 km**. Kitchen ke saved maximum ke within Hotel delivery boundary. |
| Rider confirmation timeout | **5 minutes**. Confirmation window used by the configured delivery policy. |
| Paid below minimum | **Off**. On karne ke liye eligible Hotel payout policy reference chahiye. |
| Rider fallback | **Off**. On karne ke liye eligible Rider funding policy aur positive payout ceiling chahiye. |
| Action, date, reason | **Draft**, no effective date, reason **LOCAL QA DEMO ONLY - Hearth Kitchen Hybrid example**. |
| Agreement / acceptance / readiness | Agreement awaiting publication, readiness awaiting review. Hotel self-delivery requires the effective agreement, Partner acceptance and operational approval. |

₹150 and ₹250 illustrate opposite sides of the proposed ₹200 threshold. No effective Hotel compensation outcome was verified for either amount.

## 6. Delivery Operations

[Open operations](http://localhost:5174/admin/delivery-settings?view=operations) · [Operations screen](local-demo-screenshots/operations.png)

Existing records showed **1 Available** Rider and **2 Offline**. The hybrid execution table had **0 records**. Available aur Offline rider availability batate hain. Assignment is a specific order allocation, claim is a Rider accepting an eligible offer, and delivery state describes order progress. No existing Hybrid assignment or claim was available to demonstrate. No dispatch, payment or payout was created.

## Verification

The local API returned healthy with a connected database after restart. The read-only PostgreSQL audit found all five policy IDs in draft state and the original Restaurant approvals and customer rate rows remained present. Kiro showed saved draft values after revisiting the relevant screens before restart. Computer Use then stopped because it could not verify the Windows browser URL, so the post-restart browser recheck and ₹250 result are incomplete.


### Follow-up verification

| Check | Result |
|---|---|
| Hotel and Rider funding drafts reopened after page reload | PASS in Kiro. The screenshots show saved values and v1 draft status. |
| Local API restart and persistence | PASS. Port 5002 returned HTTP 200, local QA acceptance, database connected. Read-only PostgreSQL confirmed both payout IDs and references, both draft with no approver or effective date. All three prior drafts retained their original IDs and v1. |
| Effective settlement gates and unchanged Rider rates | PASS. 52 automated delivery and settlement tests passed, including rejection of blank and LOCAL-QA references at approval. PostgreSQL confirmed the existing ₹10 and ₹20 slabs were still active. |
| ₹250 completed backend result and post-restart browser recheck | INCOMPLETE. Computer Use stopped when it could no longer verify the Windows browser URL. The ₹250 screenshot still records inputs only. |
