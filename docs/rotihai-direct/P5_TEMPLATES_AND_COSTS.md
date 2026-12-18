# P5 · Message inventory and cost review

All entries are **draft**, with no provider ID and no submission. These are fixed text proposals for an individual test order. Check Meta category, approved wording, locale and variables before use. No bulk sends. Retain the secure tracking link from checkout. The static template replaces the free-text update and contains no link. Only use these for a single unambiguous active order during the controlled pilot.

|Event key|English|Hindi|Hinglish|
|---|---|---|---|
|confirmation|Order received. Payment is pending.|ऑर्डर मिला। भुगतान बाकी है।|Order mila. Payment baaki hai.|
|pending|Payment is pending for your order.|आपके ऑर्डर का भुगतान बाकी है।|Aapke order ka payment baaki hai.|
|paid|Payment received for your order.|आपके ऑर्डर का भुगतान मिला।|Aapke order ka payment mil gaya.|
|accepted|The kitchen accepted your order.|किचन ने आपका ऑर्डर स्वीकार किया।|Kitchen ne order accept kiya.|
|preparing|The kitchen is preparing your food.|आपका खाना बन रहा है।|Khana ban raha hai.|
|assigned|A rider has been assigned.|राइडर तय हो गया है।|Rider assign hua.|
|transit|Your order is out for delivery.|आपका ऑर्डर डिलीवरी के लिए निकल गया है।|Order delivery ke liye nikal gaya.|
|delivered|Your order was delivered.|आपका ऑर्डर पहुँच गया।|Order deliver hua.|
|cancelled|Your order was cancelled.|आपका ऑर्डर रद्द हुआ।|Order cancel hua.|
|refund|Your refund has started.|आपका रिफ़ंड शुरू हुआ।|Refund shuru hua.|
|refunded|Refund recorded. Check your account.|रिफ़ंड दर्ज हुआ। अपना खाता जाँचें।|Refund record hua. Account check karein.|

Template mapping per route under templates, example only

~~~json
{"stage":"paid","locale":"en","language":"en","name":"rh_payment_received","status":"draft"}
~~~

Record the numeric Meta template id as a string after provider approval. Only status approved with id, correct language and exact configured name is eligible. Set paused immediately on revocation and reload. Approval is an operator-maintained record, not live synchronization. Use en, en_US or en_GB as approved for English, hi for Hindi. Enable Hinglish only with a provider-approved language and copy. Do not infer approval from a translation.

The existing projection observes committed outcomes and may combine milestones. A pending payment can use confirmation when pending has no approved mapping. A combined update selects its last milestone. Other events use normal service replies. Suppress all sends outside the active customer window in this pilot. No unattended outbound campaigns. The six-second per-pair throttle is a conservative single-worker QA rule. Rate rejections enter bounded backoff, ambiguous submissions require reconciliation. Use one worker for this test.

## India costs

[Meta pricing](https://business.whatsapp.com/products/platform-pricing) · [Pricing reference](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) · [API errors](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes)

Measure delivered messages by recipient market, category, tier and eligible service window. A customer message opens or refreshes a 24-hour service window. Standard service replies and eligible utility templates within that window have no Meta messaging charge under the published model. For 100 India test orders with only these eligible replies the modeled Meta messaging component is ₹0. This excludes hosting, taxes, gateway, network and any third-party provider charges. Do not assume all proposed templates will be categorized as utility. Before a paid pilot record the current INR rate card, effective date, category decision and volume tier. For 100 chargeable deliveries at R INR per delivery budget 100 × R plus applicable fees. No observed provider invoice or approved spend cap yet.
