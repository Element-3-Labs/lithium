# Proposal

## Why

In the desktop app, skipping songs quickly with the media keys left old songs playing under the new one until they ended. Between two songs (one player gone, the next one loading), no media-key handler was set, so the system's web engine acted by itself on the last element it knew: a song just left, kept paused in memory for an instant Previous. That song then played with no player to stop it.

## What Changes

- Between two songs, the media keys stay with Lithium and do nothing until the next player takes them; they go back to the system once no player took over (10 s).
- Songs kept ready in memory (the next one, the one just left) never play unless their player starts them: anything else starting one pauses it at once.
- One thing plays at a time: whenever a song or a video starts, any other one pauses. The only overlap is a crossfade's, between the song fading out and the one taking over.
