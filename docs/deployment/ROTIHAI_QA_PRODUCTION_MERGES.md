# Production merge review

Read-only comparison of local `origin/main...HEAD` (no fetch). Combined diff shows paths changed relative to both parents. It does not detect a resolution that takes one parent's file verbatim, so "No combined-path delta" is not a claim of full behavioral equivalence.

| Merge | Second parent | Combined paths | Result |
|---|---|---|---|
| 95b063a | 1a315e4 | None | No combined-path delta |
| 7fadc78 | c773200 | None | No combined-path delta |
| 7ed0aee | c5af6c7 | None | No combined-path delta |
| b364d5f | f757b81 | None | No combined-path delta |
| 50a3471 | 4d42bc8 | None | No combined-path delta |
| 91a2f2e | 3be706c | None | No combined-path delta |
| d12a98c | 0c24246 | None | No combined-path delta |
| c335597 | aa835db | None | No combined-path delta |
| 8069469 | f1e5c6f | None | No combined-path delta |
| cad68ac | af69744 | None | No combined-path delta |
| 8054299 | 921140f | None | No combined-path delta |
| 6863545 | d139caf | None | No combined-path delta |
| b4d1807 | 8a82804 | None | No combined-path delta |
| 7846e0b | d80057b | None | No combined-path delta |
| 2ba7e01 | 30d0a81 | None | No combined-path delta |
| ec34df4 | 1e2113d | None | No combined-path delta |
| feef536 | eabdc44 | None | No combined-path delta |
| 378b77c | 1c2e727 | None | No combined-path delta |
| 3332c6e | 24eaa06 | None | No combined-path delta |
| 6d68878 | 50b7b2b | None | No combined-path delta |
| b5f3bef | 4f53e1d | None | No combined-path delta |
| 3244ca5 | 66f8703 | None | No combined-path delta |
| e596bd9 | 6df49a9 | None | No combined-path delta |
| 34e2c43 | 725405e | None | No combined-path delta |
| da9f9df | 8178689 | None | No combined-path delta |
| 4f08550 | 2b42ec6 | None | No combined-path delta |
| 286e5d1 | b368f8e | None | No combined-path delta |
| e848bbe | a794cdf | None | No combined-path delta |
| 46e64a8 | 3bc9ebf | None | No combined-path delta |
| 84c6175 | 81f4916 | None | No combined-path delta |
| d789b8b | 76e2ff5 | None | No combined-path delta |
| fc8e5e8 | 8bf7c86 | None | No combined-path delta |
| 9e1a73d | 34b9d7e | None | No combined-path delta |
| faad58c | ff3689e | None | No combined-path delta |

Standalone `c9b246d`: `client/src/components/CheckoutDialog.tsx`; equivalent at the capability level (QA uses its newer server checkout quote). No production commit was replayed.

The aggregate tree diff from local `origin/dev` to `95b063a` (the last of these merges) returned no paths. Thus the merge series adds no **net** source delta over the committed dev ancestor already used by QA. This is not a claim that every historical intermediate merge tree was identical.
