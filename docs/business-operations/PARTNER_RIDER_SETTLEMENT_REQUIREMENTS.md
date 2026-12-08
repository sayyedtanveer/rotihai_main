# Partner and Rider settlement requirements

Project Partner food payable, hotel self-delivery earning, rider delivery earning and covered subscription drops from existing Phase 7/legacy sources. Use a stable source entry ID and bind it once to a settlement line. Disjoint source selection prevents managed orders from using legacy payout once managed accrual exists. Preserve refunds and reversals as immutable offsets, including recovery after payout.

Partner statement shows period, orders, customer food charges, tax components, contractual food payable, distinct delivery payable, commission and its tax if applicable, refunds, incentives, TDS/TCS, previous balance, holds, net, state and verified payment reference. Rider statement shows completed drops, regular/subscription earnings, incentives, adjustments, deductions, net, paid status and advice. Statements are settlement documents. Customer and platform commission tax invoices have separate issuance rules.

## Workflow

Draft → Calculated → Reconciled → Approved → Payment Pending → Paid. Holds and disputes freeze affected release. Failed attempts retain original reference and permit a separately authorized retry only after reconciliation. Keep immutable source links, calculation version, maker and approver IDs, proof digest, verified beneficiary version and payment references.

Assign separate permissions to beneficiary editing, verification, run approval, payment release and bank reconciliation. A pending beneficiary change invalidates release of an affected run until reverification. One payment reference maps to the approved payable amount and beneficiary. Capture mismatches, duplicate references, partial or unmatched bank entries, reversals and external status uncertainty. Reuse the legacy and managed reporting screens and do not derive revenue from wallet contributions or internal subsidies.
