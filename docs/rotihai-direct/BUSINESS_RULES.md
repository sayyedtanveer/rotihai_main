# Business rules for approval

The BRD is proposed. Existing commercial rules remain authoritative until a reviewed version explicitly changes them. No marketplace enrollment, cross-hotel cart, marketing campaign, new gateway, native WhatsApp payment or autonomous refund.

## Conversation and recovery

NEW offers menu, repeat, tracking and help in a configured locale. MENU uses paginated current selections. CART permits quantity, notes, edit, removal and clear within catalog limits. ADDRESS requires structured address, area, pincode and applicable pin, confirmed by the customer. QUOTE_REVIEW shows items, discount, tax, packaging, delivery, total, currency and expiry. PAYMENT_SELECTION shows eligible options and requires an explicit final confirmation of the complete reviewed bill. A changed total or tender effect returns to review. COD links the order. Online goes through PAYMENT_PENDING to ORDER_LINKED on verified evidence. A pending order may already exist. Never imply kitchen acceptance from payment. CLOSED and EXPIRED require a fresh reviewed session. Persist revision, last activity and expiry.

|Condition|Required response|
|---|---|
|Closed, full or missing variant|Explain availability, offer eligible alternatives or later retry. No silent substitution.|
|Invalid location or uncovered area|Ask to correct details or contact support. Do not expose kitchen coordinates.|
|Back, edit, expired cart, price change or stale button|Invalidate affected quote, rebuild valid selections and explicitly review again.|
|Unknown input or language|Offer configured fallback, menu and human help.|
|Duplicate or network failure|Recover status by stable key before retry. Show processing while uncertain.|
|Failed, late or mismatched payment|Check provider evidence, quarantine discrepancies and show pending review. Offer a new attempt only after reconciling prior exposure.|
|Cancellation or paid rejection|Check ownership and canonical cancellation policy. Show requested versus final result and refund progress separately.|
|Help at any state|Enter HUMAN_HANDOFF and pause automated conversation sends. Serialize claim, staff replies and release. Explicit resume only until a timeout is approved. Re-read order state before continuing.|
|Disconnect|Reject new commitments, revoke provider access and route unresolved obligations through approved support and finance.|
|Repeat|Only own scoped history. Rebuild with current prices and availability. Require new confirmation.|

## Economics and data

Preserve integer paise and existing rounding. Independent customer charge, hotel payout and rider payout. Eligible restaurant self-delivery may receive agreed payout below the existing menu subtotal threshold, normally none at or above it. Home chefs cannot self-deliver. No invented threshold or free shipping. Direct fees require a separately approved version. Never silently inherit marketplace commission. No tax assumptions. Keep immutable quote and fiscal evidence. No live money before finance signs off.

Verified sender within one connection may see its linked channel orders only. Marketplace history, wallet and stored addresses require separate verified linking and permission. Never collect card details. Limit rider data to authorized assignment needs. Honor opt-out and purpose at send time. Marketing defaults off. Retention, deletion and export require approved policy. No AI authority over prices, orders, payment or refunds.

## P2 mock journey

Each active connection opts in separately. Existing kitchen hours and instant fulfillment govern availability. The menu is rebuilt on input. Only current stock can be selected. Quantity replaces a product and variant line. At most ten distinct lines, each with optional notes. Offers shown are indicative until shared billing applies quantity rules. Review requires a confirmed pin and structured address. Any changed or expired review requires another confirmation. Ready ends the preview. A claimed conversation pauses automation until explicit resume. Release keeps it paused.

## P3 test order rules

COD stays blocked by owner direction. A registered account alone does not authorize collection or kitchen release. A current authenticated account can claim a synthetic checkout via the expiring private capability. This does not link a WhatsApp number to account history. Require explicit bill, address and update consent. The server verifies cart, kitchen and variant again. Only an eligible online test method may create a pending order. A signed, matched success records payment through the standard ledger. Normal operational confirmation is still required before kitchen access. Cancellation, hybrid eligibility, payout and refunds stay with their existing authorities. No commercial or tax decision is implied.

## Closure clarifications

An inbound number and account determine the hotel. A/B selection is simulator-only. A gateway confirmation records paid funds. Confirm to Chef gates kitchen release. Unpaid, cancelled, foreign or refund-held rows may not enter the kitchen through manual status approval. Preserve order and payment as distinct statuses. P7 has no launch dependency.
