# Proposal

## Why

A release Lithium had grabbed was never grabbed again, even after the owner removed its download by hand before it finished (to change the downloads folder, say). The title stayed wanted, but "Grab the best match" and the automatic searches skipped every release already tried, so nothing was found. The owner wants a title to be found again unless they said they no longer want it.

## What Changes

- A download removed by hand before it finished no longer blocks its release: the next search, automatic or "Grab the best match", may take it again.
- Still never grabbed again: a release replaced with **Find another release**, and a release whose download finished (a pack only partly imported would otherwise be downloaded over and over).
- Removing the title from Wanted stays the way to stop every search for it.
- `grab_history` gets a `rejected` flag (migration 0118); grabs made before it count as not rejected, so titles already stuck are found again.

## Non-goals

- Changing Replace, the releases list or manual grabs.
- Any UI change: the same buttons now find what they should.
