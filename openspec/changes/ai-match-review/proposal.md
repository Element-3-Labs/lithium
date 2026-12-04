# Proposal

## Why
AI matching finds titles the usual search misses, but nothing tells which matches came from a model or how sure it was, so they're checked blindly or not at all.

## What Changes
- **Each AI match is marked "AI matched"** with a confidence from 0 to 100: the model's own certainty about what the file is. The search's doubts (a close alternative) show next to it.
- **An "AI matches" server page** lists the AI matches not checked yet, most confident first, with the confidence, the file and the library.
- **"Validate all at or above X"** marks every AI match from that confidence up as right, in one go.
- **One by one:** each row offers "Looks right" (validate) and "Fix match" (the existing dialog, walking to the next).
- **Leaving the list:** a match fixed by hand stops being an AI match; a validated one stays marked but leaves the list.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `metadata`: AI matches carry a confidence and can be reviewed and validated.

## Non-goals
- Re-asking a model about an item already matched.
