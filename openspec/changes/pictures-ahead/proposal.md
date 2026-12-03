# Proposal

## Why

A picture's resized copies were made the first time someone asked for them, so the first visit to a library waited on resizing, and the owner's own artwork (next to the media, or embedded in tracks) was never prepared ahead.

## What Changes

- Once an item's artwork is known (found by a scan, embedded in its tracks, or stored from a provider), its usual sizes are made in the background: posters at 96, 160, 240, 320 and 480 px, backdrops at 1280 and 1920 px, as WebP (and the JPEG it's made from).
- Items wait with `images_pending`; library stats count them (`images_generating`), and `pictures.progress` events count down.
- The sidebar spinner and the library status show "Generating pictures" while a library has pictures waiting.
- Episodes are left out: their picture is a frame of the video, made when first shown.
