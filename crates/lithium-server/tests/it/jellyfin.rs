//! The Jellyfin API for music apps: a Finamp-like session (server info, sign-in with the music
//! app password, views, artists, albums, tracks, covers, streams, favorites, playlists, plays,
//! instant mixes, lyrics), access, revoked tokens and quiet logs.

use crate::common;

use std::path::Path;
use std::sync::{Arc, Mutex};

use axum::Router;
use axum::body::Body;
use axum::http::{Method, Request, Response, StatusCode, header};
use common::{call, create_library, create_user, json, setup_owner, text_bytes};
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};
use tempfile::TempDir;
use tower::ServiceExt;

/// A few silent MPEG frames with ID3v2 tags.
fn write_mp3(path: &Path, artist: &str, album: &str, title: &str, track: u32, genre: &str) {
    use lofty::config::WriteOptions;
    use lofty::prelude::{Accessor, TagExt};
    use lofty::tag::{Tag, TagType};

    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut frame = vec![0u8; 417]; // 128 kbit/s, 44.1 kHz
    frame[..4].copy_from_slice(&[0xFF, 0xFB, 0x90, 0x64]);
    std::fs::write(path, frame.repeat(20)).unwrap();
    let mut tag = Tag::new(TagType::Id3v2);
    tag.set_artist(artist.into());
    tag.set_album(album.into());
    tag.set_title(title.into());
    tag.set_track(track);
    tag.set_genre(genre.into());
    tag.save_to_path(path, WriteOptions::default()).unwrap();
}

struct Fixture {
    app: Router,
    state: AppState,
    owner: String,
    password: String,
    library: i64,
    media: TempDir,
    _data: TempDir,
}

/// A music library: Bea / Early (two songs, a cover, synced lyrics) and The Zed / Late.
async fn fixture() -> Fixture {
    let (state, data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let media = tempfile::tempdir().unwrap();
    let early = media.path().join("Bea/Early (2001)");
    write_mp3(
        &early.join("01 - Tagged.mp3"),
        "Bea",
        "Early",
        "Tagged",
        1,
        "Pop",
    );
    write_mp3(
        &early.join("02 - Second.mp3"),
        "Bea",
        "Early",
        "Second",
        2,
        "Pop",
    );
    std::fs::write(
        early.join("01 - Tagged.lrc"),
        "[00:00.20]Intro\n[00:01.50]Hello\n",
    )
    .unwrap();
    image::RgbImage::from_pixel(64, 64, image::Rgb([200, 30, 30]))
        .save(early.join("cover.jpg"))
        .unwrap();
    write_mp3(
        &media.path().join("The Zed/Late/01 - Last.mp3"),
        "The Zed",
        "Late",
        "Last",
        1,
        "Rock",
    );
    let library = create_library(&app, &owner, "music", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    lithium_server::library::genres::pass(&state).await.unwrap();
    let password = make_password(&app, &owner).await;
    Fixture {
        app,
        state,
        owner,
        password,
        library,
        media,
        _data: data,
    }
}

async fn make_password(app: &Router, token: &str) -> String {
    let response = call(app, Method::POST, "/api/v1/me/subsonic", Some(token), None).await;
    assert_eq!(response.status(), StatusCode::CREATED);
    json(response).await["password"]
        .as_str()
        .unwrap()
        .to_owned()
}

const DEVICE: &str =
    r#"MediaBrowser Client="Finamp", Device="Test%20phone", DeviceId="dev-1", Version="0.9.0""#;

/// A Jellyfin call as Finamp makes it: the token in the `Authorization` header.
async fn send(
    app: &Router,
    method: Method,
    uri: &str,
    token: Option<&str>,
    body: Option<Value>,
    extra: &[(&str, &str)],
) -> Response<Body> {
    let auth = match token {
        Some(token) => format!(r#"{DEVICE}, Token="{token}""#),
        None => DEVICE.to_owned(),
    };
    let mut request = Request::builder()
        .method(method)
        .uri(uri)
        .header(header::AUTHORIZATION, auth);
    for (name, value) in extra {
        request = request.header(*name, *value);
    }
    let request = match body {
        Some(body) => request
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body.to_string())),
        None => request.body(Body::empty()),
    };
    app.clone().oneshot(request.unwrap()).await.unwrap()
}

async fn sign_in(app: &Router, username: &str, password: &str) -> Response<Body> {
    send(
        app,
        Method::POST,
        "/Users/AuthenticateByName",
        None,
        Some(json!({ "Username": username, "Pw": password })),
        &[],
    )
    .await
}

/// A signed-in app.
struct Client {
    app: Router,
    token: String,
    user: String,
}

impl Client {
    async fn new(app: &Router, username: &str, password: &str) -> Self {
        let response = sign_in(app, username, password).await;
        assert_eq!(response.status(), StatusCode::OK);
        let body = json(response).await;
        Self {
            app: app.clone(),
            token: body["AccessToken"].as_str().unwrap().to_owned(),
            user: body["User"]["Id"].as_str().unwrap().to_owned(),
        }
    }

    async fn send(&self, method: Method, uri: &str, body: Option<Value>) -> Response<Body> {
        send(&self.app, method, uri, Some(&self.token), body, &[]).await
    }

    /// A JSON call that must answer `status`.
    async fn ask(
        &self,
        method: Method,
        uri: &str,
        body: Option<Value>,
        status: StatusCode,
    ) -> Value {
        let response = self.send(method, uri, body).await;
        assert_eq!(response.status(), status, "{uri}");
        if status == StatusCode::OK {
            json(response).await
        } else {
            Value::Null
        }
    }

    async fn get(&self, uri: &str) -> Value {
        self.ask(Method::GET, uri, None, StatusCode::OK).await
    }

    async fn items(&self, query: &str) -> Vec<Value> {
        let body = self
            .get(&format!("/Users/{}/Items?{query}", self.user))
            .await;
        assert!(
            body["TotalRecordCount"].as_i64().unwrap() as usize
                >= body["Items"].as_array().unwrap().len()
        );
        body["Items"].as_array().unwrap().clone()
    }

    async fn id_of(&self, query: &str, name: &str) -> String {
        let items = self.items(query).await;
        items
            .iter()
            .find(|i| i["Name"] == name)
            .unwrap_or_else(|| panic!("{name} not in {items:?}"))["Id"]
            .as_str()
            .unwrap()
            .to_owned()
    }
}

fn names(items: &[Value]) -> Vec<&str> {
    items.iter().map(|i| i["Name"].as_str().unwrap()).collect()
}

#[tokio::test]
async fn a_finamp_session() {
    let f = fixture().await;

    // Before signing in: who the server is, at the root and under /jellyfin in any case.
    let info = json(send(&f.app, Method::GET, "/System/Info/Public", None, None, &[]).await).await;
    assert_eq!(info["ProductName"], "Jellyfin Server");
    assert_eq!(info["StartupWizardCompleted"], true);
    assert_eq!(info["Id"].as_str().unwrap().len(), 32);
    let lower = json(
        send(
            &f.app,
            Method::GET,
            "/jellyfin/system/info/public",
            None,
            None,
            &[],
        )
        .await,
    )
    .await;
    assert_eq!(lower["Id"], info["Id"]);
    // The web UI's own pages are untouched.
    assert_eq!(
        send(&f.app, Method::GET, "/items/1", None, None, &[])
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        send(&f.app, Method::GET, "/Items", None, None, &[])
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );

    // Sign-in: the music app password, not the account's.
    assert_eq!(
        sign_in(&f.app, "owner", "wrong").await.status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        sign_in(&f.app, "owner", common::PASSWORD).await.status(),
        StatusCode::UNAUTHORIZED
    );
    let signed = json(sign_in(&f.app, "owner", &f.password).await).await;
    assert_eq!(signed["User"]["Name"], "owner");
    assert_eq!(signed["ServerId"], info["Id"]);
    assert_eq!(signed["SessionInfo"]["Client"], "Finamp");
    assert_eq!(signed["SessionInfo"]["DeviceName"], "Test phone");
    let c = Client::new(&f.app, "owner", &f.password).await;
    // The same device signing in again replaces its token.
    let old = signed["AccessToken"].as_str().unwrap();
    assert_eq!(
        send(&f.app, Method::GET, "/Users/Me", Some(old), None, &[])
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );
    let me = c.get("/Users/Me").await;
    assert_eq!(me["Id"], c.user);
    assert_eq!(c.get(&format!("/Users/{}", c.user)).await["Name"], "owner");

    // Views: the music library.
    let views = c.get(&format!("/Users/{}/Views", c.user)).await;
    assert_eq!(views["TotalRecordCount"], 1);
    let view = &views["Items"][0];
    assert_eq!(view["CollectionType"], "music");
    let view_id = view["Id"].as_str().unwrap();
    assert_eq!(c.get("/UserViews").await["Items"][0]["Id"], view["Id"]);

    // Artists, sorted by sort name; an artist's albums; an album's tracks in order.
    let artists = c
        .get(&format!(
            "/Artists/AlbumArtists?ParentId={view_id}&SortBy=SortName&SortOrder=Ascending"
        ))
        .await;
    let list = artists["Items"].as_array().unwrap();
    assert_eq!(names(list), ["Bea", "The Zed"]);
    assert_eq!(list[0]["Type"], "MusicArtist");
    let bea = list[0]["Id"].as_str().unwrap().to_owned();
    let albums = c
        .items(&format!(
            "IncludeItemTypes=MusicAlbum&Recursive=true&ArtistIds={bea}"
        ))
        .await;
    assert_eq!(names(&albums), ["Early"]);
    let early = albums[0]["Id"].as_str().unwrap().to_owned();
    assert_eq!(albums[0]["ChildCount"], 2);
    assert_eq!(albums[0]["ProductionYear"], 2001);
    assert!(albums[0]["ImageTags"]["Primary"].is_string());
    let tracks = c
        .items(&format!(
            "ParentId={early}&IncludeItemTypes=Audio&SortBy=ParentIndexNumber,IndexNumber,SortName"
        ))
        .await;
    assert_eq!(names(&tracks), ["Tagged", "Second"]);
    let track = &tracks[0];
    assert_eq!(track["Type"], "Audio");
    assert_eq!(track["AlbumId"], early.as_str());
    assert_eq!(track["AlbumArtists"][0]["Id"], bea.as_str());
    assert_eq!(track["IndexNumber"], 1);
    assert_eq!(track["MediaSources"][0]["Container"], "mp3");
    let tagged = track["Id"].as_str().unwrap().to_owned();
    let second = tracks[1]["Id"].as_str().unwrap().to_owned();
    // Paging, search, sorting and dashed ids.
    let paged = c.get(&format!("/Users/{}/Items?IncludeItemTypes=Audio&Recursive=true&StartIndex=1&Limit=1&SortBy=SortName", c.user)).await;
    assert_eq!(paged["TotalRecordCount"], 3);
    assert_eq!(paged["StartIndex"], 1);
    assert_eq!(names(paged["Items"].as_array().unwrap()), ["Second"]);
    let found = c
        .items("IncludeItemTypes=Audio,MusicAlbum&SearchTerm=lat")
        .await;
    assert_eq!(names(&found), ["Late"]);
    let newest = c
        .items("IncludeItemTypes=MusicAlbum&SortBy=SortName&SortOrder=Descending")
        .await;
    assert_eq!(names(&newest), ["Late", "Early"]);
    let dashed = format!(
        "{}-{}-{}-{}-{}",
        &tagged[..8],
        &tagged[8..12],
        &tagged[12..16],
        &tagged[16..20],
        &tagged[20..]
    );
    let item = c.get(&format!("/Users/{}/Items/{dashed}", c.user)).await;
    assert_eq!(item["Name"], "Tagged");
    assert_eq!(item["UserData"]["IsFavorite"], false);
    assert_eq!(
        c.get(&format!("/Items/{early}")).await["Type"],
        "MusicAlbum"
    );
    // Genres, and the music of one.
    let genres = c.get("/MusicGenres").await;
    assert_eq!(names(genres["Items"].as_array().unwrap()), ["Pop", "Rock"]);
    let rock = genres["Items"][1]["Id"].as_str().unwrap();
    assert_eq!(
        names(
            &c.items(&format!("IncludeItemTypes=Audio&GenreIds={rock}"))
                .await
        ),
        ["Last"]
    );
    assert_eq!(
        names(&c.items("IncludeItemTypes=MusicAlbum&Genres=pop").await),
        ["Early"]
    );
    // Other media types are none of the music.
    assert!(c.items("IncludeItemTypes=Movie").await.is_empty());
    let latest = c
        .get(&format!(
            "/Users/{}/Items/Latest?ParentId={view_id}&Limit=5",
            c.user
        ))
        .await;
    assert_eq!(latest.as_array().unwrap().len(), 2);

    // Covers: with the token, or with the item's image tag (image elements send no header).
    let cover = c
        .send(
            Method::GET,
            &format!("/Items/{early}/Images/Primary?maxWidth=48&quality=90"),
            None,
        )
        .await;
    assert_eq!(cover.status(), StatusCode::OK);
    assert_eq!(cover.headers()[header::CONTENT_TYPE], "image/jpeg");
    let tag = albums[0]["ImageTags"]["Primary"].as_str().unwrap();
    let anonymous = |uri: String| {
        let app = f.app.clone();
        async move {
            app.oneshot(Request::builder().uri(uri).body(Body::empty()).unwrap())
                .await
                .unwrap()
                .status()
        }
    };
    assert_eq!(
        anonymous(format!("/Items/{early}/Images/Primary/0?tag={tag}")).await,
        StatusCode::OK
    );
    assert_eq!(
        anonymous(format!("/Items/{early}/Images/Primary?tag=0123")).await,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        anonymous(format!("/Items/{early}/Images/Primary")).await,
        StatusCode::UNAUTHORIZED
    );
    // A track shows its album's picture; an album without one has none.
    assert_eq!(
        c.send(
            Method::GET,
            &format!("/Items/{tagged}/Images/Primary"),
            None
        )
        .await
        .status(),
        StatusCode::OK
    );
    let late = c.id_of("IncludeItemTypes=MusicAlbum", "Late").await;
    assert_eq!(
        c.send(Method::GET, &format!("/Items/{late}/Images/Primary"), None)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );

    // Streams: the original with ranges and HEAD.
    let file = std::fs::read(f.media.path().join("Bea/Early (2001)/01 - Tagged.mp3")).unwrap();
    let ranged = send(
        &f.app,
        Method::GET,
        &format!("/Audio/{tagged}/universal?UserId={}&Container=opus,mp3,flac&MaxStreamingBitrate=320000", c.user),
        Some(&c.token),
        None,
        &[("range", "bytes=0-9")],
    )
    .await;
    assert_eq!(ranged.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(text_bytes(ranged).await, file[..10]);
    let head = c
        .send(
            Method::HEAD,
            &format!("/Audio/{tagged}/stream?static=true"),
            None,
        )
        .await;
    assert_eq!(head.status(), StatusCode::OK);
    assert_eq!(
        head.headers()[header::CONTENT_LENGTH],
        file.len().to_string().as_str()
    );
    // A token in the query works too (players that can't send headers).
    let whole = f
        .app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!(
                    "/Audio/{tagged}/stream.mp3?static=true&api_key={}",
                    c.token
                ))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(text_bytes(whole).await, file);
    // Downloads follow the server's and the library's switches.
    assert_eq!(
        c.send(Method::GET, &format!("/Items/{tagged}/Download"), None)
            .await
            .status(),
        StatusCode::FORBIDDEN
    );

    // Favorites: on, listed, off.
    let data = c
        .ask(
            Method::POST,
            &format!("/UserFavoriteItems/{tagged}"),
            None,
            StatusCode::OK,
        )
        .await;
    assert_eq!(data["IsFavorite"], true);
    let favorites = c
        .items("IncludeItemTypes=Audio&Recursive=true&Filters=IsFavorite")
        .await;
    assert_eq!(names(&favorites), ["Tagged"]);
    let data = c
        .ask(
            Method::DELETE,
            &format!("/Users/{}/FavoriteItems/{tagged}", c.user),
            None,
            StatusCode::OK,
        )
        .await;
    assert_eq!(data["IsFavorite"], false);
    // A whole album.
    c.ask(
        Method::POST,
        &format!("/UserFavoriteItems/{early}"),
        None,
        StatusCode::OK,
    )
    .await;
    assert_eq!(
        names(&c.items("IncludeItemTypes=MusicAlbum&IsFavorite=true").await),
        ["Early"]
    );

    // Playlists: made with two tracks, one taken out, another added.
    let made = c
        .ask(
            Method::POST,
            "/Playlists",
            Some(json!({ "Name": "Road", "Ids": [tagged, second], "UserId": c.user, "MediaType": "Audio" })),
            StatusCode::OK,
        )
        .await;
    let road = made["Id"].as_str().unwrap().to_owned();
    let entries = c
        .get(&format!("/Playlists/{road}/Items?UserId={}", c.user))
        .await;
    assert_eq!(
        names(entries["Items"].as_array().unwrap()),
        ["Tagged", "Second"]
    );
    let entry = entries["Items"][0]["PlaylistItemId"].as_str().unwrap();
    c.ask(
        Method::DELETE,
        &format!("/Playlists/{road}/Items?EntryIds={entry}"),
        None,
        StatusCode::NO_CONTENT,
    )
    .await;
    let last = c
        .id_of("IncludeItemTypes=Audio&Recursive=true", "Last")
        .await;
    c.ask(
        Method::POST,
        &format!("/Playlists/{road}/Items?ids={last}&userId={}", c.user),
        None,
        StatusCode::NO_CONTENT,
    )
    .await;
    assert_eq!(
        names(&c.items(&format!("ParentId={road}")).await),
        ["Second", "Last"]
    );
    let playlists = c.items("IncludeItemTypes=Playlist&Recursive=true").await;
    assert!(names(&playlists).contains(&"Road"), "{playlists:?}");
    assert_eq!(c.get(&format!("/Items/{road}")).await["ChildCount"], 2);

    // Plays: started, then stopped at the end, counts once; "played" counts too. The files are
    // probed as a real library's are (30 s each).
    sqlx::query(
        "UPDATE media_files SET probe = json_set(coalesce(probe, '{}'), '$.duration', 30.0)",
    )
    .execute(&f.state.db)
    .await
    .unwrap();
    let length = c.get(&format!("/Items/{last}")).await["RunTimeTicks"]
        .as_i64()
        .unwrap();
    assert_eq!(length, 300_000_000);
    c.ask(
        Method::POST,
        "/Sessions/Playing",
        Some(json!({ "ItemId": last, "PositionTicks": 0, "CanSeek": true })),
        StatusCode::NO_CONTENT,
    )
    .await;
    c.ask(
        Method::POST,
        "/Sessions/Playing/Progress",
        Some(json!({ "ItemId": last, "PositionTicks": length / 2 })),
        StatusCode::NO_CONTENT,
    )
    .await;
    c.ask(
        Method::POST,
        "/Sessions/Playing/Stopped",
        Some(json!({ "ItemId": last, "PositionTicks": length })),
        StatusCode::NO_CONTENT,
    )
    .await;
    let played = c.get(&format!("/Items/{last}")).await;
    assert_eq!(played["UserData"]["PlayCount"], 1, "{played}");
    assert_eq!(played["UserData"]["Played"], true);
    let data = c
        .ask(
            Method::POST,
            &format!("/UserPlayedItems/{second}"),
            None,
            StatusCode::OK,
        )
        .await;
    assert_eq!(data["PlayCount"], 1);

    // An instant mix from a track: tracks.
    let mix = c
        .get(&format!(
            "/Items/{tagged}/InstantMix?UserId={}&Limit=50",
            c.user
        ))
        .await;
    let mixed = mix["Items"].as_array().unwrap();
    assert!(!mixed.is_empty(), "{mix}");
    assert!(mixed.iter().all(|i| i["Type"] == "Audio"));

    // Lyrics: the synced .lrc beside the track; none for the other.
    let lyrics = c.get(&format!("/Audio/{tagged}/Lyrics")).await;
    assert_eq!(lyrics["Metadata"]["IsSynced"], true);
    assert_eq!(lyrics["Lyrics"][1]["Text"], "Hello");
    assert_eq!(lyrics["Lyrics"][1]["Start"], 15_000_000);
    assert_eq!(
        c.send(Method::GET, &format!("/Audio/{second}/Lyrics"), None)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );

    // What Lithium doesn't answer: an empty list where a list is expected, else 404.
    let next_up = c.get("/Shows/NextUp?Limit=5").await;
    assert_eq!(next_up["TotalRecordCount"], 0);
    assert_eq!(next_up["Items"], json!([]));
    assert_eq!(
        c.get(&format!("/Users/{}/Items/Resume", c.user)).await["Items"],
        json!([])
    );
    c.ask(
        Method::POST,
        "/Sessions/Capabilities/Full",
        Some(json!({})),
        StatusCode::NO_CONTENT,
    )
    .await;
    assert_eq!(
        c.send(Method::GET, "/Items/Counts/Bogus", None)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
    // Someone else's account isn't shown; music isn't deleted.
    let other = format!("{}{:016x}", &c.user[..16], 999);
    assert_eq!(
        c.send(Method::GET, &format!("/Users/{other}"), None)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        c.send(Method::DELETE, &format!("/Items/{tagged}"), None)
            .await
            .status(),
        StatusCode::FORBIDDEN
    );
    c.ask(
        Method::DELETE,
        &format!("/Items/{road}"),
        None,
        StatusCode::NO_CONTENT,
    )
    .await;

    // Sign out: the token stops working.
    c.ask(
        Method::POST,
        "/Sessions/Logout",
        None,
        StatusCode::NO_CONTENT,
    )
    .await;
    assert_eq!(
        c.send(Method::GET, "/Users/Me", None).await.status(),
        StatusCode::UNAUTHORIZED
    );
}

/// Records the fields of every span (the request log's `uri` among them).
#[derive(Clone, Default)]
struct Spans(Arc<Mutex<Vec<String>>>);

impl<S: tracing::Subscriber> tracing_subscriber::Layer<S> for Spans {
    fn on_new_span(
        &self,
        attrs: &tracing::span::Attributes<'_>,
        _: &tracing::span::Id,
        _: tracing_subscriber::layer::Context<'_, S>,
    ) {
        struct Visit<'a>(&'a mut String);
        impl tracing::field::Visit for Visit<'_> {
            fn record_debug(&mut self, field: &tracing::field::Field, value: &dyn std::fmt::Debug) {
                self.0.push_str(&format!(" {}={value:?}", field.name()));
            }
        }
        let mut line = String::new();
        attrs.record(&mut Visit(&mut line));
        self.0.lock().unwrap().push(line);
    }
}

#[tokio::test]
async fn one_password_for_both_apis_and_tokens_revoked() {
    use tracing_subscriber::layer::SubscriberExt;
    let spans = Spans::default();
    let _logs =
        tracing::subscriber::set_default(tracing_subscriber::registry().with(spans.clone()));
    let f = fixture().await;

    // The same password signs Subsonic and Jellyfin apps in.
    let ping = common::get(
        &f.app,
        &format!("/rest/ping?u=owner&p={}&f=json&v=1.16.1&c=t", f.password),
    )
    .await;
    assert_eq!(json(ping).await["subsonic-response"]["status"], "ok");
    let c = Client::new(&f.app, "owner", &f.password).await;

    // Every place apps put the token.
    for (name, value) in [
        ("x-emby-token", c.token.clone()),
        ("x-mediabrowser-token", c.token.clone()),
        (
            "x-emby-authorization",
            format!(r#"MediaBrowser Client="Manet", Token="{}""#, c.token),
        ),
    ] {
        let response = f
            .app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/UserViews")
                    .header(name, value)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK, "{name}");
    }
    let keyed = common::get(&f.app, &format!("/Users/Me?api_key={}", c.token)).await;
    assert_eq!(keyed.status(), StatusCode::OK);
    // The request log names the path, never the query that carries the token.
    let logged = spans.0.lock().unwrap().join("\n");
    assert!(logged.contains("/Users/Me"), "{logged}");
    assert!(!logged.contains(&c.token), "the token was logged");
    assert!(!logged.contains(&f.password), "the password was logged");

    // A new password signs every Jellyfin app out; the old one no longer signs in.
    let newer = make_password(&f.app, &f.owner).await;
    assert_eq!(
        c.send(Method::GET, "/Users/Me", None).await.status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        sign_in(&f.app, "owner", &f.password).await.status(),
        StatusCode::UNAUTHORIZED
    );
    let c = Client::new(&f.app, "owner", &newer).await;
    // Turned off: signed out, and no sign-in.
    let off = call(
        &f.app,
        Method::DELETE,
        "/api/v1/me/subsonic",
        Some(&f.owner),
        None,
    )
    .await;
    assert_eq!(off.status(), StatusCode::NO_CONTENT);
    assert_eq!(
        c.send(Method::GET, "/Users/Me", None).await.status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        sign_in(&f.app, "owner", &newer).await.status(),
        StatusCode::UNAUTHORIZED
    );

    // Ten failures in a row: even the right password waits; the web sign-in has its own count.
    let again = make_password(&f.app, &f.owner).await;
    for _ in 0..10 {
        sign_in(&f.app, "owner", "wrong").await;
    }
    assert_eq!(
        sign_in(&f.app, "owner", &again).await.status(),
        StatusCode::TOO_MANY_REQUESTS
    );
    common::login(&f.app, "owner", common::PASSWORD).await;
}

#[tokio::test]
async fn a_person_sees_only_their_libraries() {
    let f = fixture().await;
    let owner = Client::new(&f.app, "owner", &f.password).await;
    let tagged = owner
        .id_of("IncludeItemTypes=Audio&Recursive=true", "Tagged")
        .await;
    let early = owner.id_of("IncludeItemTypes=MusicAlbum", "Early").await;
    let (kim_id, kim) = create_user(&f.app, &f.owner, "kim", "user").await;
    let password = make_password(&f.app, &kim).await;
    let k = Client::new(&f.app, "kim", &password).await;
    assert_eq!(k.get("/UserViews").await["Items"], json!([]));
    assert!(
        k.items("IncludeItemTypes=Audio,MusicAlbum,MusicArtist&Recursive=true")
            .await
            .is_empty()
    );
    assert_eq!(k.get("/Artists").await["TotalRecordCount"], 0);
    assert_eq!(k.get("/MusicGenres").await["TotalRecordCount"], 0);
    for uri in [
        format!("/Items/{tagged}"),
        format!("/Audio/{tagged}/universal"),
        format!("/Items/{early}/Images/Primary"),
        format!("/Audio/{tagged}/Lyrics"),
        format!("/Items/{tagged}/InstantMix"),
    ] {
        assert_eq!(
            k.send(Method::GET, &uri, None).await.status(),
            StatusCode::NOT_FOUND,
            "{uri}"
        );
    }
    assert_eq!(
        k.send(Method::POST, &format!("/UserFavoriteItems/{tagged}"), None)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
    // Given the library, kim sees it.
    let access = call(
        &f.app,
        Method::PUT,
        &format!("/api/v1/libraries/{}/access", f.library),
        Some(&f.owner),
        Some(json!({ "user_ids": [kim_id] })),
    )
    .await;
    assert!(access.status().is_success(), "{}", access.status());
    assert_eq!(k.get("/UserViews").await["TotalRecordCount"], 1);
    assert_eq!(k.get(&format!("/Items/{tagged}")).await["Name"], "Tagged");
}

#[tokio::test]
async fn converts_when_the_app_cant_play_the_file() {
    let f = fixture().await;
    let flac = f.media.path().join("Cee/Loud/01 - Tone.flac");
    std::fs::create_dir_all(flac.parent().unwrap()).unwrap();
    let made = std::process::Command::new("ffmpeg")
        .args([
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=2",
        ])
        .args([
            "-metadata",
            "artist=Cee",
            "-metadata",
            "album=Loud",
            "-metadata",
            "title=Tone",
        ])
        .arg(&flac)
        .status()
        .is_ok_and(|s| s.success());
    if !made {
        eprintln!("ffmpeg missing: skipped");
        return;
    }
    f.state.scanner.scan(f.library).await.unwrap();
    let c = Client::new(&f.app, "owner", &f.password).await;
    let tone = c
        .id_of("IncludeItemTypes=Audio&Recursive=true", "Tone")
        .await;
    let item = c.get(&format!("/Items/{tone}")).await;
    assert_eq!(item["MediaSources"][0]["Container"], "flac");
    // An app that takes only MP3: converted.
    let response = c
        .send(
            Method::GET,
            &format!("/Audio/{tone}/universal?Container=mp3&TranscodingContainer=mp3&AudioCodec=mp3&MaxStreamingBitrate=128000"),
            None,
        )
        .await;
    assert_eq!(response.status(), StatusCode::OK);
    let content_type = response.headers()[header::CONTENT_TYPE]
        .to_str()
        .unwrap()
        .to_owned();
    assert!(
        ["audio/mpeg", "audio/aac"].contains(&content_type.as_str()),
        "{content_type}"
    );
    let bytes = text_bytes(response).await;
    assert!(bytes.len() > 1000, "{} bytes", bytes.len());
    assert_ne!(bytes, std::fs::read(&flac).unwrap());
    // An app that takes FLAC: the original.
    let original = c
        .send(
            Method::GET,
            &format!("/Audio/{tone}/universal?Container=mp3,flac"),
            None,
        )
        .await;
    assert_eq!(text_bytes(original).await, std::fs::read(&flac).unwrap());
}
