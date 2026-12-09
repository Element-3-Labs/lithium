"""Browsing a Lithium server from Home Assistant's media browser: music and radio libraries,
artists, albums and songs, stations and radios, and playlists.

Content ids are `lithium://<kind>/<id>`: `library`, `item` (an artist, an album or a song),
`radio` (a station or a radio of a radio library) and `playlist`; `lithium://` is the top.
"""

from __future__ import annotations

from typing import Any

from homeassistant.components.media_player import (
    BrowseError,
    BrowseMedia,
    MediaClass,
    MediaType,
)

from .api import LithiumClient

ROOT = "lithium://"
# Libraries whose titles Lithium's apps and speakers play.
KINDS = ("music", "radio")
ITEM_CLASS = {
    "artist": MediaClass.ARTIST,
    "album": MediaClass.ALBUM,
    "track": MediaClass.TRACK,
    "station": MediaClass.CHANNEL,
    "mix": MediaClass.PLAYLIST,
}


def parse(content_id: str) -> tuple[str, int]:
    """`lithium://item/12` as `("item", 12)`."""
    kind, _, rest = content_id.removeprefix(ROOT).partition("/")
    try:
        return kind, int(rest)
    except ValueError as err:
        raise BrowseError(f"Not a Lithium item: {content_id}") from err


def _thumbnail(poster: str | None, image_url) -> str | None:
    """A cover through Home Assistant's image proxy (the server's images need the token)."""
    if not poster:
        return None
    sized = f"{poster}{'&' if '?' in poster else '?'}width=320"
    return image_url(MediaType.MUSIC, "cover", sized)


def _node(
    title: str,
    content_id: str,
    media_class: str,
    *,
    can_play: bool,
    can_expand: bool,
    thumbnail: str | None = None,
    children: list[BrowseMedia] | None = None,
) -> BrowseMedia:
    return BrowseMedia(
        title=title,
        media_class=media_class,
        media_content_id=content_id,
        media_content_type=MediaType.MUSIC,
        can_play=can_play,
        can_expand=can_expand,
        thumbnail=thumbnail,
        children=children,
        children_media_class=None,
    )


def _item(item: dict[str, Any], image_url, radios: bool) -> BrowseMedia | None:
    """An artist, album or song; a station or radio only where `radios` play."""
    kind = item.get("kind")
    if kind in ("station", "mix"):
        if not radios:
            return None
        return _node(
            item["title"],
            f"{ROOT}radio/{item['id']}",
            ITEM_CLASS[kind],
            can_play=True,
            can_expand=False,
            thumbnail=_thumbnail(item.get("poster_url"), image_url),
        )
    if kind not in ITEM_CLASS:
        return None
    return _node(
        item["title"],
        f"{ROOT}item/{item['id']}",
        ITEM_CLASS[kind],
        can_play=True,
        can_expand=kind != "track",
        thumbnail=_thumbnail(item.get("poster_url"), image_url),
    )


async def browse(
    client: LithiumClient, content_id: str | None, image_url, *, radios: bool
) -> BrowseMedia:
    """The node `content_id` with its children. `radios`: stations and radios can play here
    (Lithium's apps play them; speakers don't)."""
    if not content_id or content_id == ROOT:
        libraries = [
            lib
            for lib in await client.libraries()
            if lib.get("kind") == "music" or (radios and lib.get("kind") == "radio")
        ]
        children = [
            _node(
                lib["name"],
                f"{ROOT}library/{lib['id']}",
                MediaClass.DIRECTORY,
                can_play=False,
                can_expand=True,
            )
            for lib in libraries
        ]
        children.append(
            _node(
                "Playlists",
                f"{ROOT}playlists/0",
                MediaClass.DIRECTORY,
                can_play=False,
                can_expand=True,
            )
        )
        return _node(
            "Lithium",
            ROOT,
            MediaClass.DIRECTORY,
            can_play=False,
            can_expand=True,
            children=children,
        )

    kind, ident = parse(content_id)
    if kind == "library":
        items = await client.library_items(ident)
        name = next(
            (lib["name"] for lib in await client.libraries() if lib["id"] == ident),
            "Library",
        )
        children = [n for n in (_item(i, image_url, radios) for i in items) if n]
        return _node(
            name,
            content_id,
            MediaClass.DIRECTORY,
            can_play=False,
            can_expand=True,
            children=children,
        )
    if kind == "item":
        item = await client.item(ident)
        node = _item(item, image_url, radios)
        if node is None:
            raise BrowseError(f"{item.get('title')} can't play here")
        node.children = [
            n
            for n in (_item(c, image_url, radios) for c in await client.children(ident))
            if n
        ]
        return node
    if kind == "playlists":
        children = [
            _node(
                p["name"],
                f"{ROOT}playlist/{p['id']}",
                MediaClass.PLAYLIST,
                can_play=p.get("item_count", 0) > 0,
                can_expand=True,
                thumbnail=_thumbnail((p.get("covers") or [None])[0], image_url),
            )
            for p in await client.playlists()
        ]
        return _node(
            "Playlists",
            content_id,
            MediaClass.DIRECTORY,
            can_play=False,
            can_expand=True,
            children=children,
        )
    if kind == "playlist":
        playlist = next((p for p in await client.playlists() if p["id"] == ident), None)
        if playlist is None:
            raise BrowseError("No such playlist")
        tracks = await client.playlist_playable(ident)
        return _node(
            playlist["name"],
            content_id,
            MediaClass.PLAYLIST,
            can_play=bool(tracks),
            can_expand=True,
            children=[n for n in (_item(t, image_url, radios) for t in tracks) if n],
        )
    raise BrowseError(f"Not a Lithium item: {content_id}")


async def tracks_of(client: LithiumClient, content_id: str) -> list[dict[str, Any]]:
    """The songs (and videos) `content_id` plays, in order: at most 1000, as the server gives."""
    kind, ident = parse(content_id)
    if kind == "item":
        return await client.item_playable(ident)
    if kind == "playlist":
        return await client.playlist_playable(ident)
    raise BrowseError(f"{content_id} doesn't play as songs")
