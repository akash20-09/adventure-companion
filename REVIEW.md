# RiverRush booking review

Reviewed application commit `b4659681ad3b1b37408c11b322bd2e20bf5a60a7`. Both findings below were reproduced by running the released booking engine. The existing suite passed 20 tests. These two sequences extend its coverage.

## A discount handoff leaves the previous booking confirmation active

Start a fresh guest conversation. Send “Book rafting tomorrow”, “5”, “11 AM” and “yes” to the age question. When the ₹4,000 quote appears, ask “Can I get a discount?” and then reply “yes” to the staff assignment message.

The final “yes” confirms the original full-price booking. A guest could reasonably be acknowledging the handoff. In `public/engine.mjs`, the exception branch of `answer` creates a staff task but retains the pending confirmation. Invalidate that confirmation on a pricing handoff and require a new offer before accepting a short affirmative. A regression test should assert zero bookings after this sequence.

## A guest can move a booking after its departure

Use a fixed clock at 08:00 IST on 5 December 2026. Book five guests for 11 AM the next day. Advance the clock to noon on 6 December, ask “move my booking to 2 PM” and confirm.

The engine moves the same reference to 2 PM and releases the five seats in the historical booking record. Guest cancellation already detects a departed booking. The change path in `answer` and final write in `confirmQuote` only validate the replacement departure. Check the original departure at quote and commit time so a change offered shortly before departure also expires correctly.

## Further review

Run `npm test` with Node.js 20 or later. Try nearby short replies, changes during an active quote, two guests claiming the last seats, and reopening after an operator update. Live Realtime audio and interruption behavior still need a credentialed walkthrough. All bookings are fictional.
