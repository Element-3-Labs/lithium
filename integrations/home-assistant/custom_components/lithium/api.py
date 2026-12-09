"""A small client of the Lithium REST API and its event WebSocket."""

from __future__ import annotations

from typing import Any

import aiohttp

from .const import API


class LithiumError(Exception):
    """The server refused a request, with its reason and HTTP status."""

    def __init__(self, message: str = "", status: int = 0) -> None:
        super().__init__(message)
        self.status = status


class CannotConnect(LithiumError):
    """No Lithium server answers at that address."""


class InvalidAuth(LithiumError):
    """The token is unknown, revoked or expired."""


class ReadOnly(LithiumError):
    """The token may only look (its scope is `read`)."""


class LithiumClient:
    """Calls one Lithium server with an API token."""

    def __init__(self, session: aiohttp.ClientSession, url: str, token: str) -> None:
        self.url = url.rstrip("/")
        self._session = session
        self._headers = {"Authorization": f"Bearer {token}"}

    async def _request(self, method: str, path: str, body: Any = None) -> Any:
        try:
            async with self._session.request(
                method,
                f"{self.url}{API}{path}",
                json=body,
                headers=self._headers,
                timeout=aiohttp.ClientTimeout(total=20),
            ) as response:
                if response.status == 401:
                    raise InvalidAuth
                if response.status >= 400:
                    raise LithiumError(await _reason(response), response.status)
                if response.status == 204:
                    return None
                return await response.json()
        except (aiohttp.ClientError, TimeoutError) as err:
            raise CannotConnect(str(err)) from err

    async def health(self) -> dict[str, Any]:
        """The server's name and key (`public_key`); needs no token."""
        try:
            async with self._session.get(
                f"{self.url}{API}/health", timeout=aiohttp.ClientTimeout(total=10)
            ) as response:
                body = await response.json(content_type=None)
        except (aiohttp.ClientError, TimeoutError, ValueError) as err:
            raise CannotConnect(str(err)) from err
        if not isinstance(body, dict) or not isinstance(body.get("public_key"), str):
            raise CannotConnect("not a Lithium server")
        return body

    async def check_token(self) -> None:
        """Raises unless the token may list and command apps (`control` or more).

        App 0 never exists: a token allowed to command gets 404, a `read` one 403, and nothing
        reaches any app.
        """
        await self.apps()
        try:
            await self.command(0, {"type": "player", "command": "pause"})
        except (InvalidAuth, CannotConnect):
            raise
        except LithiumError as err:
            if err.status == 403:
                raise ReadOnly from err
            if err.status != 404:
                raise

    async def apps(self) -> list[dict[str, Any]]:
        return await self._request("GET", "/apps")

    async def command(self, app_id: int, command: dict[str, Any]) -> dict[str, Any]:
        """Sends a command to an open app; the app's answer (`ok`, `message`, `report`)."""
        return await self._request("POST", f"/apps/{app_id}/command", command)

    async def receivers(self) -> list[dict[str, Any]]:
        return await self._request("GET", "/cast/receivers")

    async def cast_play(self, receiver: int, body: dict[str, Any]) -> None:
        await self._request("POST", f"/cast/{receiver}/play", body)

    async def cast_control(self, receiver: int, action: str, value: Any = None) -> None:
        body: dict[str, Any] = {"action": action}
        if value is not None:
            body["value"] = value
        await self._request("POST", f"/cast/{receiver}/control", body)

    async def libraries(self) -> list[dict[str, Any]]:
        return await self._request("GET", "/libraries")

    async def library_items(self, library: int) -> list[dict[str, Any]]:
        # shortcut: the first 500 titles of a library (the API's page size); paging would list more.
        page = await self._request("GET", f"/libraries/{library}/items?limit=500")
        return page["items"]

    async def item(self, item: int) -> dict[str, Any]:
        return await self._request("GET", f"/items/{item}")

    async def children(self, item: int) -> list[dict[str, Any]]:
        return await self._request("GET", f"/items/{item}/children")

    async def item_playable(self, item: int) -> list[dict[str, Any]]:
        return await self._request("GET", f"/items/{item}/playable")

    async def playlists(self) -> list[dict[str, Any]]:
        return await self._request("GET", "/playlists")

    async def playlist_playable(self, playlist: int) -> list[dict[str, Any]]:
        return await self._request("GET", f"/playlists/{playlist}/playable")

    async def image(self, path: str) -> tuple[bytes | None, str | None]:
        """An image the server serves (a cover), fetched with the token."""
        if not path.startswith(f"{API}/"):
            return None, None
        try:
            async with self._session.get(
                f"{self.url}{path}",
                headers=self._headers,
                timeout=aiohttp.ClientTimeout(total=20),
            ) as response:
                if response.status != 200:
                    return None, None
                return await response.read(), response.content_type
        except (aiohttp.ClientError, TimeoutError):
            return None, None

    def events(self) -> Any:
        """Opens the event WebSocket (an async context manager)."""
        return self._session.ws_connect(
            f"{self.url}{API}/events", headers=self._headers, heartbeat=30
        )


async def _reason(response: aiohttp.ClientResponse) -> str:
    """The server's problem detail, else the status."""
    try:
        body = await response.json(content_type=None)
        return str(body.get("detail") or body.get("title") or response.status)
    except (ValueError, AttributeError, aiohttp.ClientError):
        return f"HTTP {response.status}"
