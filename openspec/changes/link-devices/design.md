# Design

## Decisions

### 1. Offers in memory
Codes live in a process-wide map, with 10-minute validity and at most 200 waiting offers. A restart drops them, which is acceptable for a code typed within minutes. No table and no state field are needed.

### 2. The code is held by one of the giving device's servers
The receiving device often knows no server: Samsung/LG and browsers can't search the network. So the giving device shows the address of the server holding the code. The receiving device needs that server only to claim the bundle; it doesn't sign in there unless the bundle includes it. Browsers served by a server use that server; native apps can also pick a server found on the network (change `nearby-devices`).

### 3. One token per device per server
The giving device mints a fresh session on each server (`POST /me/devices`, named "Linked device"). It never copies its own token, so either device can be signed out alone. After claiming, the receiving device renames its sessions (`PATCH /me/device`) to its own name ("Samsung TV", "Living room TV").

### 4. Guessing
Wrong claims share one throttle bucket on the server, the same limits as passwords (10 per 15 minutes). That makes 1,000,000 codes impractical to try. The cost: a burst of wrong codes briefly blocks real claims too.
