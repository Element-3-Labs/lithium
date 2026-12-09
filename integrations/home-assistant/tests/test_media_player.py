"""Open apps and speakers as media players: state from reports, commands, browsing and playing."""

from datetime import UTC, datetime

import pytest
from homeassistant.components.media_player import (
    ATTR_INPUT_SOURCE,
    ATTR_MEDIA_ALBUM_NAME,
    ATTR_MEDIA_ARTIST,
    ATTR_MEDIA_CONTENT_ID,
    ATTR_MEDIA_CONTENT_TYPE,
    ATTR_MEDIA_DURATION,
    ATTR_MEDIA_POSITION,
    ATTR_MEDIA_POSITION_UPDATED_AT,
    ATTR_MEDIA_SEEK_POSITION,
    ATTR_MEDIA_TITLE,
    ATTR_MEDIA_VOLUME_LEVEL,
    MediaPlayerEntityFeature,
)
from homeassistant.components.media_player import (
    DOMAIN as MP,
)
from homeassistant.components.media_player.browse_media import BrowseMedia
from homeassistant.const import (
    ATTR_ENTITY_ID,
    ATTR_SUPPORTED_FEATURES,
    STATE_IDLE,
    STATE_PAUSED,
    STATE_PLAYING,
    STATE_UNAVAILABLE,
)
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er

from .conftest import CONTROL, KEY, REPORT

TV = "media_player.living_room_tv"
SONOS = "media_player.kitchen_sonos"


async def _settle(hass: HomeAssistant, until) -> None:
    import asyncio

    for _ in range(100):
        await hass.async_block_till_done()
        if until():
            return
        await asyncio.sleep(0.02)
    raise AssertionError("never settled")


async def test_an_open_app_shows_what_it_plays(
    hass: HomeAssistant, entry, lithium
) -> None:
    state = hass.states.get(TV)
    assert state.state == STATE_PLAYING
    assert state.attributes[ATTR_MEDIA_TITLE] == "Out of It"
    assert state.attributes[ATTR_MEDIA_ARTIST] == "Brad Sucks"
    assert state.attributes[ATTR_MEDIA_ALBUM_NAME] == "Out of It"
    assert state.attributes[ATTR_MEDIA_DURATION] == 200.0
    assert state.attributes[ATTR_MEDIA_POSITION] == 72.0
    assert state.attributes[ATTR_MEDIA_POSITION_UPDATED_AT] == datetime.fromtimestamp(
        1_700_000_000, UTC
    )
    assert state.attributes[ATTR_MEDIA_VOLUME_LEVEL] == 0.5
    assert state.attributes["agents_allowed"] is True
    features = state.attributes[ATTR_SUPPORTED_FEATURES]
    assert features & MediaPlayerEntityFeature.NEXT_TRACK
    assert features & MediaPlayerEntityFeature.SEEK
    assert not features & MediaPlayerEntityFeature.PREVIOUS_TRACK
    # The cover goes through Home Assistant's proxy, which fetches it with the token.
    assert state.attributes["entity_picture"].startswith(
        f"/api/media_player_proxy/{TV}"
    )
    player = hass.data["entity_components"][MP].get_entity(TV)
    assert await player.async_get_media_image() == (b"jpeg", "image/jpeg")
    # Another person's app is no entity.
    assert hass.states.get("media_player.sam_s_laptop") is None
    assert ATTR_INPUT_SOURCE not in state.attributes


async def test_reports_update_it_live_and_closing_removes_it(
    hass: HomeAssistant, entry, lithium
) -> None:
    paused = {
        **REPORT,
        "playing": {**REPORT["playing"], "paused": True, "title": "Making Me Nervous"},
    }
    await lithium.push({"id": 7, "report": paused})
    await _settle(hass, lambda: hass.states.get(TV).state == STATE_PAUSED)
    assert hass.states.get(TV).attributes[ATTR_MEDIA_TITLE] == "Making Me Nervous"

    await lithium.push({"id": 7, "report": {**REPORT, "playing": None}})
    await _settle(hass, lambda: hass.states.get(TV).state == STATE_IDLE)

    # A new app appears with its device's name.
    lithium.apps.append(
        {
            "id": 8,
            "device": "Desk",
            "person": "Alex",
            "user_id": 1,
            "mine": True,
            "this_app": False,
            "report": REPORT,
        }
    )
    await lithium.push({"id": 8, "report": REPORT})
    await _settle(hass, lambda: hass.states.get("media_player.desk") is not None)

    # Closed: gone, from the registry too.
    lithium.apps.pop()
    await lithium.push({"id": 8, "report": None})
    await _settle(hass, lambda: hass.states.get("media_player.desk") is None)
    assert er.async_get(hass).async_get("media_player.desk") is None


async def test_a_dropped_connection_makes_apps_unavailable(
    hass: HomeAssistant, entry, lithium
) -> None:
    for ws in list(lithium.sockets):
        await ws.close()
    await _settle(hass, lambda: hass.states.get(TV).state == STATE_UNAVAILABLE)
    # It reconnects by itself.
    await _settle(hass, lambda: hass.states.get(TV).state == STATE_PLAYING)


async def test_a_revoked_token_asks_for_a_new_one(
    hass: HomeAssistant, entry, lithium
) -> None:
    lithium.revoked.add(CONTROL)
    for ws in list(lithium.sockets):
        await ws.close()
    await _settle(
        hass,
        lambda: any(
            f["context"]["source"] == "reauth"
            for f in hass.config_entries.flow.async_progress()
        ),
    )
    assert hass.states.get(TV).state == STATE_UNAVAILABLE


@pytest.mark.parametrize(
    ("service", "data", "sent"),
    [
        ("media_pause", {}, {"type": "player", "command": "pause"}),
        ("media_play", {}, {"type": "player", "command": "play"}),
        ("media_next_track", {}, {"type": "player", "command": "next"}),
        (
            "media_seek",
            {ATTR_MEDIA_SEEK_POSITION: 120},
            {"type": "player", "command": "seek", "position": 120},
        ),
        (
            "volume_set",
            {ATTR_MEDIA_VOLUME_LEVEL: 0.25},
            {"type": "player", "command": "volume", "level": 0.25},
        ),
    ],
)
async def test_controls_send_the_apps_commands(
    hass: HomeAssistant, entry, lithium, service, data, sent
) -> None:
    await hass.services.async_call(
        MP, service, {ATTR_ENTITY_ID: TV, **data}, blocking=True
    )
    assert lithium.commands == [(7, sent)]


async def test_an_app_that_refuses_says_why(
    hass: HomeAssistant, entry, lithium
) -> None:
    lithium.answer = {
        "ok": False,
        "message": "Agents can't control this app",
        "report": None,
    }
    with pytest.raises(HomeAssistantError, match="Agents can't control this app"):
        await hass.services.async_call(
            MP, "media_pause", {ATTR_ENTITY_ID: TV}, blocking=True
        )


async def _browse(
    hass: HomeAssistant, entity: str, content_id: str | None = None
) -> BrowseMedia:
    player = hass.data["entity_components"][MP].get_entity(entity)
    return await player.async_browse_media(None, content_id)


async def test_browsing_lists_music_radios_and_playlists(
    hass: HomeAssistant, entry, lithium
) -> None:
    root = await _browse(hass, TV)
    assert [c.title for c in root.children] == ["Music", "Radio", "Playlists"]

    music = await _browse(hass, TV, "lithium://library/1")
    assert [(c.title, c.media_content_id, c.can_expand) for c in music.children] == [
        ("Brad Sucks", "lithium://item/20", True)
    ]
    assert music.children[0].thumbnail.startswith(
        f"/api/media_player_proxy/{TV}/browse_media/"
    )
    album = (await _browse(hass, TV, "lithium://item/20")).children[0]
    assert album.title == "Out of It"
    songs = await _browse(hass, TV, album.media_content_id)
    assert [(c.title, c.can_expand, c.can_play) for c in songs.children] == [
        ("Making Me Nervous", False, True),
        ("Out of It", False, True),
    ]

    radio = await _browse(hass, TV, "lithium://library/2")
    assert [c.media_content_id for c in radio.children] == [
        "lithium://radio/40",
        "lithium://radio/41",
    ]
    playlists = await _browse(hass, TV, "lithium://playlists/0")
    assert [c.title for c in playlists.children] == ["Favorites"]
    assert [
        c.title for c in (await _browse(hass, TV, "lithium://playlist/4")).children
    ] == ["Out of It"]

    # Speakers play no radios.
    speaker_root = await _browse(hass, SONOS)
    assert [c.title for c in speaker_root.children] == ["Music", "Playlists"]


async def test_playing_on_an_app_sends_its_songs_or_the_station(
    hass: HomeAssistant, entry, lithium
) -> None:
    for content_id in ("lithium://item/30", "lithium://radio/40"):
        await hass.services.async_call(
            MP,
            "play_media",
            {
                ATTR_ENTITY_ID: TV,
                ATTR_MEDIA_CONTENT_TYPE: "music",
                ATTR_MEDIA_CONTENT_ID: content_id,
            },
            blocking=True,
        )
    assert lithium.commands == [
        (7, {"type": "play", "items": [f"s-{KEY}-31", f"s-{KEY}-32"], "index": 0}),
        (7, {"type": "play", "items": [f"s-{KEY}-40"], "index": 0}),
    ]


async def test_a_speaker_plays_a_queue_and_follows_controls(
    hass: HomeAssistant, entry, lithium
) -> None:
    # Only the server's own receivers (DLNA, speakers) are entities, not the apps' screens.
    assert hass.states.get("media_player.bedroom_tv") is None
    await _settle(
        hass,
        lambda: (
            hass.states.get(SONOS).attributes.get(ATTR_MEDIA_TITLE)
            == "Making Me Nervous"
        ),
    )
    assert hass.states.get(SONOS).state == STATE_PAUSED

    await hass.services.async_call(
        MP,
        "play_media",
        {
            ATTR_ENTITY_ID: SONOS,
            ATTR_MEDIA_CONTENT_TYPE: "music",
            ATTR_MEDIA_CONTENT_ID: "lithium://playlist/4",
        },
        blocking=True,
    )
    await hass.services.async_call(
        MP,
        "play_media",
        {
            ATTR_ENTITY_ID: SONOS,
            ATTR_MEDIA_CONTENT_TYPE: "music",
            ATTR_MEDIA_CONTENT_ID: "lithium://item/20",
        },
        blocking=True,
    )
    assert lithium.casts == [
        (-3, {"item_id": 32}),
        (-3, {"item_id": 31, "queue": {"items": [31, 32], "index": 0}}),
    ]
    with pytest.raises(HomeAssistantError):
        await hass.services.async_call(
            MP,
            "play_media",
            {
                ATTR_ENTITY_ID: SONOS,
                ATTR_MEDIA_CONTENT_TYPE: "music",
                ATTR_MEDIA_CONTENT_ID: "lithium://radio/40",
            },
            blocking=True,
        )

    await hass.services.async_call(
        MP, "media_play", {ATTR_ENTITY_ID: SONOS}, blocking=True
    )
    await hass.services.async_call(
        MP,
        "volume_set",
        {ATTR_ENTITY_ID: SONOS, ATTR_MEDIA_VOLUME_LEVEL: 0.3},
        blocking=True,
    )
    assert lithium.controls == [
        (-3, {"action": "play"}),
        (-3, {"action": "volume", "value": 0.3}),
    ]
