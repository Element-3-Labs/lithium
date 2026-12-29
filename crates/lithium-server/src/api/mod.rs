//! The versioned HTTP API under `/api/v1`.

mod activity;
mod activity_log;
pub mod apps;
mod artwork;
pub(crate) mod assistant;
pub(crate) mod assistant_admin;
pub(crate) mod avatars;
mod backups;
mod calendar;
pub mod cast;
pub mod cast_dlna;
pub(crate) mod collections;
mod connections;
mod diagnostics;
mod downloads;
pub(crate) mod edits;
pub(crate) mod equalizer;
mod federation;
pub(crate) mod files;
mod filesystem;
mod health;
mod home;
mod hooks;
mod imports;
pub mod indexers;
mod invites;
pub(crate) mod items;
mod libraries;
mod linked;
mod linked_copies;
mod links;
mod logs;
pub mod manager;
mod matches;
pub(crate) mod me;
pub mod media_downloads;
mod models;
pub(crate) mod monitoring;
mod musicbrainz;
mod my_plex;
mod notifications;
mod offline;
mod optimized;
mod organize;
mod people;
pub(crate) mod playback;
mod player_logo;
pub(crate) mod playlists;
pub(crate) mod profiles;
pub(crate) mod quality_profiles;
mod radio;
pub(crate) mod requests;
mod scores;
mod scrobblers;
mod search;
mod server_about;
mod server_settings;
pub mod server_update;
pub(crate) mod session;
mod settings;
pub(crate) mod shares;
pub(crate) mod sidebar;
mod sonic;
mod stats;
pub(crate) mod stream;
pub use stream::sweep_subtitle_cache;
mod stream_items;
mod subsonic;
pub(crate) mod subtitle_timing;
pub(crate) mod subtitles;
mod sync;
mod system;
mod tmdb;
mod together;
pub(crate) mod tokens;
mod tracking;
mod trailers;
mod users;
pub(crate) mod wanted;
mod warnings;

use axum::Router;
use axum::extract::DefaultBodyLimit;
use axum::http::header;
use axum::middleware;
use axum::routing::{any, get};
use utoipa::openapi::security::{ApiKey, ApiKeyValue, HttpAuthScheme, HttpBuilder, SecurityScheme};
use utoipa::{Modify, OpenApi};
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;

use crate::AppState;
use crate::auth::{COOKIE, Scope, require_auth};
use crate::error::ApiError;

pub const PREFIX: &str = "/api/v1";

#[derive(OpenApi)]
#[openapi(
    info(title = "Lithium API", description = "API of lithium-server."),
    paths(openapi_json),
    modifiers(&SecuritySchemes),
    // Default for every operation; public ones override with `security(())`.
    security(("bearer" = []), ("cookie" = [])),
    tags(
        (name = "system", description = "Server status and API description"),
        (name = "auth", description = "First-run setup, sign-in and sign-out"),
        (name = "backups", description = "Server backups, and restoring a whole server from one"),
        (name = "me", description = "The signed-in user"),
        (name = "notifications", description = "What each person is told, and where (channels)"),
        (name = "users", description = "Account management (owner and admins)"),
        (name = "requests", description = "Titles people ask for, accepted or refused by admins"),
        (name = "playlists", description = "People's playlists, shared with others by role"),
        (name = "libraries", description = "Libraries, folders, access and scans"),
        (name = "items", description = "Browsing library contents, images and metadata"),
        (name = "playback", description = "Streaming, media info and per-user playback state"),
        (name = "settings", description = "Server settings (admins)"),
        (name = "acquisition", description = "Indexers, releases and downloads (admins)"),
        (name = "server", description = "Collection and activity statistics (admins)"),
        (name = "monitoring", description = "Wanted movies and shows, searched for automatically (admins)"),
    )
)]
struct ApiDoc;

struct SecuritySchemes;

impl Modify for SecuritySchemes {
    fn modify(&self, openapi: &mut utoipa::openapi::OpenApi) {
        let components = openapi.components.get_or_insert_with(Default::default);
        components.add_security_scheme(
            "bearer",
            SecurityScheme::Http(HttpBuilder::new().scheme(HttpAuthScheme::Bearer).build()),
        );
        components.add_security_scheme(
            "cookie",
            SecurityScheme::ApiKey(ApiKey::Cookie(ApiKeyValue::new(COOKIE))),
        );
    }
}

/// The OpenAPI 3.1 document describing this API.
#[utoipa::path(
    get,
    path = "/api/v1/openapi.json",
    tag = "system",
    security(()),
    responses((status = 200, description = "OpenAPI 3.1 document", content_type = "application/json"))
)]
#[allow(dead_code)] // Documentation only; the route is served by a closure in `router`.
fn openapi_json() {}

/// Linked servers' private routes (their own function: one long chain overflows a debug build's stack).
fn linked_routes() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(linked::create_code, linked::list_codes))
        .routes(routes!(linked::list_server_links))
        .routes(routes!(
            linked::update_server_link,
            linked::remove_server_link
        ))
        .routes(routes!(linked::get_address, linked::put_address))
        .routes(routes!(linked::shared))
        .routes(routes!(linked::catalog))
        .routes(routes!(linked::music))
        .routes(routes!(linked::unlink))
        .routes(routes!(linked::back))
        .routes(routes!(linked::list_links, linked::add_link))
        .routes(routes!(linked::place_library))
        .routes(routes!(linked::sync_link))
        .routes(routes!(linked::remove_link))
        .routes(routes!(linked_copies::shared_file))
        .routes(routes!(linked_copies::shared_file_bytes))
        .routes(routes!(linked_copies::plan, linked_copies::start))
        .routes(routes!(linked_copies::list))
        .routes(routes!(linked_copies::pause))
        .routes(routes!(linked_copies::resume))
        .routes(routes!(linked_copies::remove))
}

/// Public and private route sets; private ones get the auth layer in [`router`].
fn routes() -> (OpenApiRouter<AppState>, OpenApiRouter<AppState>) {
    let public = OpenApiRouter::new()
        .routes(routes!(health::health))
        .routes(routes!(session::status, session::setup))
        .routes(routes!(session::login))
        // Owners and admins, or the app that manages this server (checked by `BackupManager`).
        .routes(routes!(backups::get_settings, backups::put_settings))
        .routes(routes!(backups::test_destination))
        .routes(routes!(backups::list, backups::back_up))
        .routes(routes!(backups::verify))
        .routes(routes!(backups::download))
        .routes(routes!(backups::delete))
        // Open while the server has no owner (a new server restoring), else the owner's.
        .routes(routes!(backups::inspect))
        .routes(routes!(backups::upload))
        .routes(routes!(backups::apply))
        // The link code is the authorization (throttled like passwords).
        .routes(routes!(links::claim))
        // The invite code is the authorization.
        .routes(routes!(invites::info, invites::accept))
        .routes(routes!(federation::join))
        // The link code is the authorization; only over iroh.
        .routes(routes!(linked::join))
        .routes(routes!(server_settings::resolve))
        // Playback session URLs: the unguessable session id is the authorization.
        .routes(routes!(stream::session_file))
        .routes(routes!(trailers::file))
        .routes(routes!(stream::subtitles))
        .routes(routes!(stream::stop))
        .routes(routes!(stream::report_wait))
        // Download links: the token is the authorization.
        .routes(routes!(media_downloads::download))
        // The webhook token is the authorization (throttled).
        .routes(routes!(hooks::scan));
    let private = OpenApiRouter::new()
        .routes(routes!(crate::events::events))
        .routes(routes!(session::logout))
        .routes(routes!(me::get_me, me::update_me, me::delete_me))
        .routes(routes!(equalizer::get, equalizer::put))
        .routes(routes!(sidebar::get, sidebar::put))
        .routes(routes!(sync::get, sync::put))
        .routes(routes!(tmdb::status))
        .routes(routes!(warnings::list))
        .routes(routes!(warnings::ack))
        .routes(routes!(radio::search))
        .routes(routes!(radio::add))
        .routes(routes!(radio::update, radio::delete))
        .routes(routes!(radio::next))
        .routes(routes!(radio::suggested))
        .routes(routes!(radio::genres))
        .routes(routes!(radio::add_mix))
        .routes(routes!(radio::update_mix, radio::delete_mix))
        .routes(routes!(tmdb::get))
        .routes(routes!(musicbrainz::get))
        .routes(routes!(notifications::get, notifications::put))
        .routes(routes!(notifications::list, notifications::create))
        .routes(routes!(notifications::update, notifications::delete))
        .routes(routes!(notifications::test))
        .routes(routes!(notifications::get_email, notifications::put_email))
        .routes(routes!(notifications::test_email))
        .routes(routes!(
            notifications::list_server,
            notifications::create_server
        ))
        .routes(routes!(
            notifications::update_server,
            notifications::delete_server
        ))
        .routes(routes!(notifications::test_server))
        .routes(routes!(
            notifications::get_whatsapp,
            notifications::unlink_whatsapp
        ))
        .routes(routes!(notifications::link_whatsapp))
        .routes(routes!(notifications::whatsapp_groups))
        .routes(routes!(equalizer::genres))
        .routes(routes!(me::change_password))
        .routes(routes!(
            me::devices,
            me::revoke_other_devices,
            links::create_device
        ))
        .routes(routes!(links::rename_current))
        .routes(routes!(links::offer))
        .routes(routes!(me::revoke_device))
        .routes(routes!(tokens::list, tokens::create))
        .routes(routes!(tokens::revoke))
        .routes(routes!(crate::oauth::request))
        .routes(routes!(crate::oauth::approve))
        .routes(routes!(crate::oauth::deny))
        .routes(routes!(subsonic::get, subsonic::create, subsonic::delete))
        .routes(routes!(scrobblers::get))
        .routes(routes!(scrobblers::start_lastfm))
        .routes(routes!(
            scrobblers::link,
            scrobblers::update,
            scrobblers::delete
        ))
        .routes(routes!(scrobblers::import))
        .routes(routes!(tracking::get))
        .routes(routes!(tracking::device))
        .routes(routes!(tracking::link, tracking::update, tracking::delete))
        .routes(routes!(tracking::sync))
        .routes(routes!(tracking::export_letterboxd))
        .merge(
            OpenApiRouter::new()
                .routes(routes!(tracking::import_letterboxd))
                .layer(DefaultBodyLimit::max(tracking::MAX_EXPORT)),
        )
        .routes(routes!(apps::list))
        .routes(routes!(apps::command))
        .routes(routes!(profiles::set_pin, profiles::remove_pin))
        .routes(routes!(profiles::list))
        .routes(routes!(profiles::put, profiles::delete))
        .routes(routes!(profiles::open))
        .merge(
            OpenApiRouter::new()
                .routes(routes!(avatars::set_mine, avatars::delete_mine))
                .routes(routes!(
                    avatars::get,
                    avatars::set_user,
                    avatars::delete_user
                ))
                .routes(routes!(radio::upload_logo))
                .routes(routes!(
                    player_logo::get,
                    player_logo::set,
                    player_logo::delete
                ))
                .layer(DefaultBodyLimit::max(avatars::MAX_UPLOAD)),
        )
        .routes(routes!(users::list, users::create))
        .routes(routes!(users::get, users::update, users::delete))
        .routes(routes!(users::get_libraries, users::set_libraries))
        .routes(routes!(invites::list, invites::create))
        .routes(routes!(invites::revoke))
        .routes(routes!(libraries::list, libraries::create))
        .routes(routes!(
            libraries::get,
            libraries::update,
            libraries::delete
        ))
        .routes(routes!(libraries::scan))
        .routes(routes!(libraries::add_title))
        .routes(routes!(organize::preview, organize::list))
        .routes(routes!(organize::get))
        .routes(routes!(organize::apply))
        .routes(routes!(organize::undo))
        .routes(routes!(libraries::get_access, libraries::set_access))
        .routes(routes!(
            libraries::get_languages,
            libraries::choose_languages
        ))
        .routes(routes!(libraries::refresh_metadata))
        .routes(routes!(libraries::refresh_all_metadata))
        .routes(routes!(shares::list, shares::create))
        .routes(routes!(shares::update, shares::delete))
        .routes(routes!(shares::test))
        .routes(routes!(shares::check))
        .routes(routes!(shares::folders))
        .routes(routes!(people::get))
        .routes(routes!(people::photo))
        .routes(routes!(search::search))
        .routes(routes!(search::everything))
        .routes(routes!(search::lookup))
        .routes(routes!(scores::scores))
        .routes(routes!(search::present))
        .routes(routes!(search::presence))
        .routes(routes!(artwork::palette))
        .routes(routes!(playlists::list, playlists::create))
        .routes(routes!(
            playlists::get,
            playlists::update,
            playlists::delete
        ))
        .routes(routes!(playlists::update_me))
        .routes(routes!(playlists::builtin_playlist))
        .routes(routes!(playlists::preview))
        .routes(routes!(playlists::add_items, playlists::remove_items))
        .routes(routes!(playlists::reorder))
        .routes(routes!(playlists::playable))
        .routes(routes!(playlists::candidates))
        .routes(routes!(playlists::set_member))
        .routes(routes!(playlists::remove_member))
        .routes(routes!(home::home))
        .routes(routes!(stats::stats))
        .routes(routes!(stats::activity))
        .routes(routes!(stats::history))
        .routes(routes!(system::system))
        .routes(routes!(server_about::about))
        .routes(routes!(server_update::check, server_update::start))
        .routes(routes!(items::list))
        .routes(routes!(items::genres))
        .routes(routes!(items::index))
        .routes(routes!(items::get))
        .routes(routes!(trailers::prepare))
        .routes(routes!(items::children))
        .routes(routes!(items::item_playable))
        .routes(routes!(items::item_lyrics, items::fetch_item_lyrics))
        .routes(routes!(items::playable_by_ids))
        .routes(routes!(items::library_playable))
        .routes(routes!(items::image))
        .routes(routes!(items::refresh))
        .routes(routes!(items::move_items))
        .routes(routes!(items::match_item))
        .routes(routes!(items::candidates))
        .routes(routes!(items::confirm_match))
        .routes(routes!(matches::list))
        .routes(routes!(matches::check))
        .routes(routes!(activity::list))
        .routes(routes!(diagnostics::diagnostics))
        .routes(routes!(logs::list))
        .routes(routes!(logs::days))
        .routes(routes!(activity_log::list))
        .routes(routes!(collections::list, collections::create))
        .routes(routes!(
            collections::get,
            collections::update,
            collections::delete
        ))
        .routes(routes!(collections::add, collections::remove))
        .routes(routes!(collections::of_item))
        .routes(routes!(activity::cancel))
        .routes(routes!(activity::pause))
        .routes(routes!(activity::resume))
        .routes(routes!(activity::switches, activity::set_switch))
        .routes(routes!(matches::get_ai, matches::set_ai))
        .routes(routes!(matches::run_ai))
        .routes(routes!(matches::ai_matches))
        .routes(routes!(matches::validate_ai))
        .routes(routes!(models::list, models::create))
        .routes(routes!(models::update, models::delete))
        .routes(routes!(models::test))
        .routes(routes!(models::catalog))
        .routes(routes!(models::local, models::download_local))
        .routes(routes!(models::dismiss_local))
        .routes(routes!(models::list_mine, models::create_mine))
        .routes(routes!(models::update_mine, models::delete_mine))
        .routes(routes!(models::test_mine))
        .routes(routes!(models::catalog_mine))
        .routes(routes!(assistant::get_mine, assistant::update_mine))
        .routes(routes!(assistant::get_settings, assistant::update_settings))
        .routes(routes!(assistant::ask))
        .routes(routes!(assistant::apply))
        .routes(routes!(assistant::recap))
        .routes(routes!(items::set_rating, items::reset_rating))
        .routes(routes!(edits::edit))
        .routes(routes!(optimized::list, optimized::optimize))
        .routes(routes!(optimized::set_library))
        .routes(routes!(optimized::delete))
        .routes(routes!(sonic::sounds_like))
        .routes(routes!(sonic::path))
        .routes(routes!(together::start))
        .routes(routes!(together::join))
        .routes(routes!(together::invitees))
        .routes(routes!(together::change, together::get))
        .routes(routes!(together::leave))
        .routes(routes!(together::wait))
        .routes(routes!(together::invite))
        .routes(routes!(settings::get_metadata, settings::update_metadata))
        .routes(routes!(
            hooks::get_hook,
            hooks::create_hook,
            hooks::delete_hook
        ))
        .routes(routes!(
            server_settings::get_server,
            server_settings::update_server
        ))
        .routes(routes!(server_settings::verify))
        .routes(routes!(
            server_settings::get_usage,
            server_settings::update_usage
        ))
        .routes(routes!(server_settings::get_remote))
        .routes(routes!(server_settings::update_remote))
        .routes(routes!(player_logo::image))
        .routes(routes!(files::stream))
        .routes(routes!(files::info))
        .routes(routes!(files::frame))
        .routes(routes!(playback::progress))
        .routes(routes!(playback::mark_watched, playback::mark_unwatched))
        .routes(routes!(playback::continue_watching))
        .routes(routes!(stream::start))
        .routes(routes!(files::warm))
        .routes(routes!(stream_items::play))
        .routes(routes!(stream_items::keep))
        .routes(routes!(cast::receivers))
        .routes(routes!(media_downloads::link))
        .routes(routes!(connections::list, connections::create))
        .routes(routes!(connections::update, connections::delete))
        .routes(routes!(connections::test))
        .routes(routes!(connections::sync))
        .routes(routes!(connections::import_list, connections::import))
        .routes(routes!(connections::import_placement))
        .routes(routes!(connections::plex_pin))
        .routes(routes!(connections::plex_pin_status))
        .routes(routes!(my_plex::get, my_plex::update, my_plex::delete))
        .routes(routes!(my_plex::pin))
        .routes(routes!(my_plex::pin_status))
        .routes(routes!(my_plex::servers))
        .routes(routes!(my_plex::playlists))
        .routes(routes!(my_plex::sync))
        .routes(routes!(connections::people, connections::map_person))
        .routes(routes!(connections::playlists))
        .routes(routes!(connections::override_plan, connections::override_))
        .routes(routes!(offline::item))
        .routes(routes!(offline::choices))
        .routes(routes!(offline::playlist))
        .routes(routes!(cast::lan))
        .routes(routes!(cast::play))
        .routes(routes!(cast::grant_playback))
        .routes(routes!(cast::report_state))
        .routes(routes!(cast::control))
        .routes(routes!(stream::status))
        .routes(routes!(filesystem::list))
        .routes(routes!(imports::list, imports::create))
        .routes(routes!(imports::get, imports::cancel))
        .routes(routes!(imports::upload_file))
        .routes(routes!(imports::finish))
        .merge(
            OpenApiRouter::new()
                .routes(routes!(imports::upload_poster))
                .layer(DefaultBodyLimit::max(avatars::MAX_UPLOAD)),
        )
        .routes(routes!(indexers::list, indexers::create))
        .routes(routes!(indexers::update, indexers::delete))
        .routes(routes!(indexers::test))
        .routes(routes!(indexers::sources, indexers::create_source))
        .routes(routes!(indexers::update_source, indexers::delete_source))
        .routes(routes!(indexers::catalog))
        .routes(routes!(indexers::catalog_site))
        .routes(routes!(indexers::refresh_catalog))
        .routes(routes!(indexers::search))
        .routes(routes!(indexers::get_settings, indexers::update_settings))
        .routes(routes!(downloads::list, downloads::add))
        .merge(
            OpenApiRouter::new()
                .routes(routes!(downloads::upload))
                .routes(routes!(downloads::inspect))
                .layer(DefaultBodyLimit::max(downloads::MAX_TORRENT)),
        )
        .routes(routes!(downloads::remove))
        .routes(routes!(downloads::import))
        .routes(routes!(downloads::set_destination, downloads::import_plan))
        .routes(routes!(downloads::files))
        .routes(routes!(downloads::choose_files))
        .routes(routes!(downloads::details))
        .routes(routes!(downloads::recheck))
        .routes(routes!(downloads::set_position))
        .routes(routes!(downloads::pause_all))
        .routes(routes!(downloads::resume_all))
        .routes(routes!(downloads::remove_finished))
        .routes(routes!(downloads::leftovers, downloads::delete_leftovers))
        .routes(routes!(downloads::play))
        .routes(routes!(downloads::pause))
        .routes(routes!(downloads::replace))
        .routes(routes!(downloads::announce))
        .routes(routes!(downloads::start_now))
        .routes(routes!(downloads::stop_sharing))
        .routes(routes!(downloads::set_limits))
        .routes(routes!(downloads::set_sharing))
        .routes(routes!(downloads::resume))
        .routes(routes!(downloads::get_settings, downloads::update_settings))
        .routes(routes!(downloads::preview_templates))
        .routes(routes!(quality_profiles::qualities))
        .routes(routes!(quality_profiles::list, quality_profiles::create))
        .routes(routes!(quality_profiles::update, quality_profiles::delete))
        .routes(routes!(subtitles::list, subtitles::download))
        .routes(routes!(subtitles::search))
        .routes(routes!(subtitles::translate))
        .routes(routes!(
            subtitle_timing::get,
            subtitle_timing::set,
            subtitle_timing::reset
        ))
        .routes(routes!(subtitle_timing::sync))
        .routes(routes!(subtitles::remove))
        .routes(routes!(subtitles::get_settings, subtitles::update_settings))
        .routes(routes!(federation::list, federation::add))
        .routes(routes!(federation::check))
        .routes(routes!(federation::remove))
        .merge(linked_routes())
        .routes(routes!(calendar::mine))
        .routes(routes!(calendar::discover))
        .routes(routes!(wanted::discover))
        .routes(routes!(wanted::identify))
        .routes(routes!(wanted::list, wanted::add))
        .routes(routes!(wanted::get, wanted::update, wanted::remove))
        .routes(routes!(wanted::search_one))
        .routes(routes!(wanted::search_every))
        .routes(routes!(wanted::releases))
        .routes(routes!(monitoring::get, monitoring::set))
        .routes(routes!(monitoring::artists, monitoring::add_artist))
        .routes(routes!(monitoring::remove_artist))
        .routes(routes!(requests::search))
        .routes(routes!(requests::list, requests::create))
        .routes(routes!(requests::remove))
        .routes(routes!(requests::accept))
        .routes(routes!(requests::refuse))
        .routes(routes!(requests::seen));
    (public, private)
}

/// The OpenAPI document as JSON, without running a server.
pub fn openapi_document() -> String {
    let (public, private) = routes();
    let (_, mut doc) = OpenApiRouter::with_openapi(ApiDoc::openapi())
        .nest(PREFIX, public.merge(private))
        .split_for_parts();
    mark_scopes(&mut doc);
    stable_extensions(&doc.to_pretty_json().expect("OpenAPI document serializes"))
}

/// utoipa keeps an operation's extensions in a `HashMap`, so `x-scope` and `x-admin` come out in
/// either order: always `x-scope` first, so the document is the same on every build.
fn stable_extensions(json: &str) -> String {
    static ADMIN_FIRST: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r#"("x-admin": true),\n(\s+)("x-scope": "[a-z]+")"#).expect("valid regex")
    });
    ADMIN_FIRST.replace_all(json, "$3,\n$2$1").into_owned()
}

/// Marks each operation with `x-scope`: the narrowest API token scope that may call it, by
/// [`Scope::allows`]. Public operations need no token and get none. Owners' and admins' own
/// operations ([`ADMIN_ONLY`]) also get `x-admin: true`.
fn mark_scopes(doc: &mut utoipa::openapi::OpenApi) {
    use axum::http::Method;
    use utoipa::openapi::security::SecurityRequirement;
    let public = vec![SecurityRequirement::default()];
    for (path, item) in doc.paths.paths.iter_mut() {
        let relative = path.strip_prefix(PREFIX).unwrap_or(path);
        let operations = [
            (Method::GET, &mut item.get),
            (Method::PUT, &mut item.put),
            (Method::POST, &mut item.post),
            (Method::DELETE, &mut item.delete),
            (Method::OPTIONS, &mut item.options),
            (Method::HEAD, &mut item.head),
            (Method::PATCH, &mut item.patch),
            (Method::TRACE, &mut item.trace),
        ];
        for (method, operation) in operations {
            let Some(operation) = operation else { continue };
            if operation.security.as_ref() == Some(&public) {
                continue;
            }
            let scope = [Scope::Read, Scope::Control, Scope::Manage, Scope::Full]
                .into_iter()
                .find(|s| s.allows(&method, relative))
                .unwrap_or(Scope::Full);
            let extensions = operation.extensions.get_or_insert_with(Default::default);
            extensions.insert("x-scope".into(), scope.name().into());
            if ADMIN_ONLY.contains(&format!("{method} {relative}").as_str()) {
                extensions.insert("x-admin".into(), true.into());
            }
        }
    }
}

/// The operations only owners and admins may call (`METHOD /path`, under the API prefix): their
/// handlers take [`crate::auth::Admin`], or check it before anything else. Kept equal to what the
/// server refuses by `x_admin_marks_exactly_the_operations_refused_to_non_admins` (tests/it/api.rs).
const ADMIN_ONLY: &[&str] = &[
    "DELETE /collections/{id}",
    "DELETE /collections/{id}/items/{item}",
    "DELETE /downloads/{id}",
    "DELETE /indexers/sources/{id}",
    "DELETE /indexers/{id}",
    "DELETE /integrations/{id}",
    "DELETE /invites/{id}",
    "DELETE /items/{id}/rating",
    "DELETE /libraries/{id}",
    "DELETE /linked-copies/{id}",
    "DELETE /linked-servers/{id}",
    "DELETE /mixes/{id}",
    "DELETE /models/local/downloads/{file}",
    "DELETE /models/{id}",
    "DELETE /monitored-artists/{id}",
    "DELETE /network-shares/{id}",
    "DELETE /optimized/{id}",
    "DELETE /player/logo",
    "DELETE /quality-profiles/{id}",
    "DELETE /server-links/{id}",
    "DELETE /server/channels/{id}",
    "DELETE /server/whatsapp",
    "DELETE /settings/scan-hook",
    "DELETE /stations/{id}",
    "DELETE /users/{id}",
    "DELETE /users/{id}/avatar",
    "DELETE /wanted/{id}",
    "GET /activity",
    "GET /calendar",
    "GET /calendar/discover",
    "GET /discover/search",
    "GET /downloads",
    "GET /downloads/{id}/destination",
    "GET /downloads/{id}/details",
    "GET /downloads/{id}/files",
    "GET /filesystem",
    "GET /indexers",
    "GET /indexers/catalog",
    "GET /indexers/catalog/{id}",
    "GET /indexers/sources",
    "GET /integrations",
    "GET /integrations/plex/pin/{id}",
    "GET /integrations/{id}/import",
    "GET /integrations/{id}/override",
    "GET /integrations/{id}/people",
    "GET /integrations/{id}/playlists",
    "GET /invites",
    "GET /items/{id}/copy",
    "GET /items/{id}/metadata/candidates",
    "GET /items/{id}/monitoring",
    "GET /libraries/{id}/access",
    "GET /libraries/{id}/organize",
    "GET /linked-copies",
    "GET /linked-servers",
    "GET /matches",
    "GET /matches/ai",
    "GET /matches/ai/review",
    "GET /models",
    "GET /models/local",
    "GET /assistant/settings",
    "GET /monitored-artists",
    "GET /network-shares",
    "GET /network-shares/{id}/folders",
    "GET /optimized",
    "GET /imports",
    "GET /imports/{id}",
    "POST /imports",
    "PUT /imports/{id}/files/{n}",
    "PUT /imports/{id}/poster",
    "POST /imports/{id}/finish",
    "DELETE /imports/{id}",
    "GET /organize/{run}",
    "GET /quality-profiles",
    "GET /radio/search",
    "GET /releases/identify",
    "GET /releases/search",
    "GET /remote",
    "GET /server-links",
    "GET /server-links/address",
    "GET /server-links/codes",
    "GET /server/activity-log",
    "GET /server/channels",
    "GET /server/email",
    "GET /server/logs",
    "GET /server/logs/days",
    "GET /server/update",
    "GET /server/usage",
    "GET /server/warnings",
    "GET /server/whatsapp",
    "GET /server/whatsapp/groups",
    "GET /settings/downloads",
    "GET /settings/indexers",
    "GET /settings/jobs",
    "GET /settings/metadata",
    "GET /settings/scan-hook",
    "GET /settings/server",
    "GET /settings/subtitles",
    "GET /stats",
    "GET /stats/activity",
    "GET /stats/people/{id}",
    "GET /stats/server",
    "GET /stats/system",
    "GET /system/transcoding",
    "GET /users",
    "GET /users/{id}",
    "GET /users/{id}/libraries",
    "GET /wanted",
    "GET /wanted/{id}",
    "GET /wanted/{id}/releases",
    "PATCH /collections/{id}",
    "PATCH /indexers/{id}",
    "PATCH /integrations/{id}",
    "PATCH /items/{id}/metadata",
    "PATCH /libraries/{id}",
    "PATCH /mixes/{id}",
    "PATCH /network-shares/{id}",
    "PATCH /server/channels/{id}",
    "PATCH /users/{id}",
    "PATCH /wanted/{id}",
    "POST /activity/{job}/cancel",
    "POST /activity/{job}/pause",
    "POST /activity/{job}/resume",
    "POST /downloads",
    "POST /downloads/pause-all",
    "POST /downloads/remove-finished",
    "GET /downloads/leftovers",
    "DELETE /downloads/leftovers",
    "POST /downloads/resume-all",
    "POST /downloads/torrent",
    "POST /downloads/torrent/inspect",
    "POST /downloads/{id}/announce",
    "POST /downloads/{id}/import",
    "POST /downloads/{id}/pause",
    "POST /downloads/{id}/playback",
    "POST /downloads/{id}/recheck",
    "POST /downloads/{id}/replace",
    "POST /downloads/{id}/resume",
    "POST /downloads/{id}/start-now",
    "POST /downloads/{id}/stop-sharing",
    "POST /indexers",
    "POST /indexers/catalog/refresh",
    "POST /indexers/sources",
    "POST /indexers/{id}/test",
    "POST /integrations",
    "POST /integrations/plex/pin",
    "POST /integrations/{id}/import",
    "POST /integrations/{id}/import/placement",
    "POST /integrations/{id}/override",
    "POST /integrations/{id}/sync",
    "POST /integrations/{id}/test",
    "POST /invites",
    "POST /items/{id}/copy",
    "POST /items/{id}/keep",
    "POST /items/{id}/metadata/confirm",
    "POST /items/move",
    "POST /items/{id}/metadata/refresh",
    "POST /libraries",
    "POST /libraries/{id}/collections",
    "POST /libraries/{id}/metadata/refresh",
    "POST /libraries/{id}/mixes",
    "POST /libraries/{id}/organize",
    "POST /libraries/{id}/scan",
    "POST /libraries/{id}/stations",
    "POST /linked-copies/{id}/pause",
    "POST /linked-copies/{id}/resume",
    "POST /linked-servers",
    "POST /linked-servers/{id}/sync",
    "POST /matches/ai/run",
    "POST /matches/ai/validate",
    "POST /matches/check",
    "POST /metadata/refresh",
    "POST /models",
    "POST /models/local",
    "POST /models/catalog",
    "POST /models/{id}/test",
    "POST /monitored-artists",
    "POST /server/update",
    "POST /network-shares",
    "POST /network-shares/test",
    "POST /network-shares/{id}/check",
    "POST /optimized",
    "POST /organize/{run}/apply",
    "POST /organize/{run}/undo",
    "POST /quality-profiles",
    "POST /requests/{id}/accept",
    "POST /requests/{id}/refuse",
    "POST /server-links/codes",
    "POST /server/channels",
    "POST /server/channels/{id}/test",
    "POST /server/email/test",
    "POST /server/warnings/ack",
    "POST /server/whatsapp/link",
    "POST /settings/downloads/preview",
    "POST /assistant/apply",
    "POST /settings/scan-hook",
    "POST /settings/server/verify",
    "POST /users",
    "POST /wanted",
    "POST /wanted/search",
    "POST /wanted/{id}/search",
    "PUT /indexers/sources/{id}",
    "PUT /collections/{id}/items/{item}",
    "PUT /downloads/{id}/destination",
    "PUT /downloads/{id}/files",
    "PUT /downloads/{id}/limits",
    "PUT /downloads/{id}/position",
    "PUT /downloads/{id}/sharing",
    "PUT /integrations/{id}/people",
    "PUT /items/{id}/metadata/match",
    "PUT /items/{id}/monitoring",
    "PUT /items/{id}/rating",
    "PUT /libraries/{id}/access",
    "PUT /linked-servers/{id}/libraries/{library}",
    "PUT /matches/ai",
    "PUT /models/{id}",
    "PUT /assistant/settings",
    "PUT /optimized/libraries/{id}",
    "PUT /player/logo",
    "PUT /quality-profiles/{id}",
    "PUT /server-links/address",
    "PUT /server-links/{id}",
    "PUT /server/email",
    "PUT /settings/downloads",
    "PUT /settings/indexers",
    "PUT /settings/jobs",
    "PUT /settings/metadata",
    "PUT /settings/remote",
    "PUT /settings/server",
    "PUT /server/usage",
    "PUT /settings/subtitles",
    "PUT /stations/{id}/logo",
    "PUT /users/{id}/avatar",
];

/// Builds the API router. Routes are private unless registered in `public`.
pub fn router(state: AppState) -> Router<AppState> {
    let (public, private) = routes();
    let private = private.route_layer(middleware::from_fn_with_state(state.clone(), require_auth));

    let (router, mut doc) = OpenApiRouter::with_openapi(ApiDoc::openapi())
        .nest(PREFIX, public.merge(private))
        .split_for_parts();
    mark_scopes(&mut doc);

    let json = doc.to_json().expect("OpenAPI document serializes");
    let router = router
        .route(
            "/api/v1/openapi.json",
            get(move || async move { ([(header::CONTENT_TYPE, "application/json")], json) }),
        )
        // Unknown API paths get a problem-details 404, never the web UI.
        .merge(manager::routes())
        // A linked server's stream for apps that can't reach it: the session id is the authorization.
        .route(
            "/api/v1/linked-servers/{id}/relay/{*path}",
            get(linked::relay),
        )
        .route("/api", any(not_found))
        .route("/api/{*rest}", any(not_found));
    // MCP tools and the assistant call this same API with the caller's token (see `mcp`).
    let inner = router.clone().with_state(state.clone());
    let router = router.layer(axum::Extension(assistant::ApiRouter(inner.clone())));
    // The Subsonic API for music apps: each call signs in with its own parameters.
    let router = router.merge(crate::subsonic::routes());
    // The Jellyfin API for music apps: each call carries the token its sign-in gave.
    let router = router.merge(crate::jellyfin::routes());
    // Agents sign in through the browser (OAuth); a call without a token is told where.
    router.merge(crate::oauth::routes()).route(
        "/mcp",
        axum::routing::post(move |headers, body| crate::mcp::handle(inner.clone(), headers, body))
            .route_layer(middleware::from_fn_with_state(state, require_auth))
            .layer(middleware::from_fn(crate::oauth::challenge)),
    )
}

async fn not_found() -> ApiError {
    ApiError::NotFound
}

#[cfg(test)]
mod tests {
    #[test]
    fn extensions_come_out_in_one_order() {
        let admin_first = "{\n  \"x-admin\": true,\n  \"x-scope\": \"full\"\n}";
        let scope_first = "{\n  \"x-scope\": \"full\",\n  \"x-admin\": true\n}";
        assert_eq!(super::stable_extensions(admin_first), scope_first);
        assert_eq!(super::stable_extensions(scope_first), scope_first);
    }
}
