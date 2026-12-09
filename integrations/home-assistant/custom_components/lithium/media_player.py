"""Lithium's open apps and speakers as media players.

shortcut: an app's entity exists only while that app is open (a desktop app, a browser tab, a
TV), because Lithium has no headless player of its own to keep playing; a server-side player
would give a lasting entity.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from homeassistant.components.media_player import (
    BrowseMedia,
    MediaPlayerEntity,
    MediaPlayerEntityFeature,
    MediaPlayerState,
    MediaType,
)
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from . import LithiumConfigEntry
from .api import LithiumError
from .browse import ROOT, browse, parse, tracks_of
from .hub import LithiumHub

# An app plays a queue of at most 500 songs (the server's limit).
QUEUE_MAX = 500
BASE = (
    MediaPlayerEntityFeature.PLAY_MEDIA
    | MediaPlayerEntityFeature.BROWSE_MEDIA
    | MediaPlayerEntityFeature.PLAY
    | MediaPlayerEntityFeature.PAUSE
    | MediaPlayerEntityFeature.STOP
    | MediaPlayerEntityFeature.VOLUME_SET
)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: LithiumConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    hub = entry.runtime_data
    entities: dict[str, LithiumPlayer] = {}

    @callback
    def sync() -> None:
        """Adds an entity per new app or speaker, removes the gone ones, updates the others."""
        wanted = {f"app-{i}" for i in hub.apps} | {f"speaker-{i}" for i in hub.speakers}
        added: list[LithiumPlayer] = []
        for key in sorted(wanted - entities.keys()):
            kind, _, ident = key.partition("-")
            entity = (LithiumApp if kind == "app" else LithiumSpeaker)(hub, int(ident))
            entities[key] = entity
            added.append(entity)
        # While the connection is down, apps stay (unavailable) until it's back.
        for key in [k for k in entities if k not in wanted]:
            if key.startswith("app-") and not hub.connected:
                continue
            gone = entities.pop(key)
            registry = er.async_get(hass)
            if gone.entity_id and registry.async_get(gone.entity_id):
                registry.async_remove(gone.entity_id)
            elif gone.hass is not None:
                hass.async_create_task(gone.async_remove(force_remove=True))
        if added:
            async_add_entities(added)
        for key, entity in entities.items():
            if entity.hass is not None and entity not in added:
                entity.async_write_ha_state()

    entry.async_on_unload(hub.add_listener(sync))
    sync()


class LithiumPlayer(MediaPlayerEntity):
    """What apps and speakers share: browsing, playing what was browsed, covers."""

    _attr_should_poll = False
    _attr_media_content_type = MediaType.MUSIC
    # Stations and radios play on apps only.
    radios = False

    def __init__(self, hub: LithiumHub, ident: int) -> None:
        self.hub = hub
        self.ident = ident

    async def async_browse_media(
        self, media_content_type: str | None = None, media_content_id: str | None = None
    ) -> BrowseMedia:
        try:
            return await browse(
                self.hub.client,
                media_content_id,
                self.get_browse_image_url,
                radios=self.radios,
            )
        except LithiumError as err:
            raise HomeAssistantError(str(err)) from err

    async def async_get_browse_image(
        self,
        media_content_type: str,
        media_content_id: str,
        media_image_id: str | None = None,
    ) -> tuple[bytes | None, str | None]:
        return await self.hub.client.image(media_image_id or "")

    async def async_get_media_image(self) -> tuple[bytes | None, str | None]:
        return await self.hub.client.image(self._poster or "")

    @property
    def _poster(self) -> str | None:
        return None

    @property
    def media_image_url(self) -> str | None:
        # The image itself comes through `async_get_media_image`; the URL names it for the cache.
        return f"{self.hub.client.url}{self._poster}" if self._poster else None

    async def _call(self, action) -> Any:
        try:
            return await action
        except LithiumError as err:
            raise HomeAssistantError(str(err) or "Lithium refused") from err


class LithiumApp(LithiumPlayer):
    """An open Lithium app: it plays what it's sent and reports what plays."""

    radios = True

    def __init__(self, hub: LithiumHub, ident: int) -> None:
        super().__init__(hub, ident)
        self._attr_unique_id = f"{hub.key}-app-{ident}"
        self._attr_name = hub.apps[ident]["device"]

    @property
    def _report(self) -> dict[str, Any]:
        return (self.hub.apps.get(self.ident) or {}).get("report") or {}

    @property
    def _playing(self) -> dict[str, Any]:
        return self._report.get("playing") or {}

    @property
    def available(self) -> bool:
        return self.hub.connected and self.ident in self.hub.apps

    @property
    def state(self) -> MediaPlayerState:
        if not self._playing:
            return MediaPlayerState.IDLE
        return (
            MediaPlayerState.PAUSED
            if self._playing.get("paused")
            else MediaPlayerState.PLAYING
        )

    @property
    def supported_features(self) -> MediaPlayerEntityFeature:
        features = BASE
        can = self._playing.get("can") or {}
        if can.get("next"):
            features |= MediaPlayerEntityFeature.NEXT_TRACK
        if can.get("previous"):
            features |= MediaPlayerEntityFeature.PREVIOUS_TRACK
        if can.get("seek"):
            features |= MediaPlayerEntityFeature.SEEK
        return features

    @property
    def _music(self) -> bool:
        return self._playing.get("kind") == "music"

    @property
    def media_content_type(self) -> str:
        return MediaType.MUSIC if self._music else MediaType.VIDEO

    @property
    def media_content_id(self) -> str | None:
        return self._playing.get("ref")

    @property
    def media_title(self) -> str | None:
        return self._playing.get("title")

    def _subtitle(self, part: int) -> str | None:
        """The artist or the album of music's "Artist · Album"."""
        parts = (self._playing.get("subtitle") or "").split(" · ")
        return (
            parts[part] if self._music and len(parts) > part and parts[part] else None
        )

    @property
    def media_artist(self) -> str | None:
        return self._subtitle(0)

    @property
    def media_album_name(self) -> str | None:
        return self._subtitle(1)

    @property
    def media_series_title(self) -> str | None:
        return None if self._music else self._playing.get("subtitle")

    @property
    def _poster(self) -> str | None:
        return self._playing.get("poster")

    @property
    def media_duration(self) -> float | None:
        return self._playing.get("duration") or None

    @property
    def media_position(self) -> float | None:
        return self._playing.get("position")

    @property
    def media_position_updated_at(self) -> datetime | None:
        at = self._playing.get("at")
        return datetime.fromtimestamp(at / 1000, UTC) if at else None

    @property
    def volume_level(self) -> float | None:
        return self._playing.get("volume")

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        # Apps refuse agents (this integration among them) while "Let agents control" is off.
        return {
            "agents_allowed": self._report.get("agents") is not False,
            "page": self._report.get("page"),
        }

    async def _command(self, command: dict[str, Any]) -> None:
        result = await self._call(self.hub.client.command(self.ident, command))
        if not result.get("ok"):
            raise HomeAssistantError(result.get("message") or "The app refused")

    async def _player(self, command: str, **values: Any) -> None:
        await self._command({"type": "player", "command": command, **values})

    async def async_media_play(self) -> None:
        await self._player("play")

    async def async_media_pause(self) -> None:
        await self._player("pause")

    async def async_media_stop(self) -> None:
        await self._player("stop")

    async def async_media_next_track(self) -> None:
        await self._player("next")

    async def async_media_previous_track(self) -> None:
        await self._player("previous")

    async def async_media_seek(self, position: float) -> None:
        await self._player("seek", position=max(0.0, position))

    async def async_set_volume_level(self, volume: float) -> None:
        await self._player("volume", level=min(1.0, max(0.0, volume)))

    async def async_play_media(
        self, media_type: str, media_id: str, **kwargs: Any
    ) -> None:
        if not media_id.startswith(ROOT):
            raise HomeAssistantError(f"Lithium plays its own titles, not {media_id}")
        kind, ident = parse(media_id)
        if kind == "radio":
            refs = [self.hub.ref(ident)]
        else:
            tracks = await self._call(tracks_of(self.hub.client, media_id))
            refs = [self.hub.ref(t["id"]) for t in tracks[:QUEUE_MAX]]
        if not refs:
            raise HomeAssistantError("Nothing to play there")
        await self._command({"type": "play", "items": refs, "index": 0})


class LithiumSpeaker(LithiumPlayer):
    """A DLNA TV or speaker (a Sonos group) the server drives: it plays songs it's sent.

    Its controls act on what this token's person sent it; someone else's music is theirs.
    """

    def __init__(self, hub: LithiumHub, ident: int) -> None:
        super().__init__(hub, ident)
        self._attr_unique_id = f"{hub.key}-speaker-{ident}"
        self._attr_name = hub.speakers[ident]["name"]
        # The item playing, looked up once: its id, title and cover.
        self._item: dict[str, Any] = {}

    @property
    def _playing(self) -> dict[str, Any]:
        return (self.hub.speakers.get(self.ident) or {}).get("playing") or {}

    @property
    def available(self) -> bool:
        return self.ident in self.hub.speakers

    @property
    def state(self) -> MediaPlayerState:
        if not self._playing:
            return MediaPlayerState.IDLE
        return (
            MediaPlayerState.PAUSED
            if self._playing.get("paused")
            else MediaPlayerState.PLAYING
        )

    @property
    def supported_features(self) -> MediaPlayerEntityFeature:
        return (
            BASE
            | MediaPlayerEntityFeature.NEXT_TRACK
            | MediaPlayerEntityFeature.PREVIOUS_TRACK
            | MediaPlayerEntityFeature.SEEK
        )

    @property
    def media_title(self) -> str | None:
        return (
            self._item.get("title")
            if self._item.get("id") == self._playing.get("item_id")
            else None
        )

    @property
    def _poster(self) -> str | None:
        return self._item.get("poster_url") if self.media_title else None

    @property
    def media_duration(self) -> float | None:
        return self._playing.get("duration") or None

    @property
    def media_position(self) -> float | None:
        return self._playing.get("position")

    async def async_update_item(self) -> None:
        """Looks up the title playing when it changed."""
        item_id = self._playing.get("item_id")
        if item_id and item_id != self._item.get("id"):
            try:
                self._item = await self.hub.client.item(item_id)
            except LithiumError:
                self._item = {"id": item_id}
            self.async_write_ha_state()

    @callback
    def async_write_ha_state(self) -> None:
        super().async_write_ha_state()
        if self._playing.get("item_id") not in (None, self._item.get("id")):
            self.hass.async_create_task(self.async_update_item())

    async def _control(self, action: str, value: Any = None) -> None:
        await self._call(self.hub.client.cast_control(self.ident, action, value))

    async def async_media_play(self) -> None:
        await self._control("play")

    async def async_media_pause(self) -> None:
        await self._control("pause")

    async def async_media_stop(self) -> None:
        await self._control("stop")

    async def async_media_next_track(self) -> None:
        await self._control("next")

    async def async_media_previous_track(self) -> None:
        await self._control("previous")

    async def async_media_seek(self, position: float) -> None:
        await self._control("seek", max(0.0, position))

    async def async_set_volume_level(self, volume: float) -> None:
        await self._control("volume", min(1.0, max(0.0, volume)))

    async def async_play_media(
        self, media_type: str, media_id: str, **kwargs: Any
    ) -> None:
        if not media_id.startswith(ROOT):
            raise HomeAssistantError(f"Lithium plays its own titles, not {media_id}")
        if parse(media_id)[0] == "radio":
            raise HomeAssistantError(
                "Stations and radios play in Lithium's apps, not on speakers"
            )
        tracks = await self._call(tracks_of(self.hub.client, media_id))
        ids = [t["id"] for t in tracks[:QUEUE_MAX]]
        if not ids:
            raise HomeAssistantError("Nothing to play there")
        body: dict[str, Any] = {"item_id": ids[0]}
        # A queue is for songs; a video plays alone.
        if tracks[0].get("kind") == "track" and len(ids) > 1:
            body["queue"] = {
                "items": [i for i, t in zip(ids, tracks) if t.get("kind") == "track"],
                "index": 0,
            }
        await self._call(self.hub.client.cast_play(self.ident, body))
