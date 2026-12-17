//! Sites added from definitions: the definitions source and its catalog, adding a site with its
//! settings, searching (HTML and JSON), sign-in and its expiry, and download pages. Everything is
//! served by a local mock: synthetic definitions (tests/fixtures/cardigann) and synthetic sites.

use crate::common;

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::Router;
use axum::extract::{Form, Query, State};
use axum::http::{HeaderMap, Method, StatusCode, header};
use axum::response::{Html, IntoResponse, Redirect, Response};
use axum::routing::get;
use common::{call, create_user, json, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json};

const HTML_SITE: &str = include_str!("../fixtures/cardigann/html-site.yml");
const JSON_SITE: &str = include_str!("../fixtures/cardigann/json-site.yml");
const SIGNIN_SITE: &str = include_str!("../fixtures/cardigann/signin-site.yml");

#[derive(Default)]
struct Mock {
    /// Definition files served: name → (sha, text).
    files: Mutex<HashMap<String, (String, String)>>,
    /// How many definition files were downloaded.
    downloads: AtomicUsize,
    /// The valid session id; bumping it signs everyone out.
    session: AtomicUsize,
    logins: AtomicUsize,
    searches: Mutex<Vec<HashMap<String, String>>>,
    /// When each HTML search came.
    asked: Mutex<Vec<Instant>>,
    /// The HTML site answers 429 to searches.
    limited: AtomicBool,
}

type Shared = Arc<Mock>;

fn signed_in(mock: &Mock, headers: &HeaderMap) -> bool {
    let want = format!("sid={}", mock.session.load(Ordering::SeqCst));
    headers
        .get(header::COOKIE)
        .and_then(|c| c.to_str().ok())
        .is_some_and(|c| c.split(';').any(|p| p.trim() == want))
}

const LOGIN_PAGE: &str = r#"<html><form id="login" action="login.php" method="post">
  <input type="hidden" name="token" value="t1"><input name="user"><input type="password" name="pass">
  <input type="submit" value="Sign in"></form></html>"#;

async fn serve(mock: Shared) -> String {
    async fn listing(State((mock, base)): State<(Shared, String)>) -> Response {
        let files = mock.files.lock().unwrap();
        let list: Vec<Value> = files
            .iter()
            .map(|(name, (sha, _))| json!({ "name": name, "sha": sha, "download_url": format!("{base}/defs/{name}") }))
            .chain([json!({ "name": "README.md", "sha": "r", "download_url": format!("{base}/defs/README.md") })])
            .collect();
        axum::Json(list).into_response()
    }
    async fn file(
        State((mock, _)): State<(Shared, String)>,
        axum::extract::Path(name): axum::extract::Path<String>,
    ) -> Response {
        mock.downloads.fetch_add(1, Ordering::SeqCst);
        match mock.files.lock().unwrap().get(&name) {
            Some((_, text)) => text.clone().into_response(),
            None => StatusCode::NOT_FOUND.into_response(),
        }
    }
    async fn html_search(
        State((mock, _)): State<(Shared, String)>,
        Query(q): Query<HashMap<String, String>>,
    ) -> Response {
        mock.searches.lock().unwrap().push(q);
        mock.asked.lock().unwrap().push(Instant::now());
        if mock.limited.load(Ordering::SeqCst) {
            return StatusCode::TOO_MANY_REQUESTS.into_response();
        }
        Html(
            r#"<table class="results"><tr><th>Name</th></tr>
            <tr><td><a href="/browse?cat=2">HD</a></td><td><a class="title" href="/t/1">The.Matrix.1999.1080p.BluRay.x264-GRP</a></td>
              <td><a href="magnet:?xt=urn:btih:AAA111&amp;dn=m">m</a></td><td class="size">8 GB</td>
              <td class="seeders">40</td><td class="leechers">2</td><td class="added">2024-03-05 07:08</td></tr></table>"#,
        )
        .into_response()
    }
    async fn json_search(Query(_q): Query<HashMap<String, String>>) -> axum::Json<Value> {
        axum::Json(json!([
            {"id": "7", "name": "The.Matrix.1999.1080p.BluRay.x264-GRP", "info_hash": "AAA111", "category": "207", "added": "1700000000", "size": "8000", "seeders": "90", "leechers": "1", "username": "up"},
            {"id": "8", "name": "The.Matrix.1999.2160p.WEB-DL.HEVC-GRP", "info_hash": "BBB222", "category": "207", "added": "1700000000", "size": "9000", "seeders": "12", "leechers": "1", "username": "other"},
        ]))
    }
    async fn login_page() -> Html<&'static str> {
        Html(LOGIN_PAGE)
    }
    async fn login(
        State((mock, _)): State<(Shared, String)>,
        Form(f): Form<HashMap<String, String>>,
    ) -> Response {
        mock.logins.fetch_add(1, Ordering::SeqCst);
        let ok = f.get("user").map(String::as_str) == Some("alex")
            && f.get("pass").map(String::as_str) == Some("pw")
            && f.get("token").map(String::as_str) == Some("t1");
        if !ok {
            return Html(format!(
                r#"<div class="error">Wrong password</div>{LOGIN_PAGE}"#
            ))
            .into_response();
        }
        let sid = mock.session.load(Ordering::SeqCst);
        (
            [(header::SET_COOKIE, format!("sid={sid}; Path=/; HttpOnly"))],
            Redirect::to("/index.php"),
        )
            .into_response()
    }
    async fn index(
        State((mock, _)): State<(Shared, String)>,
        headers: HeaderMap,
    ) -> Html<&'static str> {
        Html(if signed_in(&mock, &headers) {
            r#"<a href="logout.php">Sign out</a>"#
        } else {
            r#"<a href="login.php">Sign in</a>"#
        })
    }
    async fn browse(
        State((mock, _)): State<(Shared, String)>,
        headers: HeaderMap,
    ) -> Html<&'static str> {
        if !signed_in(&mock, &headers) {
            return Html(LOGIN_PAGE);
        }
        Html(
            r#"<div class="torrent"><h3><a class="details" href="/torrent.php?id=1">Private.Film.2020.1080p.WEB-DL-GRP</a></h3>
            <span class="size">2 GB</span><span class="seed">7</span></div>"#,
        )
    }
    async fn torrent(
        State((mock, _)): State<(Shared, String)>,
        headers: HeaderMap,
    ) -> Html<&'static str> {
        if !signed_in(&mock, &headers) {
            return Html(LOGIN_PAGE);
        }
        Html(r#"<a href="magnet:?xt=urn:btih:ccc333&amp;dn=private">Magnet</a>"#)
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let state = (mock, base.clone());
    let app = Router::new()
        .route("/defs/", get(listing))
        .route("/defs/{name}", get(file))
        .route("/search.php", get(html_search))
        .route("/q.php", get(json_search))
        .route("/top.json", get(json_search))
        .route("/login.php", get(login_page).post(login))
        .route("/index.php", get(index))
        .route("/browse.php", get(browse))
        .route("/torrent.php", get(torrent))
        .with_state(state);
    tokio::spawn(axum::serve(listener, app).into_future());
    base
}

fn put_files(mock: &Mock, files: &[(&str, &str, &str)]) {
    let mut served = mock.files.lock().unwrap();
    served.clear();
    for (name, sha, text) in files {
        served.insert((*name).to_owned(), ((*sha).to_owned(), (*text).to_owned()));
    }
}

fn captcha_site() -> String {
    SIGNIN_SITE.replace("id: examplesignin", "id: examplecaptcha").replace("name: Example Sign-in", "name: Example Captcha").replacen(
        "  method: form\n",
        "  method: form\n  captcha:\n    type: image\n    selector: img.captcha\n    input: captcha\n",
        1,
    )
}

async fn sources(app: &Router, owner: &str) -> Value {
    json(call(app, Method::GET, SOURCES, Some(owner), None).await).await
}

const SOURCES: &str = "/api/v1/indexers/sources";

/// Adds a source and waits for its refresh.
async fn add_source(app: &Router, owner: &str, url: &str) -> Value {
    let body = Some(json!({ "url": url }));
    let r = call(app, Method::POST, SOURCES, Some(owner), body).await;
    assert_eq!(r.status(), StatusCode::CREATED);
    let id = json(r).await["id"].clone();
    let all = refreshed(app, owner).await;
    let added = all.as_array().unwrap().iter().find(|s| s["id"] == id);
    added.unwrap().clone()
}

/// The sources, once none is being read.
async fn refreshed(app: &Router, owner: &str) -> Value {
    for _ in 0..100 {
        let s = sources(app, owner).await;
        if s["refreshing"] == false {
            return s["sources"].clone();
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    panic!("the catalog never refreshed");
}

async fn catalog(app: &Router, owner: &str) -> Value {
    json(
        call(
            app,
            Method::GET,
            "/api/v1/indexers/catalog",
            Some(owner),
            None,
        )
        .await,
    )
    .await
}

async fn add_site(app: &Router, owner: &str, id: &str, settings: Value) -> (StatusCode, Value) {
    let r = call(
        app,
        Method::POST,
        "/api/v1/indexers",
        Some(owner),
        Some(json!({ "kind": "cardigann", "definition_id": id, "settings": settings })),
    )
    .await;
    let status = r.status();
    (status, json(r).await)
}

#[tokio::test]
async fn the_catalog_comes_from_the_source_and_keeps_up_with_it() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let mock = Shared::default();
    let base = serve(Arc::clone(&mock)).await;
    let captcha = captcha_site();
    put_files(
        &mock,
        &[
            ("html-site.yml", "h1", HTML_SITE),
            ("json-site.yml", "j1", JSON_SITE),
            ("captcha.yml", "c1", &captcha),
        ],
    );

    let s = sources(&app, &owner).await;
    assert_eq!(s["sources"], json!([]), "no source by default");
    let r = call(
        &app,
        Method::GET,
        "/api/v1/indexers/catalog",
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(json(r).await, json!([]));

    let s = add_source(&app, &owner, &format!("{base}/defs/")).await;
    assert_eq!(s["error"], Value::Null, "{s}");
    assert_eq!(s["definitions"], 3);
    let catalog = json(
        call(
            &app,
            Method::GET,
            "/api/v1/indexers/catalog",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    let names: Vec<_> = catalog
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["name"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["Example Captcha", "Example HTML", "Example JSON"]);
    assert_eq!(catalog[1]["type"], "public");
    assert!(
        catalog[0]["unsupported"]
            .as_str()
            .unwrap()
            .contains("captcha"),
        "{catalog}"
    );
    assert_eq!(catalog[1]["unsupported"], Value::Null);

    let site = json(
        call(
            &app,
            Method::GET,
            "/api/v1/indexers/catalog/examplehtml",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(site["settings"][0]["name"], "sort");
    assert_eq!(
        site["settings"][0]["options"],
        json!([{ "value": "added", "label": "Date added" }, { "value": "seeders", "label": "Seeders" }])
    );
    assert_eq!(site["links"], json!(["https://html.example/"]));

    let (status, body) = add_site(&app, &owner, "examplecaptcha", json!({})).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    let (status, _) = add_site(&app, &owner, "examplehtml", json!({ "sort": "random" })).await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "a select value outside its choices"
    );
    let (status, _) = add_site(&app, &owner, "examplehtml", json!({ "nope": "x" })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "an unknown setting");
    let (status, added) = add_site(
        &app,
        &owner,
        "examplehtml",
        json!({ "sitelink": format!("{base}/") }),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{added}");
    assert_eq!(added["last_error"], Value::Null, "{added}");

    let (_, user) = create_user(&app, &owner, "sam", "user").await;
    let r = call(
        &app,
        Method::GET,
        "/api/v1/indexers/catalog",
        Some(&user),
        None,
    )
    .await;
    assert_eq!(r.status(), StatusCode::FORBIDDEN);

    // Unchanged files aren't downloaded again; a changed one is, and reaches the added site.
    let before = mock.downloads.load(Ordering::SeqCst);
    let r = call(
        &app,
        Method::POST,
        "/api/v1/indexers/catalog/refresh",
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(r.status(), StatusCode::ACCEPTED);
    refreshed(&app, &owner).await;
    assert_eq!(
        mock.downloads.load(Ordering::SeqCst),
        before,
        "nothing changed, nothing fetched"
    );
    let fixed = HTML_SITE.replace("name: Example HTML", "name: Example HTML v2");
    put_files(
        &mock,
        &[
            ("html-site.yml", "h2", &fixed),
            ("json-site.yml", "j1", JSON_SITE),
        ],
    );
    call(
        &app,
        Method::POST,
        "/api/v1/indexers/catalog/refresh",
        Some(&owner),
        None,
    )
    .await;
    let s = refreshed(&app, &owner).await;
    assert_eq!(mock.downloads.load(Ordering::SeqCst), before + 1);
    assert_eq!(
        s[0]["definitions"], 2,
        "the removed definition left the catalog"
    );
    let catalog = json(
        call(
            &app,
            Method::GET,
            "/api/v1/indexers/catalog",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(catalog[0]["name"], "Example HTML v2");
    assert_eq!(catalog[0]["added"], true);

    // An unreachable source keeps the list and says why.
    put_files(&mock, &[]);
    let s = add_source(&app, &owner, "http://127.0.0.1:9/defs/").await;
    assert!(s["error"].as_str().unwrap().contains("reach"), "{s}");
    let indexers =
        json(call(&app, Method::GET, "/api/v1/indexers", Some(&owner), None).await).await;
    assert_eq!(
        indexers[0]["definition_id"], "examplehtml",
        "sites stay when the source goes"
    );
}

#[tokio::test]
async fn sites_search_alongside_each_other_and_keep_secrets() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let mock = Shared::default();
    let base = serve(Arc::clone(&mock)).await;
    put_files(
        &mock,
        &[
            ("html-site.yml", "h1", HTML_SITE),
            ("json-site.yml", "j1", JSON_SITE),
            ("signin-site.yml", "s1", SIGNIN_SITE),
        ],
    );
    add_source(&app, &owner, &format!("{base}/defs/")).await;

    let (_, html) = add_site(
        &app,
        &owner,
        "examplehtml",
        json!({ "sitelink": format!("{base}/"), "sort": "seeders" }),
    )
    .await;
    let r = call(
        &app,
        Method::PATCH,
        &format!("/api/v1/indexers/{}", html["id"]),
        Some(&owner),
        Some(json!({ "priority": 5 })),
    )
    .await;
    assert_eq!(r.status(), StatusCode::OK);
    let (status, json_site) = add_site(
        &app,
        &owner,
        "examplejson",
        json!({ "sitelink": format!("{base}/") }),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(
        json_site["allow_streaming"], true,
        "a public site allows streaming"
    );
    assert_eq!(
        json_site["caps"]["tv"],
        json!(["q", "season", "ep"]),
        "{json_site}"
    );
    assert_eq!(
        json_site["last_error"],
        Value::Null,
        "the test reads the latest releases: {json_site}"
    );

    let r = call(
        &app,
        Method::GET,
        "/api/v1/releases/search?kind=movie&q=The%20Matrix%201999",
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(r.status(), StatusCode::OK);
    let releases = json(r).await;
    let found: Vec<(&str, &str)> = releases
        .as_array()
        .unwrap()
        .iter()
        .map(|r| {
            (
                r["info_hash"].as_str().unwrap(),
                r["indexer"].as_str().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        found,
        [("aaa111", "Example HTML"), ("bbb222", "Example JSON")],
        "one release per hash, the higher priority's"
    );
    let q = mock.searches.lock().unwrap().last().cloned().unwrap();
    assert_eq!(q.get("q").map(String::as_str), Some("The Matrix 1999"));
    assert_eq!(
        q.get("sort").map(String::as_str),
        Some("seeders"),
        "the site's settings reach its inputs"
    );

    // A sign-in site: the password stays write-only; a wrong one is reported.
    let (status, signin) = add_site(
        &app,
        &owner,
        "examplesignin",
        json!({ "sitelink": format!("{base}/"), "username": "alex", "password": "wrong" }),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert!(
        signin["last_error"]
            .as_str()
            .unwrap()
            .contains("Wrong password"),
        "{signin}"
    );
    assert_eq!(signin["secrets_set"], json!(["password"]));
    assert_eq!(signin["settings"].get("password"), None);
    let id = signin["id"].as_i64().unwrap();
    let r = call(
        &app,
        Method::PATCH,
        &format!("/api/v1/indexers/{id}"),
        Some(&owner),
        Some(json!({ "settings": { "password": "pw" } })),
    )
    .await;
    let signin = json(r).await;
    assert_eq!(signin["last_error"], Value::Null, "{signin}");
    assert_eq!(
        signin["settings"]["username"], "alex",
        "other settings kept"
    );
}

#[tokio::test]
async fn a_signed_in_site_signs_in_again_and_resolves_its_download_pages() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let mock = Shared::default();
    let base = serve(Arc::clone(&mock)).await;
    put_files(&mock, &[("signin-site.yml", "s1", SIGNIN_SITE)]);
    add_source(&app, &owner, &format!("{base}/defs/")).await;
    let (_, site) = add_site(
        &app,
        &owner,
        "examplesignin",
        json!({ "sitelink": format!("{base}/"), "username": "alex", "password": "pw" }),
    )
    .await;
    assert_eq!(site["last_error"], Value::Null, "{site}");
    assert_eq!(
        site["allow_streaming"], false,
        "a private site starts without streaming"
    );
    let logins = mock.logins.load(Ordering::SeqCst);

    // The session ends: the search signs in again and goes on.
    mock.session.fetch_add(1, Ordering::SeqCst);
    let r = call(
        &app,
        Method::GET,
        "/api/v1/releases/search?q=Private%20Film",
        Some(&owner),
        None,
    )
    .await;
    let releases = json(r).await;
    let indexers =
        json(call(&app, Method::GET, "/api/v1/indexers", Some(&owner), None).await).await;
    assert_eq!(
        releases[0]["title"], "Private.Film.2020.1080p.WEB-DL-GRP",
        "{releases} {}",
        indexers[0]["last_error"]
    );
    assert_eq!(mock.logins.load(Ordering::SeqCst), logins + 1);
    let link = releases[0]["download"].as_str().unwrap().to_owned();
    assert_eq!(link, format!("{base}/torrent.php?id=1"));

    // Grabbing opens the details page, with the session, for its magnet.
    let id = site["id"].as_i64();
    let (source, torrent) = lithium_server::acquire::cardigann::grab_link(&state.db, id, &link)
        .await
        .unwrap();
    assert_eq!(source, "magnet:?xt=urn:btih:ccc333&dn=private");
    assert!(torrent.is_none());
    let missing =
        lithium_server::acquire::cardigann::grab_link(&state.db, id, &format!("{base}/index.php"))
            .await;
    assert!(
        missing
            .unwrap_err()
            .to_string()
            .contains("no torrent or magnet")
    );
}

/// A definition stored as unsupported is judged again with this engine, though its file didn't
/// change (on start): XML answers once couldn't be read.
#[tokio::test]
async fn stored_definitions_are_judged_again() {
    let (state, _dir) = common::state().await;
    let xml = include_str!("../fixtures/cardigann/xml-site.yml");
    sqlx::query(
        "INSERT INTO indexer_definition_sources (id, url, created_at) VALUES (1, '/defs', '2026-01-01');
         INSERT INTO indexer_definitions (id, source_id, sha, yaml, name, description, language, type, unsupported, fetched_at)
         VALUES ('examplexml', 1, 'old', ?, 'Example XML', '', 'en-US', 'public', 'xml responses', '2026-01-01')",
    )
    .bind(xml)
    .execute(&state.db)
    .await
    .unwrap();
    let source = lithium_server::acquire::cardigann::source::recheck;
    assert_eq!(source(&state.db).await.unwrap(), 1);
    let unsupported: Option<String> =
        sqlx::query_scalar("SELECT unsupported FROM indexer_definitions WHERE id = 'examplexml'")
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert_eq!(unsupported, None);
    assert_eq!(
        source(&state.db).await.unwrap(),
        0,
        "nothing left to change"
    );
}

/// Several sources: each is added, changed and removed on its own; a site two of them define comes
/// from the first, and an added site stays through it all.
#[tokio::test]
async fn sources_are_added_changed_and_removed() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (first, second) = (Shared::default(), Shared::default());
    let one = format!("{}/defs/", serve(Arc::clone(&first)).await);
    let base = serve(Arc::clone(&second)).await;
    let two = format!("{base}/defs/");
    put_files(&first, &[("html-site.yml", "h1", HTML_SITE)]);
    let other = HTML_SITE.replace("name: Example HTML", "name: Second HTML");
    put_files(
        &second,
        &[
            ("html-site.yml", "h2", &other),
            ("json-site.yml", "j1", JSON_SITE),
        ],
    );
    let names = async || -> Vec<String> {
        let list = catalog(&app, &owner).await;
        let names = list.as_array().unwrap().iter();
        names
            .map(|e| e["name"].as_str().unwrap().to_owned())
            .collect()
    };
    let send = async |method: Method, path: &str, token: &str, url: Option<&str>| {
        let body = url.map(|url| json!({ "url": url }));
        call(&app, method, path, Some(token), body).await.status()
    };

    let a = add_source(&app, &owner, &one).await;
    let b = add_source(&app, &owner, &two).await;
    assert_eq!(
        (&a["definitions"], &b["definitions"]),
        (&json!(1), &json!(2))
    );
    assert_eq!(names().await, ["Example HTML", "Example JSON"]);
    let link = json!({ "sitelink": format!("{base}/") });
    let (status, added) = add_site(&app, &owner, "examplehtml", link).await;
    assert_eq!(status, StatusCode::CREATED, "{added}");

    // Refused: not a link, one already there (also by a change), one that isn't, anyone but an admin.
    let path = |s: &Value| format!("{SOURCES}/{}", s["id"]);
    assert_eq!(
        send(Method::POST, SOURCES, &owner, Some("ftp://x")).await,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        send(Method::POST, SOURCES, &owner, Some(&one)).await,
        StatusCode::CONFLICT
    );
    assert_eq!(
        send(Method::PUT, &path(&b), &owner, Some(&one)).await,
        StatusCode::CONFLICT
    );
    assert_eq!(
        send(Method::DELETE, &format!("{SOURCES}/99"), &owner, None).await,
        StatusCode::NOT_FOUND
    );
    let (_, user) = create_user(&app, &owner, "sam", "user").await;
    assert_eq!(
        send(Method::GET, SOURCES, &user, None).await,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        send(Method::DELETE, &path(&a), &user, None).await,
        StatusCode::FORBIDDEN
    );

    // The first one gone, the site comes from the second; with a link that fails, it has no list.
    assert_eq!(
        send(Method::DELETE, &path(&a), &owner, None).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(names().await, ["Example JSON", "Second HTML"]);
    assert_eq!(
        send(Method::PUT, &path(&b), &owner, Some("http://127.0.0.1:9/")).await,
        StatusCode::OK
    );
    let s = refreshed(&app, &owner).await;
    assert_eq!(s[0]["definitions"], 0);
    assert!(s[0]["error"].as_str().unwrap().contains("reach"), "{s}");
    assert_eq!(
        send(Method::DELETE, &path(&b), &owner, None).await,
        StatusCode::NO_CONTENT
    );
    assert!(names().await.is_empty());
    let indexers =
        json(call(&app, Method::GET, "/api/v1/indexers", Some(&owner), None).await).await;
    assert_eq!(indexers[0]["definition_id"], "examplehtml");
}

#[tokio::test]
async fn a_site_is_asked_one_request_at_a_time_its_delay_apart() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let mock = Shared::default();
    let base = serve(Arc::clone(&mock)).await;
    let paced = HTML_SITE.replace("encoding: UTF-8\n", "encoding: UTF-8\nrequestDelay: 0.5\n");
    put_files(&mock, &[("html-site.yml", "h1", &paced)]);
    add_source(&app, &owner, &format!("{base}/defs/")).await;
    let (status, _) = add_site(
        &app,
        &owner,
        "examplehtml",
        json!({ "sitelink": format!("{base}/") }),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    mock.asked.lock().unwrap().clear();

    // Three searches at once.
    let search = |q: &str| {
        let (app, owner) = (app.clone(), owner.clone());
        let path = format!("/api/v1/releases/search?kind=movie&q={q}");
        async move {
            call(&app, Method::GET, &path, Some(&owner), None)
                .await
                .status()
        }
    };
    let statuses = tokio::join!(search("one"), search("two"), search("three"));
    assert_eq!(statuses, (StatusCode::OK, StatusCode::OK, StatusCode::OK));
    let asked = mock.asked.lock().unwrap().clone();
    assert_eq!(asked.len(), 3);
    for pair in asked.windows(2) {
        let gap = pair[1] - pair[0];
        assert!(gap >= Duration::from_millis(450), "asked {gap:?} apart");
    }
}

#[tokio::test]
async fn after_a_429_the_server_waits_and_a_person_does_not_even_after_a_restart() {
    let (state, dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let mock = Shared::default();
    let base = serve(Arc::clone(&mock)).await;
    put_files(&mock, &[("html-site.yml", "h1", HTML_SITE)]);
    add_source(&app, &owner, &format!("{base}/defs/")).await;
    let (_, site) = add_site(
        &app,
        &owner,
        "examplehtml",
        json!({ "sitelink": format!("{base}/") }),
    )
    .await;
    let id = site["id"].as_i64().unwrap();
    let resumes_at = |app: Router| {
        let owner = owner.clone();
        async move {
            let list =
                json(call(&app, Method::GET, "/api/v1/indexers", Some(&owner), None).await).await;
            list.as_array()
                .unwrap()
                .iter()
                .find(|i| i["id"] == id)
                .unwrap()["resumes_at"]
                .clone()
        }
    };

    mock.limited.store(true, Ordering::SeqCst);
    let r = call(
        &app,
        Method::GET,
        "/api/v1/releases/search?kind=movie&q=one",
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(r.status(), StatusCode::OK);
    assert!(
        resumes_at(app.clone()).await.is_string(),
        "it rests after the 429"
    );

    // The server's own check of recent releases leaves it alone.
    let asked = mock.asked.lock().unwrap().len();
    lithium_server::acquire::monitor::rss(&state).await.unwrap();
    assert_eq!(
        mock.asked.lock().unwrap().len(),
        asked,
        "the server asked a resting site"
    );
    // A person's search still asks it.
    call(
        &app,
        Method::GET,
        "/api/v1/releases/search?kind=movie&q=two",
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(mock.asked.lock().unwrap().len(), asked + 1);

    // Restarted: still resting.
    let again = lithium_server::AppState::open_with(dir.path(), common::offline_providers())
        .await
        .unwrap();
    lithium_server::acquire::budget::restore(&again)
        .await
        .unwrap();
    assert!(
        resumes_at(build_router(again.clone(), None))
            .await
            .is_string(),
        "the rest outlived the restart"
    );
    lithium_server::acquire::monitor::rss(&again).await.unwrap();
    assert_eq!(
        mock.asked.lock().unwrap().len(),
        asked + 1,
        "the server asked a resting site after a restart"
    );

    // An answer ends it.
    mock.limited.store(false, Ordering::SeqCst);
    call(
        &app,
        Method::GET,
        "/api/v1/releases/search?kind=movie&q=three",
        Some(&owner),
        None,
    )
    .await;
    let rest: Option<String> = sqlx::query_scalar("SELECT rests_until FROM indexers WHERE id = ?")
        .bind(id)
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(rest, None);
}
