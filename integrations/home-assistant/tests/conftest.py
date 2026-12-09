"""A stub Lithium server on a local port (sockets to 127.0.0.1 only): the routes the integration calls, with their real shapes,
and the event WebSocket the tests push `app.report`s through."""

from __future__ import annotations

import asyncio
import json
from typing import Any

import pytest
from aiohttp import WSMsgType, web
from aiohttp.test_utils import TestServer
from homeassistant.const import CONF_TOKEN, CONF_URL
from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.lithium.const import DOMAIN

KEY = "z6key"
# Tokens: an Everyday use (`control`) one and a Look only (`read`) one.
CONTROL = "lit_control"
READ = "lit_read"

REPORT = {
    "page": "/",
    "actions": [],
    "agents": True,
    "playing": {
        "ref": f"s-{KEY}-31",
        "title": "Out of It",
        "subtitle": "Brad Sucks · Out of It",
        "poster": "/api/v1/items/30/images/poster?v=1",
        "kind": "music",
        "position": 72.0,
        "at": 1_700_000_000_000,
        "duration": 200.0,
        "paused": False,
        "volume": 0.5,
        "can": {"next": True, "previous": False, "seek": True},
        "queue": [],
        "index": None,
    },
}


def _item(
    ident: int, kind: str, title: str, parent: int | None = None
) -> dict[str, Any]:
    return {
        "id": ident,
        "library_id": 1 if kind in ("artist", "album", "track") else 2,
        "parent_id": parent,
        "kind": kind,
        "title": title,
        "poster_url": f"/api/v1/items/{ident}/images/poster?v=1",
    }


ITEMS = {
    20: _item(20, "artist", "Brad Sucks"),
    30: _item(30, "album", "Out of It", 20),
    31: _item(31, "track", "Making Me Nervous", 30),
    32: _item(32, "track", "Out of It", 30),
    40: _item(40, "station", "FIP"),
    41: _item(41, "mix", "Jazz radio"),
}


class Lithium:
    """The stub's state: what it was sent, and the open event connections."""

    def __init__(self) -> None:
        self.apps: list[dict[str, Any]] = [
            {
                "id": 7,
                "device": "Living room TV",
                "person": "Alex",
                "user_id": 1,
                "mine": True,
                "this_app": False,
                "report": REPORT,
            },
            # Another person's app, listed for an admin's `full` token only: never an entity.
            {
                "id": 9,
                "device": "Sam's laptop",
                "person": "Sam",
                "user_id": 2,
                "mine": False,
                "this_app": False,
                "report": REPORT,
            },
        ]
        self.commands: list[tuple[int, dict[str, Any]]] = []
        self.casts: list[tuple[int, dict[str, Any]]] = []
        self.controls: list[tuple[int, dict[str, Any]]] = []
        self.sockets: list[web.WebSocketResponse] = []
        self.answer = {"ok": True, "message": "Done", "report": None}
        # Tokens revoked since.
        self.revoked: set[str] = set()
        self.url = ""

    async def push(self, data: dict[str, Any]) -> None:
        for ws in self.sockets:
            await ws.send_str(json.dumps({"type": "app.report", "data": data}))


STUB = web.AppKey("stub", Lithium)


def _auth(request: web.Request) -> str:
    token = request.headers.get("Authorization", "").removeprefix("Bearer ")
    if token not in (CONTROL, READ) or token in request.app[STUB].revoked:
        raise web.HTTPUnauthorized(
            text=json.dumps({"title": "Unauthorized", "status": 401}),
            content_type="application/problem+json",
        )
    return token


def _app(stub: Lithium) -> web.Application:
    routes = web.RouteTableDef()

    @routes.get("/api/v1/health")
    async def health(request: web.Request) -> web.Response:
        return web.json_response(
            {"public_key": KEY, "server_name": "Den", "status": "ok"}
        )

    @routes.get("/api/v1/apps")
    async def apps(request: web.Request) -> web.Response:
        _auth(request)
        return web.json_response(stub.apps)

    @routes.post("/api/v1/apps/{id}/command")
    async def command(request: web.Request) -> web.Response:
        if _auth(request) == READ:
            return web.json_response(
                {
                    "title": "Forbidden",
                    "status": 403,
                    "detail": "this API token's read scope doesn't allow POST /api/v1/apps/0/command",
                },
                status=403,
            )
        app_id = int(request.match_info["id"])
        if app_id not in [a["id"] for a in stub.apps if a["mine"]]:
            return web.json_response({"title": "Not Found", "status": 404}, status=404)
        stub.commands.append((app_id, await request.json()))
        return web.json_response(stub.answer)

    @routes.get("/api/v1/events")
    async def events(request: web.Request) -> web.WebSocketResponse:
        _auth(request)
        ws = web.WebSocketResponse()
        await ws.prepare(request)
        await ws.send_str(
            json.dumps({"type": "hello", "data": {"version": "1", "server_id": "x"}})
        )
        stub.sockets.append(ws)
        async for message in ws:
            if message.type == WSMsgType.ERROR:
                break
        stub.sockets.remove(ws)
        return ws

    @routes.get("/api/v1/cast/receivers")
    async def receivers(request: web.Request) -> web.Response:
        _auth(request)
        return web.json_response(
            [
                {
                    "id": 5,
                    "name": "Bedroom TV",
                    "kind": "tv",
                    "this_device": False,
                    "playing": None,
                },
                {
                    "id": -3,
                    "name": "Kitchen Sonos",
                    "kind": "speaker",
                    "this_device": False,
                    "playing": {
                        "item_id": 31,
                        "user_id": 1,
                        "position": 10.0,
                        "duration": 180.0,
                        "paused": True,
                    },
                },
            ]
        )

    @routes.post("/api/v1/cast/{id}/play")
    async def cast_play(request: web.Request) -> web.Response:
        _auth(request)
        stub.casts.append((int(request.match_info["id"]), await request.json()))
        return web.Response(status=204)

    @routes.post("/api/v1/cast/{id}/control")
    async def cast_control(request: web.Request) -> web.Response:
        _auth(request)
        stub.controls.append((int(request.match_info["id"]), await request.json()))
        return web.Response(status=204)

    @routes.get("/api/v1/libraries")
    async def libraries(request: web.Request) -> web.Response:
        _auth(request)
        return web.json_response(
            [
                {"id": 1, "name": "Music", "kind": "music"},
                {"id": 2, "name": "Radio", "kind": "radio"},
                {"id": 3, "name": "Movies", "kind": "movies"},
            ]
        )

    @routes.get("/api/v1/libraries/{id}/items")
    async def library_items(request: web.Request) -> web.Response:
        _auth(request)
        library = int(request.match_info["id"])
        items = [ITEMS[20]] if library == 1 else [ITEMS[40], ITEMS[41]]
        return web.json_response({"items": items, "total": len(items)})

    @routes.get("/api/v1/items/{id}")
    async def item(request: web.Request) -> web.Response:
        _auth(request)
        return web.json_response(ITEMS[int(request.match_info["id"])])

    @routes.get("/api/v1/items/{id}/children")
    async def children(request: web.Request) -> web.Response:
        _auth(request)
        parent = int(request.match_info["id"])
        return web.json_response(
            [i for i in ITEMS.values() if i["parent_id"] == parent]
        )

    @routes.get("/api/v1/items/{id}/playable")
    async def playable(request: web.Request) -> web.Response:
        _auth(request)
        return web.json_response([ITEMS[31], ITEMS[32]])

    @routes.get("/api/v1/playlists")
    async def playlists(request: web.Request) -> web.Response:
        _auth(request)
        return web.json_response(
            [
                {
                    "id": 4,
                    "name": "Favorites",
                    "kind": "favorites",
                    "item_count": 1,
                    "covers": ["/api/v1/items/30/images/poster?v=1"],
                },
            ]
        )

    @routes.get("/api/v1/playlists/{id}/playable")
    async def playlist_playable(request: web.Request) -> web.Response:
        _auth(request)
        return web.json_response([ITEMS[32]])

    @routes.get("/api/v1/items/{id}/images/poster")
    async def poster(request: web.Request) -> web.Response:
        _auth(request)
        return web.Response(body=b"jpeg", content_type="image/jpeg")

    app = web.Application()
    app[STUB] = stub
    app.add_routes(routes)
    return app


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    """Loads custom_components/lithium."""
    return


@pytest.fixture
async def lithium(socket_enabled):
    stub = Lithium()
    server = TestServer(_app(stub), host="127.0.0.1")
    await server.start_server()
    stub.url = str(server.make_url("")).rstrip("/")
    yield stub
    for ws in list(stub.sockets):
        await ws.close()
    await server.close()


@pytest.fixture
async def entry(hass: HomeAssistant, lithium: Lithium):
    """The integration set up with the control token, the event connection open."""
    entry = MockConfigEntry(
        domain=DOMAIN,
        unique_id=KEY,
        title="Den",
        data={CONF_URL: lithium.url, CONF_TOKEN: CONTROL},
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    for _ in range(100):
        if lithium.sockets and entry.runtime_data.connected:
            break
        await asyncio.sleep(0.02)
    yield entry
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
