# Deterministic mock journey

|State|Input and outcome|
|---|---|
|LANGUAGE_SELECTION|Welcome and enabled locales. Selection persists and opens MAIN_MENU.|
|MAIN_MENU|Browse while open, view cart, help or request support.|
|CATEGORY_SELECTION → PRODUCT_SELECTION|Page through current hotel choices. A variant product opens VARIANT_SELECTION. Otherwise request quantity.|
|VARIANT_SELECTION → QUANTITY_SELECTION|Resolve the active variant. Positive whole quantity within stock and limits updates the cart.|
|CART_REVIEW → LINE|Edit quantity, remove, or enter ITEM_INSTRUCTIONS. CART_NOTE applies to the basket. Clear resets address and notes.|
|ADDRESS_SELECTION|Reuse this session's pin for review or enter ADDRESS_CAPTURE then LOCATION.|
|DELIVERY_VALIDATION|Show the structured address and coordinates. Confirmation requests shared pricing and serviceability. Coverage failure returns to address selection.|
|CHECKOUT_QUOTE|Show item totals, savings, charges, additional GST, payable and expiry. Accept requests another quote. Changed or expired review requires reconfirmation.|
|READY_FOR_CHECKOUT|End of preview. No business side effects beyond quote and channel records.|
|HUMAN_HANDOVER|Pause bot. Save latest inbound text encrypted. Assigned partner can reply, release or resume to MAIN_MENU.|
|CANCELLED|Clear state. Next inbound starts fresh.|

Back moves to the prior page or parent. Menu and cart exit review. Restart resets the session. Idle expiry resets on the next automated turn. The P1 transport window expires independently after 24 hours. Handover stays paused until resume or transport expiry. Action keys depend on connection, session and version. An older event is ignored. A stale action cannot edit the cart. Configuration revision changes invalidate old choices and reviews.
