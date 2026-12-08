# O6 Admin operations

**Status: partially implemented.**

The Admin Operations dashboard counts actual Partner/Rider pending cases, compliance queue entries, currently missing evidence, approved cases awaiting activation, suspended records, invoice/GST/reconciliation exceptions, and open Partner/Rider statements. Missing schema can show unavailable instead of fabricated zeros. Approved awaiting activation is a case-state metric. Activation still rechecks all prerequisites. Open statement counters measure created statements and omit liabilities that have yet to enter the workflow.

The Finance workspace includes type-scoped invoice/notes, GST rule review, wallet-independent settlement records, exception lists and payment history drawn from real APIs. Finance mutations remain a controlled pilot. Common actions such as invoice issuance, GST approval, linked credit notes and payout-run creation use labelled inputs. Complex Finance preparations and statement decisions still require reviewed JSON payloads and separate named permissions. Exception reporting currently reflects workflow exceptions captured by these routes, not all historic GST or banking issues. The Payout Runs view shows immutable run membership and summarizes current statement decisions. Statutory filing reports and provider reconciliation remain open.
