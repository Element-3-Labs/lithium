//! Browsing: the person's music libraries as views, and their artists, albums, tracks, genres
//! and playlists as Jellyfin's `BaseItemDto`, with its paging, sorting and filters.

use serde_json::{Value, json};

use super::{Kind, Query, genre_key, guid, id_of, page, parse_guid, server_id, ticks};
use crate::AppState;
use crate::api::items::MUSIC_GENRES;
use crate::api::playlists as lists;
use crate::auth::CurrentUser;
use crate::error::ApiError;
use crate::library::library_access;
use crate::music_api::{
    self, AlbumRow, ArtistRow, Bind, SongRow, album_sql, album_starred, artist_sql, artist_starred,
    favorites, fetch, song_sql,
};

/// The call's person, and what every item's JSON carries.
pub(crate) struct Ctx<'a> {
    pub state: &'a AppState,
    pub user: &'a CurrentUser,
    server: String,
}

/// What an item list holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Type {
    Audio,
    Album,
    Artist,
    Playlist,
}

impl Type {
    fn parse(name: &str) -> Option<Self> {
        match name.to_ascii_lowercase().as_str() {
            "audio" => Some(Self::Audio),
            "musicalbum" => Some(Self::Album),
            "musicartist" => Some(Self::Artist),
            "playlist" => Some(Self::Playlist),
            _ => None,
        }
    }
}

/// SQL bound values, numbered in the order they are added.
#[derive(Default)]
struct Binds(Vec<Bind>);

impl Binds {
    fn add(&mut self, bind: Bind) -> String {
        self.0.push(bind);
        format!("?{}", self.0.len())
    }
}

fn int_list(ids: &[i64]) -> String {
    ids.iter().map(i64::to_string).collect::<Vec<_>>().join(",")
}

/// Ids of `kind` among `values` (others are left out: they can't match).
fn ids_of(values: &[&str], kind: Kind) -> Vec<i64> {
    values
        .iter()
        .filter_map(|v| parse_guid(v))
        .filter(|(k, _)| *k == kind)
        .map(|(_, id)| id)
        .collect()
}

fn genres_of(json: &str) -> Vec<String> {
    serde_json::from_str(json).unwrap_or_default()
}

fn genre_items(genres: &[String]) -> Value {
    genres
        .iter()
        .map(|g| json!({ "Name": g, "Id": guid(Kind::Genre, genre_key(g)) }))
        .collect()
}

fn premiere(year: Option<i64>) -> Option<String> {
    year.map(|y| format!("{y:04}-01-01T00:00:00.0000000Z"))
}

fn name_id(name: Option<&str>, id: Option<i64>) -> Value {
    match (name, id) {
        (Some(name), Some(id)) => json!([{ "Name": name, "Id": guid(Kind::Item, id) }]),
        _ => json!([]),
    }
}

/// `ORDER BY` terms for Jellyfin's `SortBy` (comma list) and `SortOrder`, on what `kind` has.
fn order(kind: Type, q: &Query, default: &str) -> String {
    let orders = q.list("SortOrder");
    let terms: Vec<String> = q
        .list("SortBy")
        .iter()
        .enumerate()
        .filter_map(|(n, key)| {
            let column = match (key.to_ascii_lowercase().as_str(), kind) {
                ("random", _) => return Some("random()".to_owned()),
                ("sortname" | "name", _) => "i.sort_title",
                ("datecreated", _) => "i.added_at",
                ("playcount", Type::Audio | Type::Album) => "play_count",
                ("dateplayed", Type::Audio | Type::Album) => "played",
                ("album", Type::Audio) => "al.sort_title",
                ("album", Type::Album) => "i.sort_title",
                ("albumartist" | "artist", Type::Audio | Type::Album) => "ar.sort_title",
                ("albumartist" | "artist", Type::Artist) => "i.sort_title",
                ("productionyear" | "premieredate", Type::Audio | Type::Album) => "year",
                ("indexnumber", Type::Audio) => "i.index_number",
                ("runtime", Type::Audio | Type::Album) => "duration",
                ("communityrating" | "criticrating", _) => "rating",
                _ => return None,
            };
            let desc = orders
                .get(n)
                .or(orders.first())
                .is_some_and(|o| o.eq_ignore_ascii_case("descending"));
            Some(format!("{column}{}", if desc { " DESC" } else { "" }))
        })
        .collect();
    if terms.is_empty() {
        format!("{default}, i.id")
    } else {
        format!("{}, i.id", terms.join(", "))
    }
}

impl<'a> Ctx<'a> {
    pub fn new(state: &'a AppState, user: &'a CurrentUser) -> Self {
        Self {
            state,
            user,
            server: server_id(state),
        }
    }

    /// The image tag of item `id` when it has a picture to show (`cover`): a signature of the
    /// id, so a request carrying it may load the picture without the token (image elements
    /// send none).
    pub fn tag(&self, id: i64, cover: Option<i64>) -> Option<String> {
        cover.and_then(|_| image_tag(self.state, id))
    }

    fn user_data(&self, id: &str, favorite: bool, plays: i64, played: Option<&str>) -> Value {
        json!({
            "IsFavorite": favorite,
            "PlayCount": plays,
            "Played": plays > 0,
            "LastPlayedDate": played,
            "PlaybackPositionTicks": 0,
            "Key": id,
            "ItemId": id,
        })
    }

    pub fn song_json(&self, s: &SongRow) -> Value {
        let id = guid(Kind::Item, s.id);
        let genres = genres_of(&s.genres);
        let suffix = s.path.as_deref().map(music_api::suffix).unwrap_or_default();
        let tag = self.tag(s.id, s.cover);
        let album_tag = s.cover.and_then(|album| self.tag(album, s.cover));
        let runtime = s.duration.map(ticks);
        let artists = name_id(s.artist.as_deref(), s.artist_id);
        let sources = json!({
            "Id": id,
            "Protocol": "File",
            "Type": "Default",
            "Container": suffix,
            "Size": s.size,
            "Name": s.title,
            "IsRemote": false,
            "RunTimeTicks": runtime,
            "SupportsDirectPlay": true,
            "SupportsDirectStream": true,
            "SupportsTranscoding": true,
            "Bitrate": s.bitrate,
            "MediaStreams": [{
                "Type": "Audio",
                "Index": 0,
                "Codec": s.codec,
                "SampleRate": s.sample_rate,
                "Channels": s.channels,
                "BitRate": s.bitrate,
                "IsDefault": true,
            }],
        });
        json!({
            "Name": s.title,
            "Id": id,
            "ServerId": self.server,
            "Type": "Audio",
            "MediaType": "Audio",
            "IsFolder": false,
            "SortName": s.sort_title,
            "Album": s.album,
            "AlbumId": s.album_id.map(|a| guid(Kind::Item, a)),
            "ParentId": s.album_id.map(|a| guid(Kind::Item, a)),
            "AlbumArtist": s.artist,
            "AlbumArtists": artists,
            "ArtistItems": artists,
            "Artists": s.artist.iter().collect::<Vec<_>>(),
            "AlbumPrimaryImageTag": album_tag,
            "ImageTags": tag.as_ref().map_or(json!({}), |t| json!({ "Primary": t })),
            "BackdropImageTags": [],
            "RunTimeTicks": runtime,
            "IndexNumber": s.index_number,
            "ParentIndexNumber": 1,
            "ProductionYear": s.year,
            "PremiereDate": premiere(s.year),
            "DateCreated": s.added_at,
            "Genres": genres,
            "GenreItems": genre_items(&genres),
            "Container": suffix,
            "UserData": self.user_data(&id, s.starred.is_some(), s.play_count, s.played.as_deref()),
            "MediaSources": [sources],
        })
    }

    pub fn album_json(&self, a: &AlbumRow) -> Value {
        let id = guid(Kind::Item, a.id);
        let genres = genres_of(&a.genres);
        let tag = self.tag(a.id, a.cover);
        let artists = name_id(a.artist.as_deref(), a.artist_id);
        json!({
            "Name": a.title,
            "Id": id,
            "ServerId": self.server,
            "Type": "MusicAlbum",
            "IsFolder": true,
            "SortName": a.sort_title,
            "AlbumArtist": a.artist,
            "AlbumArtists": artists,
            "ArtistItems": artists,
            "Artists": a.artist.iter().collect::<Vec<_>>(),
            "ParentId": a.artist_id.map(|ar| guid(Kind::Item, ar)),
            "ImageTags": tag.as_ref().map_or(json!({}), |t| json!({ "Primary": t })),
            "BackdropImageTags": [],
            "ChildCount": a.song_count,
            "SongCount": a.song_count,
            "RunTimeTicks": ticks(a.duration),
            "ProductionYear": a.year,
            "PremiereDate": premiere(a.year),
            "DateCreated": a.added_at,
            "Genres": genres,
            "GenreItems": genre_items(&genres),
            "Overview": a.overview,
            "UserData": self.user_data(&id, a.starred.is_some(), a.play_count, a.played.as_deref()),
        })
    }

    pub fn artist_json(&self, a: &ArtistRow) -> Value {
        let id = guid(Kind::Item, a.id);
        let tag = self.tag(a.id, a.cover);
        json!({
            "Name": a.title,
            "Id": id,
            "ServerId": self.server,
            "Type": "MusicArtist",
            "IsFolder": true,
            "SortName": a.sort_title,
            "ImageTags": tag.as_ref().map_or(json!({}), |t| json!({ "Primary": t })),
            "BackdropImageTags": [],
            "AlbumCount": a.album_count,
            "ChildCount": a.album_count,
            "Overview": a.overview,
            "UserData": self.user_data(&id, a.starred.is_some(), 0, None),
        })
    }

    fn playlist_json(&self, p: &lists::PlaylistSummary) -> Value {
        let id = guid(Kind::Playlist, p.id);
        json!({
            "Name": p.name,
            "Id": id,
            "ServerId": self.server,
            "Type": "Playlist",
            "MediaType": "Audio",
            "IsFolder": true,
            "SortName": p.name,
            "Overview": p.description,
            "ChildCount": p.item_count,
            "DateCreated": p.updated_at,
            "ImageTags": {},
            "BackdropImageTags": [],
            "CanDelete": p.role == "owner" && (p.kind == "manual" || p.kind == "smart"),
            "UserData": self.user_data(&id, false, 0, None),
        })
    }

    fn genre_json(&self, name: &str, songs: i64, albums: i64) -> Value {
        let id = guid(Kind::Genre, genre_key(name));
        json!({
            "Name": name,
            "Id": id,
            "ServerId": self.server,
            "Type": "MusicGenre",
            "IsFolder": true,
            "SongCount": songs,
            "AlbumCount": albums,
            "ChildCount": albums,
            "ImageTags": {},
            "BackdropImageTags": [],
            "UserData": self.user_data(&id, false, 0, None),
        })
    }

    fn view_json(&self, id: i64, name: &str) -> Value {
        let id = guid(Kind::Library, id);
        json!({
            "Name": name,
            "Id": id,
            "ServerId": self.server,
            "Type": "CollectionFolder",
            "CollectionType": "music",
            "IsFolder": true,
            "ImageTags": {},
            "BackdropImageTags": [],
            "UserData": self.user_data(&id, false, 0, None),
        })
    }

    pub fn user_json(&self) -> Value {
        let u = &self.user.user;
        json!({
            "Name": u.username,
            "Id": guid(Kind::User, u.id),
            "ServerId": self.server,
            "HasPassword": true,
            "HasConfiguredPassword": true,
            "HasConfiguredEasyPassword": false,
            "EnableAutoLogin": false,
            "Configuration": {
                "PlayDefaultAudioTrack": true,
                "SubtitleMode": "Default",
                "OrderedViews": [],
                "LatestItemsExcludes": [],
                "MyMediaExcludes": [],
                "GroupedFolders": [],
                "HidePlayedInLatest": false,
                "RememberAudioSelections": true,
                "RememberSubtitleSelections": true,
                "EnableNextEpisodeAutoPlay": false,
                "DisplayMissingEpisodes": false,
            },
            "Policy": {
                "IsAdministrator": false,
                "IsHidden": false,
                "IsDisabled": false,
                "EnableAllFolders": true,
                "EnableMediaPlayback": true,
                "EnableAudioPlaybackTranscoding": true,
                "EnableVideoPlaybackTranscoding": false,
                "EnablePlaybackRemuxing": true,
                "EnableContentDownloading": u.can_download,
                "EnableContentDeletion": false,
                "EnableRemoteAccess": true,
                "EnableRemoteControlOfOtherUsers": false,
                "EnableSharedDeviceControl": false,
                "EnablePublicSharing": false,
                "EnableLiveTvAccess": false,
                "EnableLiveTvManagement": false,
                "EnableUserPreferenceAccess": true,
                "EnabledFolders": [],
                "BlockedTags": [],
                "AuthenticationProviderId": "Jellyfin.Server.Implementations.Users.DefaultAuthenticationProvider",
                "PasswordResetProviderId": "Jellyfin.Server.Implementations.Users.DefaultPasswordResetProvider",
            },
        })
    }

    /// The person's music libraries.
    async fn libraries(&self) -> Result<Vec<(i64, String)>, ApiError> {
        Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT id, name FROM libraries l WHERE kind = 'music' AND {}
             ORDER BY name COLLATE NOCASE, id",
            library_access("l.id", self.user)
        )))
        .fetch_all(&self.state.db)
        .await?)
    }

    pub async fn views(&self) -> Result<Value, ApiError> {
        let views: Vec<Value> = self
            .libraries()
            .await?
            .iter()
            .map(|(id, name)| self.view_json(*id, name))
            .collect();
        let total = views.len() as i64;
        Ok(page(views, total, 0))
    }

    /// Genres of the music the person sees (in `library`, when given): name, songs, albums.
    async fn genre_rows(&self, library: Option<i64>) -> Result<Vec<(String, i64, i64)>, ApiError> {
        let library = library
            .map(|l| format!(" AND i.library_id = {l}"))
            .unwrap_or_default();
        Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT g.value, count(DISTINCT i.id), count(DISTINCT i.parent_id)
             FROM items i, json_each({MUSIC_GENRES}) g
             WHERE i.kind = 'track' AND {}{library}
             GROUP BY lower(g.value) ORDER BY g.value COLLATE NOCASE",
            music_api::music("i", self.user)
        )))
        .fetch_all(&self.state.db)
        .await?)
    }

    /// The names of the genres `ids` stand for.
    async fn genre_names(&self, ids: &[i64]) -> Result<Vec<String>, ApiError> {
        if ids.is_empty() {
            return Ok(Vec::new());
        }
        Ok(self
            .genre_rows(None)
            .await?
            .into_iter()
            .map(|(name, _, _)| name)
            .filter(|name| ids.contains(&genre_key(name)))
            .collect())
    }

    /// `GET /MusicGenres`.
    pub async fn genres(&self, q: &Query) -> Result<Value, ApiError> {
        let library = q
            .get("ParentId")
            .map(|p| id_of(p, Kind::Library))
            .transpose()?;
        let search = q.get("SearchTerm").map(str::to_lowercase);
        let rows: Vec<Value> = self
            .genre_rows(library)
            .await?
            .iter()
            .filter(|(name, _, _)| {
                search
                    .as_ref()
                    .is_none_or(|s| name.to_lowercase().contains(s))
            })
            .map(|(name, songs, albums)| self.genre_json(name, *songs, *albums))
            .collect();
        let (start, limit) = q.page()?;
        let total = rows.len() as i64;
        let items = rows
            .into_iter()
            .skip(start as usize)
            .take(limit as usize)
            .collect();
        Ok(page(items, total, start))
    }

    /// The person's playlists that take music, as Jellyfin's playlists.
    async fn playlists(&self, q: &Query) -> Result<Value, ApiError> {
        let axum::Json(summaries) =
            lists::list(axum::extract::State(self.state.clone()), self.user.clone()).await?;
        let search = q.get("SearchTerm").map(str::to_lowercase);
        let ids = ids_of(&q.list("Ids"), Kind::Playlist);
        let rows: Vec<Value> = summaries
            .iter()
            .filter(|s| {
                s.allowed_kinds
                    .as_ref()
                    .is_none_or(|kinds| kinds.iter().any(|k| k == "music"))
            })
            .filter(|s| {
                search
                    .as_ref()
                    .is_none_or(|t| s.name.to_lowercase().contains(t))
            })
            .filter(|s| q.get("Ids").is_none() || ids.contains(&s.id))
            .map(|s| self.playlist_json(s))
            .collect();
        let (start, limit) = q.page()?;
        let total = rows.len() as i64;
        let items = rows
            .into_iter()
            .skip(start as usize)
            .take(limit as usize)
            .collect();
        Ok(page(items, total, start))
    }

    /// `GET /Playlists/{id}/Items` (and `Items?ParentId=` a playlist): its tracks in order,
    /// each with its `PlaylistItemId`.
    pub async fn playlist_items(&self, id: &str, q: &Query) -> Result<Value, ApiError> {
        let id = id_of(id, Kind::Playlist)?;
        let (playlist, songs) = music_api::read_playlist(self.state, self.user, id).await?;
        let rows: Vec<Value> = playlist
            .entries
            .iter()
            .filter_map(|e| {
                let song = songs.iter().find(|s| s.id == e.item.id)?;
                let mut out = self.song_json(song);
                out["PlaylistItemId"] = guid(Kind::Entry, e.entry_id).into();
                Some(out)
            })
            .collect();
        let (start, limit) = q.page()?;
        let total = rows.len() as i64;
        let items = rows
            .into_iter()
            .skip(start as usize)
            .take(limit as usize)
            .collect();
        Ok(page(items, total, start))
    }

    /// `GET /Items`: `forced` replaces `IncludeItemTypes` (`/Artists`).
    pub async fn items(&self, q: &Query, forced: &[&str]) -> Result<Value, ApiError> {
        let names = if forced.is_empty() {
            q.list("IncludeItemTypes")
        } else {
            forced.to_vec()
        };
        let mut types: Vec<Type> = names.iter().filter_map(|n| Type::parse(n)).collect();
        // Types of other media (movies, books…) are none of the person's music.
        if !names.is_empty() && types.is_empty() {
            return Ok(page(Vec::new(), 0, 0));
        }
        // What the parent narrows to: a library, a genre, an album's tracks, an artist's music.
        let mut library = None;
        let mut genre_ids = ids_of(&q.list("GenreIds"), Kind::Genre);
        let (mut album, mut artist) = (None, None);
        if let Some(parent) = q.get("ParentId") {
            match parse_guid(parent).ok_or(ApiError::NotFound)? {
                (Kind::Library, id) => library = Some(id),
                (Kind::Genre, id) => genre_ids.push(id),
                (Kind::Playlist, _) if types.is_empty() || types == [Type::Audio] => {
                    return self.playlist_items(parent, q).await;
                }
                (Kind::Item, id) => {
                    let kind: Option<String> =
                        sqlx::query_scalar("SELECT kind FROM items WHERE id = ?")
                            .bind(id)
                            .fetch_optional(&self.state.db)
                            .await?;
                    match kind.as_deref() {
                        Some("album") => album = Some(id),
                        Some("artist") => artist = Some(id),
                        _ => return Err(ApiError::NotFound),
                    }
                }
                _ => return Err(ApiError::NotFound),
            }
        }
        if types.is_empty() {
            types.push(if album.is_some() || q.get("MediaTypes").is_some() {
                Type::Audio
            } else {
                Type::Album
            });
        }
        let mut genres: Vec<String> = q
            .split("Genres", '|')
            .iter()
            .map(|g| (*g).to_owned())
            .collect();
        genres.extend(self.genre_names(&genre_ids).await?);
        if genres.is_empty() && !genre_ids.is_empty() {
            return Ok(page(Vec::new(), 0, 0));
        }
        let filter = Filter {
            library,
            album,
            artist,
            genres,
            search: q.get("SearchTerm").map(|s| s.trim().to_lowercase()),
            favorite: q.flag("IsFavorite")
                || q.list("Filters")
                    .iter()
                    .any(|f| f.eq_ignore_ascii_case("IsFavorite")),
            ids: q.get("Ids").map(|_| ids_of(&q.list("Ids"), Kind::Item)),
            artist_ids: [
                q.list("ArtistIds"),
                q.list("AlbumArtistIds"),
                q.list("ContributingArtistIds"),
            ]
            .iter()
            .flat_map(|l| ids_of(l, Kind::Item))
            .collect(),
            album_ids: ids_of(&q.list("AlbumIds"), Kind::Item),
        };
        let (start, limit) = q.page()?;
        let mut skip = start;
        let mut left = limit;
        let mut total = 0;
        let mut out = Vec::new();
        for kind in types {
            if kind == Type::Playlist {
                let lists = self.playlists(q).await?;
                total += lists["TotalRecordCount"].as_i64().unwrap_or(0);
                if let Some(items) = lists["Items"].as_array() {
                    let taken: Vec<Value> = items.iter().take(left as usize).cloned().collect();
                    left -= taken.len() as i64;
                    out.extend(taken);
                }
                continue;
            }
            let (count, rows) = self.typed(kind, &filter, q, skip, left).await?;
            total += count;
            skip = (skip - count).max(0);
            left -= rows.len() as i64;
            out.extend(rows);
        }
        Ok(page(out, total, start))
    }

    /// The count of `kind` matching `f`, and the page of them from `skip`.
    async fn typed(
        &self,
        kind: Type,
        f: &Filter,
        q: &Query,
        skip: i64,
        limit: i64,
    ) -> Result<(i64, Vec<Value>), ApiError> {
        let mut b = Binds::default();
        let mut cond = String::new();
        if let Some(library) = f.library {
            cond.push_str(&format!(" AND i.library_id = {library}"));
        }
        if let Some(ids) = &f.ids {
            cond.push_str(&format!(" AND i.id IN ({})", int_list(ids)));
        }
        if let Some(search) = f.search.as_ref().filter(|s| !s.is_empty()) {
            let n = b.add(Bind::Text(search.clone()));
            cond.push_str(&format!(" AND instr(lower(i.title), {n}) > 0"));
        }
        if !f.genres.is_empty() {
            let names: Vec<String> = f
                .genres
                .iter()
                .map(|g| format!("lower({})", b.add(Bind::Text(g.clone()))))
                .collect();
            let names = names.join(",");
            cond.push_str(&match kind {
                Type::Artist => format!(
                    " AND EXISTS (SELECT 1 FROM items a, json_each(a.genres) g
                       WHERE (a.id = i.id OR a.parent_id = i.id) AND lower(g.value) IN ({names}))"
                ),
                _ => format!(
                    " AND EXISTS (SELECT 1 FROM json_each({MUSIC_GENRES}) g WHERE lower(g.value) IN ({names}))"
                ),
            });
        }
        let artists = int_list(&f.artist_ids);
        let albums = int_list(&f.album_ids);
        let (sql, default) = match kind {
            Type::Audio => {
                if f.favorite {
                    cond.push_str(&format!(
                        " AND EXISTS (SELECT 1 FROM playlist_items e WHERE e.playlist_id = {} AND e.item_id = i.id)",
                        favorites(self.user)
                    ));
                }
                if let Some(album) = f.album {
                    cond.push_str(&format!(" AND i.parent_id = {album}"));
                }
                if let Some(artist) = f.artist {
                    cond.push_str(&format!(" AND ar.id = {artist}"));
                }
                if !f.artist_ids.is_empty() {
                    cond.push_str(&format!(" AND ar.id IN ({artists})"));
                }
                if !f.album_ids.is_empty() {
                    cond.push_str(&format!(" AND i.parent_id IN ({albums})"));
                }
                let default = if f.album.is_some() || f.album_ids.len() == 1 {
                    "i.index_number IS NULL, i.index_number, i.sort_title"
                } else {
                    "ar.sort_title, al.sort_title, i.index_number IS NULL, i.index_number"
                };
                (song_sql(self.user, &cond), default)
            }
            Type::Album => {
                if f.favorite {
                    cond.push_str(&format!(" AND ({}) IS NOT NULL", album_starred(self.user)));
                }
                if let Some(album) = f.album {
                    cond.push_str(&format!(" AND i.id = {album}"));
                }
                if let Some(artist) = f.artist {
                    cond.push_str(&format!(" AND i.parent_id = {artist}"));
                }
                if !f.artist_ids.is_empty() {
                    cond.push_str(&format!(" AND i.parent_id IN ({artists})"));
                }
                if !f.album_ids.is_empty() {
                    cond.push_str(&format!(" AND i.id IN ({albums})"));
                }
                (album_sql(self.user, &cond), "i.sort_title")
            }
            Type::Artist | Type::Playlist => {
                if f.favorite {
                    cond.push_str(&format!(" AND ({}) IS NOT NULL", artist_starred(self.user)));
                }
                if f.album.is_some() {
                    return Ok((0, Vec::new()));
                }
                if let Some(artist) = f.artist {
                    cond.push_str(&format!(" AND i.id = {artist}"));
                }
                if !f.artist_ids.is_empty() {
                    cond.push_str(&format!(" AND i.id IN ({artists})"));
                }
                (artist_sql(self.user, &cond), "i.sort_title")
            }
        };
        let (count,): (i64,) = fetch(
            self.state,
            &format!("SELECT count(*) FROM ({sql})"),
            b.0.clone(),
        )
        .await?
        .pop()
        .unwrap_or((0,));
        if limit <= 0 || skip >= count {
            return Ok((count, Vec::new()));
        }
        let sql = format!(
            "{sql} ORDER BY {} LIMIT {limit} OFFSET {skip}",
            order(kind, q, default)
        );
        let rows = match kind {
            Type::Audio => fetch::<SongRow>(self.state, &sql, b.0)
                .await?
                .iter()
                .map(|r| self.song_json(r))
                .collect(),
            Type::Album => fetch::<AlbumRow>(self.state, &sql, b.0)
                .await?
                .iter()
                .map(|r| self.album_json(r))
                .collect(),
            Type::Artist | Type::Playlist => fetch::<ArtistRow>(self.state, &sql, b.0)
                .await?
                .iter()
                .map(|r| self.artist_json(r))
                .collect(),
        };
        Ok((count, rows))
    }

    /// `GET /Items/Latest`: the newest albums (in `ParentId`, a library), as a plain array.
    pub async fn latest(&self, q: &Query) -> Result<Value, ApiError> {
        let library = q
            .get("ParentId")
            .map(|p| id_of(p, Kind::Library))
            .transpose()?
            .map(|l| format!(" AND i.library_id = {l}"))
            .unwrap_or_default();
        let limit = q.int("Limit")?.unwrap_or(20).clamp(0, 100);
        let rows: Vec<AlbumRow> = fetch(
            self.state,
            &album_sql(
                self.user,
                &format!("{library} ORDER BY i.added_at DESC, i.id DESC LIMIT {limit}"),
            ),
            vec![],
        )
        .await?;
        Ok(rows.iter().map(|r| self.album_json(r)).collect())
    }

    /// `GET /Items/{id}`: an artist, album or track, a library, a playlist or a genre.
    pub async fn item(&self, id: &str) -> Result<Value, ApiError> {
        match parse_guid(id).ok_or(ApiError::NotFound)? {
            (Kind::Item, id) => {
                let kind: Option<String> =
                    sqlx::query_scalar("SELECT kind FROM items WHERE id = ?")
                        .bind(id)
                        .fetch_optional(&self.state.db)
                        .await?;
                match kind.as_deref() {
                    Some("track") => {
                        Ok(self.song_json(&music_api::one_song(self.state, self.user, id).await?))
                    }
                    Some("album") => Ok(
                        self.album_json(&music_api::one_album(self.state, self.user, id).await?)
                    ),
                    Some("artist") => {
                        Ok(self
                            .artist_json(&music_api::one_artist(self.state, self.user, id).await?))
                    }
                    _ => Err(ApiError::NotFound),
                }
            }
            (Kind::Library, id) => self
                .libraries()
                .await?
                .iter()
                .find(|(l, _)| *l == id)
                .map(|(l, name)| self.view_json(*l, name))
                .ok_or(ApiError::NotFound),
            (Kind::Playlist, id) => {
                let (playlist, _) = music_api::read_playlist(self.state, self.user, id).await?;
                Ok(self.playlist_json(&playlist.summary))
            }
            (Kind::Genre, key) => self
                .genre_rows(None)
                .await?
                .iter()
                .find(|(name, _, _)| genre_key(name) == key)
                .map(|(name, songs, albums)| self.genre_json(name, *songs, *albums))
                .ok_or(ApiError::NotFound),
            _ => Err(ApiError::NotFound),
        }
    }
}

/// What an item list is narrowed to.
struct Filter {
    library: Option<i64>,
    album: Option<i64>,
    artist: Option<i64>,
    genres: Vec<String>,
    search: Option<String>,
    favorite: bool,
    /// `Ids`, when given (an empty list matches nothing).
    ids: Option<Vec<i64>>,
    artist_ids: Vec<i64>,
    album_ids: Vec<i64>,
}

/// The image tag of item `id` (see [`Ctx::tag`]).
pub(crate) fn image_tag(state: &AppState, id: i64) -> Option<String> {
    let signed = state
        .shares
        .secrets
        .sign(&format!("jellyfin-image:{id}"))
        .ok()?;
    Some(signed[..32].to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn query(text: &str) -> Query {
        Query(crate::subsonic::parse_form(text))
    }

    #[test]
    fn sorts_map_to_columns() {
        assert_eq!(
            order(Type::Album, &query(""), "i.sort_title"),
            "i.sort_title, i.id"
        );
        assert_eq!(
            order(
                Type::Album,
                &query("SortBy=DateCreated,SortName&SortOrder=Descending"),
                "x"
            ),
            "i.added_at DESC, i.sort_title DESC, i.id"
        );
        assert_eq!(
            order(
                Type::Audio,
                &query("sortBy=Album,IndexNumber&sortOrder=Ascending,Descending"),
                "x"
            ),
            "al.sort_title, i.index_number DESC, i.id"
        );
        assert_eq!(
            order(Type::Artist, &query("SortBy=PlayCount"), "d"),
            "d, i.id"
        );
        assert_eq!(
            order(Type::Audio, &query("SortBy=Random"), "d"),
            "random(), i.id"
        );
        assert_eq!(
            order(Type::Audio, &query("SortBy=Bogus;DROP"), "d"),
            "d, i.id"
        );
    }
}
