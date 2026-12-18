# Direct limitations • P3

* Only paired synthetic senders have verified ownership. Disable real account and hosted use until sender proof, token rotation, retention and recovery are approved.
* A payment receipt reports confirmed to the customer while the stored payment remains paid pending kitchen release. General Admin status changes cannot replace release. Review the recorded unpaid status exception before sign-off.
* The local verification profile skips shared retention and lease cleanup. Do not infer cross-instance recovery or throughput from it.
* Admin order timestamps need reconciliation against the database time zone. Use order reference and amount to identify a test, never time alone.
* Mock delivery counters do not prove a device received an alert. Native screens, physical alarms, dispatch, fiscal and settlement acceptance remain open.
* See [deferred requirements](DEFERRED_REQUIREMENTS.md) and [regression boundaries](P3_VERIFICATION_REPORT.md).
