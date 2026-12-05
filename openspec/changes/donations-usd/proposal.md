## Why
The owner wants donations in one currency, USD.

## What Changes
- The donate form takes USD only (the currency choice goes); the checkout refuses any other currency.
- The supporters board shows totals in US dollars; earlier CHF or EUR donations still count, converted at fixed rates.
- The privacy policy says board totals are in US dollars.

## Impact
- `apps/site`: donate page, `functions/lib/donation.ts`, `functions/lib/board.ts`, privacy policy, tests. Stripe unchanged (Checkout shows the methods that support USD).
