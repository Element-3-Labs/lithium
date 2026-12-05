## Why
Some donors want to be thanked by name without showing how much they gave.

## What Changes
- The donate form gets "Keep my amount private", usable only with "Show me on the supporters board".
- The checkout stores the choice in the Stripe session's metadata (`hide_amount`).
- The board still ranks such donors by their total, but sends no amount for them and shows "Private". One private donation keeps that donor's whole total private.
- The privacy policy says so.

## Impact
- `apps/site`: donate page, `functions/lib/donation.ts`, `functions/lib/board.ts`, `functions/api/checkout.ts`, privacy policy, tests.
