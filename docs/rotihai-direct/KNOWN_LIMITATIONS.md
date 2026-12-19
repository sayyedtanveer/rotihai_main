# Direct limitations • P3

* Only paired synthetic senders have verified ownership. Disable real account and hosted use until sender proof, token rotation, retention and recovery are approved.
* A payment receipt reports confirmed to the customer while the stored payment remains paid pending kitchen release. General Admin status changes cannot replace release. Review the recorded unpaid status exception before sign-off.
* The local verification profile skips shared retention and lease cleanup. Do not infer cross-instance recovery or throughput from it.
* Admin order timestamps need reconciliation against the database time zone. Use order reference and amount to identify a test, never time alone.
* Mock delivery counters do not prove a device received an alert. Native screens, physical alarms, dispatch, fiscal and settlement acceptance remain open.
* See [deferred requirements](DEFERRED_REQUIREMENTS.md) and [regression boundaries](P3_VERIFICATION_REPORT.md).

## P4 open checks

The [P4 gate](P4_ACCEPTANCE_REPORT.md) supersedes P3 delivery status. Physical Partner source badge passed in a fixture. No claim of alarm playback, verified physical Rider delivery, customer UI acceptance or final financial release. Do not begin P5.

## P4 final local result · 18 December 2026

[Final acceptance report and evidence](P4_ACCEPTANCE_REPORT.md) supersedes prior linked-flow gaps. WA-09 and WA-11–15 passed the local checkout, payment retry, release, Rider, notice and tracking path. WA-20 reached mock paid reconciliation and invoice on the same order. Rejected, cancelled and missing-cost cases generated no hotel payout. Direct reporting now requires confirmed delivery and payment. Partner foreground resolution passed on one phone with an independent API session. Full three-app UI verification remains separate. WA-16 and WA-19 retain latest question and event metadata only. COD blocked. Owner acceptance pending. P5 NO-GO.

## P6

Use [current acceptance limits](P6_ACCEPTANCE_REPORT.md). In particular, the Customer App branch is based on published code and the installed device build has not been replaced. No live OTP, grant renewal or commercial posting is evidenced by an offline test.
