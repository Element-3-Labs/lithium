"""Constants of the Lithium integration."""

DOMAIN = "lithium"
API = "/api/v1"
# Receivers the server drives itself: DLNA TVs and speakers (Sonos groups).
SPEAKER_KINDS = ("dlna", "speaker")
# How often speakers are listed again (they come and go on the network).
SPEAKERS_EVERY = 30
