# Test as Customer • P3 local verification

Use the isolated P3 worktree with the local client built in dist/public. The local Direct worker, reviewed schema, active synthetic hotels A and B, partner fixtures, configured menus and an existing Super Admin are required. This never configures Meta. No QA or production use.

## Start a new local run only when the previous one has stopped

From the worktree root in PowerShell, supply the path to the approved local environment file. The launcher reads local PostgreSQL connection information and pins the target to 127.0.0.1:5432/rotihai. The profile requires the local Windows PostgreSQL 17 cluster.

```powershell
node scripts/direct-simulator.cjs --check C:/Users/sayye/source/repos/Replitrotihai/.env
node scripts/direct-simulator.cjs --create-test-pair C:/Users/sayye/source/repos/Replitrotihai/.env
```

The first command performs read-only preflight. The second creates two synthetic customer records, uses new temporary secrets and runs port 5002 for up to 56 minutes. Each run consumes two unused synthetic phones. Orders and users persist locally. Do not repeatedly launch or reuse previous tokens. Stop with Ctrl+C. Sign in again after a restart.

## Manual regression

1. Open http://127.0.0.1:5002/admin/direct as Super Admin. Enable test mode if off. Wait for worker online.
2. Test as Customer → choose Hotel A or B → Start chat. Each hotel has one synthetic identity. Use one tester per hotel. The server verifies the customer via mock OTP. No phone, OTP, signing key or customer bearer is sent to the admin browser.
3. Send Hi. In an existing conversation send restart for fresh language selection. Choose English → Browse menu → category → product → Full → 2.
4. Delivery address → New address → Use sample Mumbai address → Share test location → Confirm address → Confirm total.
5. Review address & bill. Verify totals and consent before Place test order. Open mock payment → Simulate failure → Retry mock payment → Simulate success → Refresh status. Confirm payment separately from hotel acceptance. COD is unavailable.
6. Check the Direct Orders tab. Closing the simulator discards the chat display and payment controls. Finish the payment before closing. A new start replaces that hotel's simulator session.
7. When done, restore the previous test mode setting.

## Verification evidence

The local simulator API ran through signed chat, review, order placement, failed payment, retry and confirmed payment for A. The order remained pending. The in-app browser verified B from Hi through category, variant, two units, delivery pin, ₹270 bill, consent, placement, mock success and status refresh. Payment remained confirmed and order pending. The launcher passed read-only preflight. The separate write-mode launcher has not been executed. This does not attest native app, live messaging, real payment, partner fulfillment or P3 acceptance.


## Verification profile update

The local pair can coexist with other local mock connections. Only A/B test identities are processed. Use [Direct Orders](http://127.0.0.1:5002/admin/direct#orders) rather than the general status menu. The current-run list shows separate payment and order states plus Super Admin mock refund. A provider callback must finalize the refund. See [Admin guide](ADMIN_USER_GUIDE.md).
