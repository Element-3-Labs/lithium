"""Adds a Lithium server: its address and an API token made in Settings → Agents & API."""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.config_entries import ConfigFlow, ConfigFlowResult
from homeassistant.const import CONF_TOKEN, CONF_URL
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import CannotConnect, InvalidAuth, LithiumClient, LithiumError, ReadOnly
from .const import DOMAIN

SCHEMA = vol.Schema({vol.Required(CONF_URL): str, vol.Required(CONF_TOKEN): str})


def _address(text: str) -> str:
    """`192.168.1.10:8730` as `http://192.168.1.10:8730`, without a trailing slash."""
    text = text.strip().rstrip("/")
    return text if "://" in text else f"http://{text}"


class LithiumConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def _check(
        self, url: str, token: str
    ) -> tuple[dict[str, Any] | None, str | None]:
        """The server's health, or why the address or the token don't work."""
        client = LithiumClient(async_get_clientsession(self.hass), url, token.strip())
        try:
            health = await client.health()
            await client.check_token()
        except CannotConnect:
            return None, "cannot_connect"
        except InvalidAuth:
            return None, "invalid_auth"
        except ReadOnly:
            return None, "read_only"
        except LithiumError:
            return None, "unknown"
        return health, None

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            url = _address(user_input[CONF_URL])
            health, error = await self._check(url, user_input[CONF_TOKEN])
            if health:
                await self.async_set_unique_id(health["public_key"])
                self._abort_if_unique_id_configured(updates={CONF_URL: url})
                return self.async_create_entry(
                    title=health.get("server_name") or "Lithium",
                    data={CONF_URL: url, CONF_TOKEN: user_input[CONF_TOKEN].strip()},
                )
            errors["base"] = error or "unknown"
        return self.async_show_form(
            step_id="user",
            data_schema=self.add_suggested_values_to_schema(SCHEMA, user_input),
            errors=errors,
        )

    async def async_step_reauth(self, entry_data: dict[str, Any]) -> ConfigFlowResult:
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """A new token, when the old one was revoked or expired."""
        errors: dict[str, str] = {}
        entry = self._get_reauth_entry()
        if user_input is not None:
            health, error = await self._check(
                entry.data[CONF_URL], user_input[CONF_TOKEN]
            )
            if health:
                return self.async_update_reload_and_abort(
                    entry, data_updates={CONF_TOKEN: user_input[CONF_TOKEN].strip()}
                )
            errors["base"] = error or "unknown"
        return self.async_show_form(
            step_id="reauth_confirm",
            data_schema=vol.Schema({vol.Required(CONF_TOKEN): str}),
            errors=errors,
        )
