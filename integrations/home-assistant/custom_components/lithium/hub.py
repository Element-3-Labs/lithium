"""Follows one Lithium server: its open apps (pushed on the event WebSocket) and its speakers."""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Callable
from datetime import timedelta
from typing import Any

import aiohttp
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.event import async_track_time_interval

from .api import InvalidAuth, LithiumClient, LithiumError
from .const import SPEAKER_KINDS, SPEAKERS_EVERY

_LOGGER = logging.getLogger(__name__)

# Waits between reconnections, in seconds: longer after each failure, up to the last.
RETRY = (1, 2, 5, 10, 30, 60)


class LithiumHub:
    """The apps and speakers of one server, kept current, with listeners told of each change."""

    def __init__(self, hass: HomeAssistant, client: LithiumClient, key: str) -> None:
        self.hass = hass
        self.client = client
        # The server's key: songs are sent to apps as `s-<key>-<item id>`.
        self.key = key
        # Open apps by id: `device` and the app's last `report`.
        self.apps: dict[int, dict[str, Any]] = {}
        # DLNA TVs and speakers by receiver id.
        self.speakers: dict[int, dict[str, Any]] = {}
        self.connected = False
        self._listeners: list[Callable[[], None]] = []

    @callback
    def add_listener(self, listener: Callable[[], None]) -> Callable[[], None]:
        self._listeners.append(listener)
        return lambda: self._listeners.remove(listener)

    @callback
    def _changed(self) -> None:
        for listener in list(self._listeners):
            listener()

    def start(self, entry: ConfigEntry) -> None:
        """Follows the server until the entry unloads."""
        entry.async_create_background_task(
            self.hass, self._follow(entry), "lithium events"
        )
        entry.async_on_unload(
            async_track_time_interval(
                self.hass, self._refresh_speakers, timedelta(seconds=SPEAKERS_EVERY)
            )
        )

    async def _follow(self, entry: ConfigEntry) -> None:
        """The event connection, opened again whenever it drops, until the token stops working
        (then Home Assistant asks for a new one)."""
        failures = 0
        while True:
            try:
                async with self.client.events() as ws:
                    await self.refresh_apps()
                    await self._refresh_speakers()
                    self.connected = True
                    failures = 0
                    self._changed()
                    async for message in ws:
                        if message.type == aiohttp.WSMsgType.TEXT:
                            await self._event(message.data)
                        elif message.type in (
                            aiohttp.WSMsgType.CLOSED,
                            aiohttp.WSMsgType.ERROR,
                        ):
                            break
            except (InvalidAuth, aiohttp.WSServerHandshakeError) as err:
                if isinstance(err, InvalidAuth) or err.status == 401:
                    self._disconnected()
                    entry.async_start_reauth(self.hass)
                    return
                _LOGGER.debug("Lithium events: %s", err)
            except (aiohttp.ClientError, TimeoutError, LithiumError) as err:
                _LOGGER.debug("Lithium events: %s", err)
            self._disconnected()
            await asyncio.sleep(RETRY[min(failures, len(RETRY) - 1)])
            failures += 1

    @callback
    def _disconnected(self) -> None:
        if self.connected:
            self.connected = False
            self._changed()

    async def _event(self, text: str) -> None:
        try:
            event = json.loads(text)
        except ValueError:
            return
        if not isinstance(event, dict) or event.get("type") != "app.report":
            return
        data = event.get("data") or {}
        app_id, report = data.get("id"), data.get("report")
        if not isinstance(app_id, int):
            return
        if report is None:
            self.apps.pop(app_id, None)
        elif app_id in self.apps:
            self.apps[app_id]["report"] = report
        else:
            # A new app: the list says its device's name.
            await self.refresh_apps()
            return
        self._changed()

    async def refresh_apps(self) -> None:
        """Lists the person's open apps (a `full` token of an admin would list everyone's)."""
        apps = await self.client.apps()
        self.apps = {
            app["id"]: {"device": app["device"], "report": app.get("report")}
            for app in apps
            if app.get("mine")
        }
        self._changed()

    async def _refresh_speakers(self, _now: Any = None) -> None:
        try:
            receivers = await self.client.receivers()
        except LithiumError as err:
            _LOGGER.debug("Lithium speakers: %s", err)
            return
        self.speakers = {
            r["id"]: r for r in receivers if r.get("kind") in SPEAKER_KINDS
        }
        self._changed()

    def ref(self, item_id: int) -> str:
        """An item as apps take it in a `play` command."""
        return f"s-{self.key}-{item_id}"
