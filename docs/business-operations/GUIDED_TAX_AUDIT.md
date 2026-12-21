# Guided Partner GST review

Partner classification uses Home Chef and Restaurant / Hotel. A legal structure or business type alone does not establish GST treatment.

| Fields | Guided flow | Finance review |
| --- | --- | --- |
| Rule name, version, start, end | Unique new kitchen request, v1, today in India through parent expiry | Existing specialist amendments retain version and overlap controls |
| Template, supply, HSN/SAC | Approved food policy | Verify goods or service classification against the official source |
| Partner, business structure, registration class, state | Verified profile and revision only | Identity, GSTIN, FSSAI and address stay in protected onboarding |
| Menu, PINs, reporting category | Select matching items in bulk and confirm reviewed PINs and category | No per-product classification or reviewed delivery scope in shared policy |
| Supplier, issuer, liable party | Kitchen supplier, approved non-Partner issuer and liability | Partner-issued documents still require individual review |
| Place, components, treatment, rate, inclusion, discounts, ITC, IRN, 9(5) | Inherit reviewed terms | Existing calculation derives components |
| Reference, URL, effective date, justification | Inherit approved documentation | Verify source and evidence in specialist authoring |
| Approval | Separate requests using existing Finance preparation and independent approval | Check all products, PINs, delivery and platform charges before enabling checkout |

Existing finance.prepare covers authoring and application. Do not grant it to ordinary admins to obtain guided access. For managed Business Admins grant finance.view and finance.apply_policy only. This includes Finance read access. POST /tax-applications accepts coverage and pinned policy and profile versions only. It validates menu ownership, reconstructs the approved terms and submits for a separate reviewer. No automatic grants. The existing list returns 100 recent rules. Only active matching policies in that list are offered. No new schema or historical writes. No automatic withdrawal or replacement of approved open-ended rules.

QA acceptance requires verified RH140 profiles, a reviewed source and independent approval. Confirm checkout, invoice snapshots and settlement independently. Roll back UI by reverting this change through a reviewed QA PR. Retain all submitted records and audit history.
