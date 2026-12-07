## Why
On first launch, the servers and apps found on the network only show after choosing "Connect to my home server". The fastest way in is hidden one step down, and the welcome screen looks plain: three grey blocks of text.

## What Changes
- The welcome screen lists what was found on the network (servers to add, apps to get servers from) above the three choices, under "Found on this network". Nothing shows when nothing is found.
- Choosing a found server there works like choosing it under "Connect to my home server": a home server opens its owner sign-in.
- Each choice gets an icon and an arrow, and the heading is centred under the logo.

## Capabilities
### Modified Capabilities
- `nearby-devices`: servers and apps found on the network are listed on the first screen too.

## Impact
- `apps/web/src/pages/connect.tsx` (Welcome), `apps/web/src/components/NearbyList.tsx` (its heading and spacing set by the page).
- No server change.
