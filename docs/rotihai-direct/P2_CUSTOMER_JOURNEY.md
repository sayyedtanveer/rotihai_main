# Offline walkthrough

The encrypted round-trip test in tests/direct-journey.test.ts reconstructs the state after every input. It uses a controlled catalog and quote.

1. Send Hi to Test, select English, then Browse menu → Meals → Thali → Full.
2. Enter 2. Review the cart. Separate tests cover quantity changes, notes and removal.
3. Choose address, add new and send `10|Demo|Road|Area|Mumbai|400070|Park`. Share synthetic coordinates 19, 72. Review and confirm.
4. The fixture shows ₹240 original, ₹10 savings, ₹230 food, ₹30 delivery, ₹5 platform and ₹1 additional GST. Payable is ₹266. These values only exercise rendering.
5. Accept the unchanged review to reach READY_FOR_CHECKOUT. No payment or order follows.

For a changed quote inspect the new bill and accept again. For help select Talk to hotel. An assigned hotel partner can reply and then resume automation. Real catalog and two-hotel parity are pending.
