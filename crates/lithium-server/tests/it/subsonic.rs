//! The Subsonic API (`/rest`): sign-in with the app password, envelopes, browsing, access,
//! search, lists, stars, ratings, plays, playlists, the play queue and media.

use crate::common;

use std::path::Path;

use axum::Router;
use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use common::{call, create_library, create_user, json, setup_owner, text, text_bytes};
use lithium_server::{AppState, build_router};
use serde_json::Value;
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
    let body = json(response).await;
    assert_eq!(body["enabled"], true);
    body["password"].as_str().unwrap().to_owned()
}

async fn get_raw(app: &Router, uri: &str) -> axum::http::Response<Body> {
    app.clone()
        .oneshot(Request::builder().uri(uri).body(Body::empty()).unwrap())
        .await
        .unwrap()
}

impl Fixture {
    /// `method` as `user` (with the owner's app password unless `query` has its own), in JSON:
    /// the `subsonic-response`.
    async fn rest(&self, method: &str, query: &str) -> Value {
        let keys: Vec<&str> = query
            .split('&')
            .filter_map(|p| p.split('=').next())
            .collect();
        let auth = if keys.iter().any(|k| *k == "p" || *k == "t") {
            String::new()
        } else {
            format!("&p={}", self.password)
        };
        let user = if keys.contains(&"u") { "" } else { "&u=owner" };
        let uri = format!("/rest/{method}.view?v=1.16.1&c=test&f=json{user}{auth}&{query}");
        let response = get_raw(&self.app, &uri).await;
        assert_eq!(response.status(), StatusCode::OK, "{uri}");
        json(response).await["subsonic-response"].clone()
    }

    async fn ok(&self, method: &str, query: &str) -> Value {
        let body = self.rest(method, query).await;
        assert_eq!(body["status"], "ok", "{method}?{query}: {body}");
        body
    }

    async fn code(&self, method: &str, query: &str) -> i64 {
        let body = self.rest(method, query).await;
        assert_eq!(body["status"], "failed", "{method}?{query}: {body}");
        body["error"]["code"].as_i64().unwrap()
    }

    async fn song_id(&self, title: &str) -> String {
        let found = self
            .ok(
                "search3",
                &format!("query={title}&artistCount=0&albumCount=0"),
            )
            .await;
        found["searchResult3"]["song"][0]["id"]
            .as_str()
            .unwrap()
            .to_owned()
    }

    async fn album_id(&self, name: &str) -> String {
        let found = self
            .ok(
                "search3",
                &format!("query={name}&artistCount=0&songCount=0"),
            )
            .await;
        found["searchResult3"]["album"][0]["id"]
            .as_str()
            .unwrap()
            .to_owned()
    }
}

fn md5_hex(text: &str) -> String {
    use md5::{Digest, Md5};
    Md5::digest(text.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

#[tokio::test]
async fn sign_in_with_the_app_password_only() {
    let f = fixture().await;
    let salt = "c19b2d";
    let token = md5_hex(&format!("{}{salt}", f.password));
    f.ok("ping", &format!("t={token}&s={salt}")).await;
    f.ok("ping", &format!("p={}", f.password)).await;
    let hex: String = f.password.bytes().map(|b| format!("{b:02x}")).collect();
    f.ok("ping", &format!("p=enc:{hex}")).await;
    // Wrong, the account password, or no u: refused.
    assert_eq!(f.code("ping", "p=wrong").await, 40);
    assert_eq!(
        f.code("ping", &format!("t={}&s={salt}", md5_hex("nope")))
            .await,
        40
    );
    assert_eq!(f.code("ping", "p=correct+horse+battery").await, 40);
    assert_eq!(f.code("ping", "u=&p=x").await, 10);
    assert_eq!(f.code("ping", "t=abc").await, 10);
    // The extensions are public.
    let response = get_raw(&f.app, "/rest/getOpenSubsonicExtensions?f=json").await;
    let body = json(response).await;
    assert_eq!(
        body["subsonic-response"]["openSubsonicExtensions"][0]["name"],
        "formPost"
    );

    // Someone without an app password, then a password turned off: 40.
    let (_, kim) = create_user(&f.app, &f.owner, "kim", "user").await;
    assert_eq!(f.code("ping", "u=kim&p=correct+horse+battery").await, 40);
    let kim_password = make_password(&f.app, &kim).await;
    f.ok("ping", &format!("u=kim&p={kim_password}")).await;
    let state =
        json(call(&f.app, Method::GET, "/api/v1/me/subsonic", Some(&kim), None).await).await;
    assert_eq!(state["enabled"], true);
    assert_eq!(state["username"], "kim");
    assert!(state["last_used_at"].is_string(), "{state}");
    // A new one replaces the old one.
    let newer = make_password(&f.app, &kim).await;
    assert_eq!(f.code("ping", &format!("u=kim&p={kim_password}")).await, 40);
    f.ok("ping", &format!("u=kim&p={newer}")).await;
    let off = call(
        &f.app,
        Method::DELETE,
        "/api/v1/me/subsonic",
        Some(&kim),
        None,
    )
    .await;
    assert_eq!(off.status(), StatusCode::NO_CONTENT);
    assert_eq!(f.code("ping", &format!("u=kim&p={newer}")).await, 40);
    let state =
        json(call(&f.app, Method::GET, "/api/v1/me/subsonic", Some(&kim), None).await).await;
    assert_eq!(state["enabled"], false);

    // Ten failures in a row: even the right password waits.
    for _ in 0..10 {
        assert_eq!(f.code("ping", "p=wrong").await, 40);
    }
    let body = f.rest("ping", "").await;
    assert_eq!(body["error"]["code"], 40);
    assert!(
        body["error"]["message"]
            .as_str()
            .unwrap()
            .contains("Too many"),
        "{body}"
    );
    // The web sign-in has its own count.
    common::login(&f.app, "owner", common::PASSWORD).await;
}

#[tokio::test]
async fn xml_json_errors_and_form_posts() {
    let f = fixture().await;
    let response = get_raw(
        &f.app,
        &format!("/rest/ping.view?u=owner&p={}&v=1.16.1&c=t", f.password),
    )
    .await;
    assert_eq!(
        response.headers()[header::CONTENT_TYPE],
        "text/xml; charset=utf-8"
    );
    let xml = text(response).await;
    assert!(
        xml.contains(r#"<subsonic-response xmlns="http://subsonic.org/restapi""#),
        "{xml}"
    );
    assert!(
        xml.contains(r#"status="ok""#) && xml.contains(r#"version="1.16.1""#),
        "{xml}"
    );
    assert!(
        xml.contains(r#"type="lithium""#) && xml.contains(r#"openSubsonic="true""#),
        "{xml}"
    );

    let response = get_raw(
        &f.app,
        &format!("/rest/getAlbum?u=owner&p={}&id=999999", f.password),
    )
    .await;
    let xml = text(response).await;
    assert!(
        xml.contains(r#"status="failed""#) && xml.contains(r#"<error code="70""#),
        "{xml}"
    );
    let response = get_raw(
        &f.app,
        &format!("/rest/getMusicFolders?u=owner&p={}", f.password),
    )
    .await;
    let xml = text(response).await;
    assert!(xml.contains(r#"<musicFolders><musicFolder id=""#), "{xml}");

    let ping = f.ok("ping", "").await;
    assert_eq!(ping["version"], "1.16.1");
    assert_eq!(ping["openSubsonic"], true);
    assert_eq!(f.code("getPodcasts", "").await, 0);
    assert_eq!(f.code("getAlbum", "").await, 10);
    assert_eq!(f.code("getAlbum", "id=nope").await, 70);

    // OpenSubsonic formPost: the parameters in the body.
    let request = Request::builder()
        .method(Method::POST)
        .uri("/rest/getMusicFolders.view")
        .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
        .body(Body::from(format!(
            "u=owner&p={}&f=json&v=1.16.1&c=t",
            f.password
        )))
        .unwrap();
    let body = json(f.app.clone().oneshot(request).await.unwrap()).await;
    assert_eq!(body["subsonic-response"]["status"], "ok", "{body}");
}

#[tokio::test]
async fn browsing_artists_albums_and_songs() {
    let f = fixture().await;
    let folders = f.ok("getMusicFolders", "").await;
    assert_eq!(folders["musicFolders"]["musicFolder"][0]["id"], f.library);
    assert_eq!(
        folders["musicFolders"]["musicFolder"][0]["name"],
        "My music"
    );

    let artists = f.ok("getArtists", "").await;
    let index = &artists["artists"]["index"];
    assert_eq!(index[0]["name"], "B");
    assert_eq!(index[1]["name"], "Z", "The Zed files under Z: {index}");
    let bea = &index[0]["artist"][0];
    assert_eq!(bea["name"], "Bea");
    assert_eq!(bea["albumCount"], 1);
    assert!(bea["id"].is_string());
    let indexes = f.ok("getIndexes", "").await;
    assert_eq!(indexes["indexes"]["index"][0]["artist"][0]["name"], "Bea");
    assert!(indexes["indexes"]["lastModified"].is_i64());

    let bea_id = bea["id"].as_str().unwrap();
    let artist = f.ok("getArtist", &format!("id={bea_id}")).await;
    let album = &artist["artist"]["album"][0];
    assert_eq!(album["name"], "Early");
    assert_eq!(album["artist"], "Bea");
    assert_eq!(album["artistId"], bea_id);
    assert_eq!(album["songCount"], 2);
    assert_eq!(album["year"], 2001);
    assert_eq!(album["genre"], "Pop");
    assert_eq!(album["genres"][0]["name"], "Pop");
    let album_id = album["id"].as_str().unwrap();
    assert_eq!(album["coverArt"], album_id, "its own cover");
    assert_eq!(
        artist["artist"]["coverArt"], album_id,
        "an artist shows its album's cover"
    );

    let album = f.ok("getAlbum", &format!("id={album_id}")).await;
    let songs = album["album"]["song"].as_array().unwrap();
    assert_eq!(songs.len(), 2);
    let tagged = &songs[0];
    assert_eq!(tagged["title"], "Tagged");
    assert_eq!(tagged["track"], 1);
    assert_eq!(tagged["isDir"], false);
    assert_eq!(tagged["album"], "Early");
    assert_eq!(tagged["artist"], "Bea");
    assert_eq!(tagged["albumId"], album_id);
    assert_eq!(tagged["parent"], album_id);
    assert_eq!(tagged["artistId"], bea_id);
    assert_eq!(tagged["suffix"], "mp3");
    assert_eq!(tagged["contentType"], "audio/mpeg");
    assert_eq!(tagged["type"], "music");
    assert_eq!(tagged["mediaType"], "song");
    assert_eq!(tagged["coverArt"], album_id);
    assert_eq!(tagged["path"], "Bea/Early/01 - Tagged.mp3");
    assert!(tagged["size"].as_i64().unwrap() > 0);
    assert_eq!(songs[1]["title"], "Second");

    let song = f
        .ok("getSong", &format!("id={}", tagged["id"].as_str().unwrap()))
        .await;
    assert_eq!(song["song"]["title"], "Tagged");

    let dir = f.ok("getMusicDirectory", &format!("id={bea_id}")).await;
    assert_eq!(dir["directory"]["name"], "Bea");
    assert_eq!(dir["directory"]["child"][0]["isDir"], true);
    assert_eq!(dir["directory"]["child"][0]["title"], "Early");
    let dir = f.ok("getMusicDirectory", &format!("id={album_id}")).await;
    assert_eq!(dir["directory"]["parent"], bea_id);
    assert_eq!(dir["directory"]["child"].as_array().unwrap().len(), 2);

    let genres = f.ok("getGenres", "").await;
    let pop = genres["genres"]["genre"]
        .as_array()
        .unwrap()
        .iter()
        .find(|g| g["value"] == "Pop")
        .unwrap()
        .clone();
    assert_eq!(
        (pop["songCount"].as_i64(), pop["albumCount"].as_i64()),
        (Some(2), Some(1))
    );
    let by_genre = f.ok("getSongsByGenre", "genre=pop").await;
    assert_eq!(
        by_genre["songsByGenre"]["song"].as_array().unwrap().len(),
        2
    );
    let random = f.ok("getRandomSongs", "size=2").await;
    assert_eq!(random["randomSongs"]["song"].as_array().unwrap().len(), 2);
    let scan = f.ok("getScanStatus", "").await;
    assert_eq!(scan["scanStatus"]["count"], 3);
    let info = f.ok("getArtistInfo2", &format!("id={bea_id}")).await;
    assert!(info["artistInfo2"].is_object());
}

#[tokio::test]
async fn a_person_sees_only_their_libraries() {
    let f = fixture().await;
    let (_, kim) = create_user(&f.app, &f.owner, "kim", "user").await;
    let password = make_password(&f.app, &kim).await;
    let auth = format!("u=kim&p={password}");
    let album = f.album_id("Early").await;
    let song = f.song_id("Tagged").await;
    let artists = f.ok("getArtists", &auth).await;
    assert_eq!(artists["artists"]["index"], serde_json::json!([]));
    let folders = f.ok("getMusicFolders", &auth).await;
    assert_eq!(
        folders["musicFolders"]["musicFolder"],
        serde_json::json!([])
    );
    let found = f.ok("search3", &format!("{auth}&query=")).await;
    assert_eq!(found["searchResult3"]["song"], serde_json::json!([]));
    assert_eq!(f.code("getAlbum", &format!("{auth}&id={album}")).await, 70);
    assert_eq!(f.code("getSong", &format!("{auth}&id={song}")).await, 70);
    assert_eq!(f.code("stream", &format!("{auth}&id={song}")).await, 70);
    assert_eq!(
        f.code("getCoverArt", &format!("{auth}&id={album}")).await,
        70
    );
    assert_eq!(f.code("star", &format!("{auth}&id={song}")).await, 70);
    assert_eq!(
        f.code("getUser", &format!("{auth}&username=owner")).await,
        50
    );
    let user = f.ok("getUser", &format!("{auth}&username=kim")).await;
    assert_eq!(user["user"]["adminRole"], false);
    assert_eq!(user["user"]["streamRole"], true);
}

#[tokio::test]
async fn search_pages_through_everything() {
    let f = fixture().await;
    let all = f.ok("search3", "query=%22%22&songCount=500").await;
    let titles: Vec<&str> = all["searchResult3"]["song"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["title"].as_str().unwrap())
        .collect();
    assert_eq!(titles, ["Last", "Second", "Tagged"]);
    assert_eq!(all["searchResult3"]["artist"].as_array().unwrap().len(), 2);
    assert_eq!(all["searchResult3"]["album"].as_array().unwrap().len(), 2);
    let page = f
        .ok(
            "search3",
            "query=&songCount=1&songOffset=1&artistCount=0&albumCount=0",
        )
        .await;
    assert_eq!(page["searchResult3"]["song"][0]["title"], "Second");
    assert_eq!(page["searchResult3"]["artist"], serde_json::json!([]));
    // By title, album or artist; search2 gives folders.
    let found = f.ok("search3", "query=sec").await;
    assert_eq!(found["searchResult3"]["song"][0]["title"], "Second");
    let found = f.ok("search3", "query=bea").await;
    assert_eq!(found["searchResult3"]["song"].as_array().unwrap().len(), 2);
    assert_eq!(found["searchResult3"]["album"][0]["name"], "Early");
    let found = f.ok("search2", "query=early").await;
    assert_eq!(found["searchResult2"]["album"][0]["isDir"], true);
}

#[tokio::test]
async fn album_lists_stars_ratings_and_plays() {
    let f = fixture().await;
    let newest = f.ok("getAlbumList2", "type=newest").await;
    assert_eq!(newest["albumList2"]["album"].as_array().unwrap().len(), 2);
    let random = f.ok("getAlbumList2", "type=random&size=1").await;
    assert_eq!(random["albumList2"]["album"].as_array().unwrap().len(), 1);
    let names = f.ok("getAlbumList2", "type=alphabeticalByName").await;
    assert_eq!(names["albumList2"]["album"][0]["name"], "Early");
    let pop = f.ok("getAlbumList2", "type=byGenre&genre=Rock").await;
    assert_eq!(pop["albumList2"]["album"][0]["name"], "Late");
    let old = f
        .ok("getAlbumList", "type=byYear&fromYear=2000&toYear=2002")
        .await;
    assert_eq!(old["albumList"]["album"][0]["title"], "Early");
    assert_eq!(f.code("getAlbumList2", "").await, 10);
    assert_eq!(f.code("getAlbumList2", "type=byYear").await, 10);

    // Plays.
    let frequent = f.ok("getAlbumList2", "type=frequent").await;
    assert_eq!(frequent["albumList2"]["album"], serde_json::json!([]));
    let last = f.song_id("Last").await;
    f.ok("scrobble", &format!("id={last}&submission=false"))
        .await;
    assert_eq!(
        f.ok("getSong", &format!("id={last}")).await["song"]["playCount"],
        0
    );
    f.ok("scrobble", &format!("id={last}")).await;
    let song = f.ok("getSong", &format!("id={last}")).await;
    assert_eq!(song["song"]["playCount"], 1);
    assert!(song["song"]["played"].is_string());
    let frequent = f.ok("getAlbumList2", "type=frequent").await;
    assert_eq!(frequent["albumList2"]["album"][0]["name"], "Late");
    let recent = f.ok("getAlbumList2", "type=recent").await;
    assert_eq!(recent["albumList2"]["album"][0]["playCount"], 1);

    // Stars are the person's Favorites.
    let tagged = f.song_id("Tagged").await;
    f.ok("star", &format!("id={tagged}")).await;
    let starred = f.ok("getStarred2", "").await;
    assert_eq!(starred["starred2"]["song"][0]["id"], tagged);
    assert!(starred["starred2"]["song"][0]["starred"].is_string());
    assert_eq!(starred["starred2"]["album"], serde_json::json!([]));
    let favorites = json(
        call(
            &f.app,
            Method::GET,
            "/api/v1/playlists/builtin/favorites",
            Some(&f.owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(favorites["entries"].as_array().unwrap().len(), 1);
    let early = f.album_id("Early").await;
    f.ok("star", &format!("albumId={early}")).await;
    let starred = f.ok("getStarred2", "").await;
    assert_eq!(starred["starred2"]["album"][0]["id"], early);
    assert_eq!(starred["starred2"]["song"].as_array().unwrap().len(), 2);
    let listed = f.ok("getAlbumList2", "type=starred").await;
    assert_eq!(listed["albumList2"]["album"][0]["id"], early);
    f.ok("unstar", &format!("albumId={early}")).await;
    let starred = f.ok("getStarred", "").await;
    assert_eq!(starred["starred"]["song"], serde_json::json!([]));
    assert_eq!(f.code("star", "").await, 10);

    // Ratings: 1–5, 0 removes.
    f.ok("setRating", &format!("id={tagged}&rating=4")).await;
    assert_eq!(
        f.ok("getSong", &format!("id={tagged}")).await["song"]["userRating"],
        4
    );
    f.ok("setRating", &format!("id={early}&rating=5")).await;
    let highest = f.ok("getAlbumList2", "type=highest").await;
    assert_eq!(highest["albumList2"]["album"][0]["userRating"], 5);
    f.ok("setRating", &format!("id={tagged}&rating=0")).await;
    assert!(f.ok("getSong", &format!("id={tagged}")).await["song"]["userRating"].is_null());
    assert_eq!(
        f.code("setRating", &format!("id={tagged}&rating=6")).await,
        0
    );
}

#[tokio::test]
async fn playlists_and_the_play_queue() {
    let f = fixture().await;
    let (tagged, second, last) = (
        f.song_id("Tagged").await,
        f.song_id("Second").await,
        f.song_id("Last").await,
    );
    let made = f
        .ok(
            "createPlaylist",
            &format!("name=Road+trip&songId={tagged}&songId={second}"),
        )
        .await;
    let playlist = &made["playlist"];
    assert_eq!(playlist["name"], "Road trip");
    assert_eq!(playlist["owner"], "owner");
    assert_eq!(playlist["songCount"], 2);
    assert_eq!(playlist["readonly"], false);
    assert_eq!(playlist["entry"][1]["id"], second);
    let id = playlist["id"].as_str().unwrap().to_owned();

    let listed = f.ok("getPlaylists", "").await;
    let road = listed["playlists"]["playlist"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["id"] == id.as_str())
        .unwrap()
        .clone();
    assert_eq!(road["songCount"], 2);
    assert!(road.get("entry").is_none());

    f.ok(
        "updatePlaylist",
        &format!(
            "playlistId={id}&name=Roads&comment=Summer&songIndexToRemove=0&songIdToAdd={last}"
        ),
    )
    .await;
    let read = f.ok("getPlaylist", &format!("id={id}")).await;
    assert_eq!(read["playlist"]["name"], "Roads");
    assert_eq!(read["playlist"]["comment"], "Summer");
    let entries: Vec<&str> = read["playlist"]["entry"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["id"].as_str().unwrap())
        .collect();
    assert_eq!(entries, [second.as_str(), last.as_str()]);
    // Replaced by createPlaylist with its id.
    let replaced = f
        .ok(
            "createPlaylist",
            &format!("playlistId={id}&songId={tagged}"),
        )
        .await;
    assert_eq!(replaced["playlist"]["songCount"], 1);
    f.ok("deletePlaylist", &format!("id={id}")).await;
    assert_eq!(f.code("getPlaylist", &format!("id={id}")).await, 70);

    // Someone else's playlist is not theirs to change.
    let (_, kim) = create_user(&f.app, &f.owner, "kim", "user").await;
    let kim_password = make_password(&f.app, &kim).await;
    let mine = f.ok("createPlaylist", "name=Mine").await["playlist"]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    assert_eq!(
        f.code(
            "deletePlaylist",
            &format!("u=kim&p={kim_password}&id={mine}")
        )
        .await,
        70
    );

    // The play queue.
    let empty = f.ok("getPlayQueue", "").await;
    assert!(empty.get("playQueue").is_none());
    f.ok(
        "savePlayQueue",
        &format!("id={second}&id={last}&current={last}&position=12345"),
    )
    .await;
    let queue = f.ok("getPlayQueue", "").await;
    let queue = &queue["playQueue"];
    assert_eq!(queue["current"], last);
    assert_eq!(queue["position"], 12345);
    assert_eq!(queue["changedBy"], "test", "the client that saved it");
    assert_eq!(queue["username"], "owner");
    assert_eq!(queue["entry"][0]["id"], second);
    assert_eq!(queue["entry"][1]["id"], last);
    f.ok("savePlayQueue", "").await;
    assert!(f.ok("getPlayQueue", "").await.get("playQueue").is_none());
}

#[tokio::test]
async fn streams_covers_and_lyrics() {
    let f = fixture().await;
    let tagged = f.song_id("Tagged").await;
    let auth = format!("u=owner&p={}", f.password);

    // The original file, with ranges.
    let request = Request::builder()
        .uri(format!("/rest/stream.view?{auth}&id={tagged}"))
        .header(header::RANGE, "bytes=0-9")
        .body(Body::empty())
        .unwrap();
    let response = f.app.clone().oneshot(request).await.unwrap();
    assert_eq!(response.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(text_bytes(response).await.len(), 10);
    let file = std::fs::read(f.media.path().join("Bea/Early (2001)/01 - Tagged.mp3")).unwrap();
    let whole = get_raw(
        &f.app,
        &format!("/rest/stream?{auth}&id={tagged}&format=raw"),
    )
    .await;
    assert_eq!(text_bytes(whole).await, file);

    // Downloads follow the server's and the library's switches.
    assert_eq!(f.code("download", &format!("id={tagged}")).await, 50);

    // Covers: the album's picture, resized; a drawn cover is no cover.
    let album = f.album_id("Early").await;
    let cover = get_raw(
        &f.app,
        &format!("/rest/getCoverArt?{auth}&id={album}&size=48"),
    )
    .await;
    assert_eq!(cover.status(), StatusCode::OK);
    assert_eq!(cover.headers()[header::CONTENT_TYPE], "image/jpeg");
    let late = f.album_id("Late").await;
    assert_eq!(f.code("getCoverArt", &format!("id={late}")).await, 70);
    let song = f
        .ok("getSong", &format!("id={}", f.song_id("Last").await))
        .await;
    assert!(song["song"].get("coverArt").is_none(), "{song}");

    // Lyrics: synced from the .lrc beside the song.
    let lyrics = f.ok("getLyricsBySongId", &format!("id={tagged}")).await;
    let structured = &lyrics["lyricsList"]["structuredLyrics"][0];
    assert_eq!(structured["synced"], true);
    assert_eq!(structured["displayTitle"], "Tagged");
    assert_eq!(structured["line"][1]["start"], 1500);
    assert_eq!(structured["line"][1]["value"], "Hello");
    let second = f.song_id("Second").await;
    let none = f.ok("getLyricsBySongId", &format!("id={second}")).await;
    assert_eq!(
        none["lyricsList"]["structuredLyrics"],
        serde_json::json!([])
    );
    let plain = f.ok("getLyrics", "artist=bea&title=tagged").await;
    assert_eq!(plain["lyrics"]["value"], "Intro\nHello");
}

#[tokio::test]
async fn converts_to_mp3() {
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
    let tone = f.song_id("Tone").await;
    let response = get_raw(
        &f.app,
        &format!(
            "/rest/stream?u=owner&p={}&id={tone}&format=mp3&maxBitRate=128",
            f.password
        ),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()[header::CONTENT_TYPE], "audio/mpeg");
    let bytes = text_bytes(response).await;
    assert!(bytes.len() > 1000, "{} bytes", bytes.len());
    // An MPEG audio frame sync, or an ID3 tag first.
    assert!(bytes.starts_with(b"ID3") || (bytes[0] == 0xFF && bytes[1] & 0xE0 == 0xE0));
    // No format asked: the FLAC as it is.
    let original = get_raw(
        &f.app,
        &format!("/rest/stream?u=owner&p={}&id={tone}", f.password),
    )
    .await;
    assert_eq!(text_bytes(original).await, std::fs::read(&flac).unwrap());
}
