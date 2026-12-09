"""Lithium: the apps open on a Lithium server, and its speakers, as media players."""

from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import CONF_TOKEN, CONF_URL, Platform
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed, ConfigEntryNotReady
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import CannotConnect, InvalidAuth, LithiumClient
from .hub import LithiumHub

PLATFORMS = [Platform.MEDIA_PLAYER]

type LithiumConfigEntry = ConfigEntry[LithiumHub]


async def async_setup_entry(hass: HomeAssistant, entry: LithiumConfigEntry) -> bool:
    client = LithiumClient(
        async_get_clientsession(hass), entry.data[CONF_URL], entry.data[CONF_TOKEN]
    )
    try:
        health = await client.health()
        await client.apps()
    except InvalidAuth as err:
        raise ConfigEntryAuthFailed("The Lithium token was revoked or expired") from err
    except CannotConnect as err:
        raise ConfigEntryNotReady(f"Lithium doesn't answer: {err}") from err
    hub = LithiumHub(hass, client, health["public_key"])
    entry.runtime_data = hub
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    hub.start(entry)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: LithiumConfigEntry) -> bool:
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
