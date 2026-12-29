//! What an admin's assistant may change on the server. Each write it would make is one of:
//! - a change in one of the groups an admin switches on or off (Server settings › AI models ›
//!   Assistant);
//! - one of the person's everyday actions (playlists, playback, ratings, their own requests);
//! - something it never does: sign-ins, tokens, link codes, AI models, its own settings, restores,
//!   updates and the person's own account.
//!
//! Deleting, settings and users wait for the person's Apply (a card under the answer).

use axum::http::Method;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::auth::{any_rule, everyday, reads};

/// The changes an admin lets the assistant make, one switch each.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum AssistantGroup {
    /// Pause, resume, remove, prioritize, grab a release, retry an import.
    Downloads,
    /// Approve or decline people's requests.
    Requests,
    /// The wanted list, monitoring, followed artists.
    Wanted,
    /// Scans, metadata refreshes, matches, organizing, jobs, collections, subtitles.
    Upkeep,
    /// The downloads settings and quality profiles.
    DownloadSettings,
    /// Indexers, and subtitle providers and languages.
    IndexersSubtitles,
    /// Accounts, invites and who sees which library.
    Users,
    /// Libraries, the server's settings, notifications, backups, linked servers and shares.
    LibrariesServer,
}

impl AssistantGroup {
    pub const ALL: [Self; 8] = [
        Self::Downloads,
        Self::Requests,
        Self::Wanted,
        Self::Upkeep,
        Self::DownloadSettings,
        Self::IndexersSubtitles,
        Self::Users,
        Self::LibrariesServer,
    ];

    /// Its name, as the settings show it.
    pub fn name(self) -> &'static str {
        match self {
            Self::Downloads => "Downloads",
            Self::Requests => "Requests",
            Self::Wanted => "Wanted list",
            Self::Upkeep => "Library upkeep",
            Self::DownloadSettings => "Download settings",
            Self::IndexersSubtitles => "Indexers & subtitles",
            Self::Users => "Users & access",
            Self::LibrariesServer => "Libraries & server",
        }
    }

    /// Its writes, as `METHOD path` with `*` for one path segment (see `auth::any_rule`).
    fn rules(self) -> &'static [&'static str] {
        match self {
            Self::Downloads => &[
                "* /downloads",
                "* /downloads/*",
                "* /downloads/*/*",
                "* /linked-copies/*",
                "* /linked-copies/*/*",
                "POST /items/*/copy",
            ],
            Self::Requests => &["POST /requests/*/accept", "POST /requests/*/refuse"],
            Self::Wanted => &[
                "* /wanted",
                "* /wanted/*",
                "* /wanted/*/*",
                "PUT /items/*/monitoring",
                "* /monitored-artists",
                "* /monitored-artists/*",
                "POST /libraries/*/titles",
            ],
            Self::Upkeep => &[
                "POST /libraries/*/scan",
                "POST /libraries/*/metadata/refresh",
                "POST /metadata/refresh",
                "POST /items/*/metadata/refresh",
                "POST /items/*/metadata/confirm",
                "PUT /items/*/metadata/match",
                "PATCH /items/*/metadata",
                "POST /items/*/lyrics",
                "POST /items/*/trailer",
                "* /matches/*",
                "* /matches/*/*",
                "POST /activity/*/*",
                "POST /libraries/*/organize",
                // Moves files to another library, as organizing does.
                "POST /items/move",
                "POST /organize/*/*",
                "* /optimized",
                "* /optimized/*",
                "* /optimized/*/*",
                "POST /libraries/*/collections",
                "* /collections/*",
                "* /collections/*/*/*",
                "POST /libraries/*/mixes",
                "* /mixes/*",
                "POST /libraries/*/stations",
                "* /stations/*",
                "* /stations/*/*",
                "POST /files/*/subtitles",
                "DELETE /files/*/subtitles/*",
                "* /playback/*/subtitles/*/*",
                "POST /server/warnings/ack",
            ],
            Self::DownloadSettings => &[
                "* /settings/downloads",
                "* /settings/downloads/*",
                "* /quality-profiles",
                "* /quality-profiles/*",
            ],
            Self::IndexersSubtitles => &[
                "* /indexers",
                "* /indexers/*",
                "* /indexers/*/*",
                "* /settings/indexers",
                "* /settings/subtitles",
            ],
            Self::Users => &[
                "* /users",
                "* /users/*",
                "* /users/*/*",
                "* /invites",
                "* /invites/*",
                "PUT /libraries/*/access",
            ],
            Self::LibrariesServer => &[
                "POST /libraries",
                "PATCH /libraries/*",
                "DELETE /libraries/*",
                "PUT /libraries/*/languages",
                "* /settings/server",
                "* /settings/server/*",
                "* /settings/remote",
                "* /settings/metadata",
                "* /settings/jobs",
                "* /player/logo",
                "* /server/email",
                "* /server/email/*",
                "* /server/channels",
                "* /server/channels/*",
                "* /server/channels/*/*",
                "* /server/backups",
                "* /server/backups/*",
                "* /server/backups/*/*",
                "DELETE /server/whatsapp",
                "* /linked-servers",
                "* /linked-servers/*",
                "* /linked-servers/*/*",
                "* /linked-servers/*/*/*",
                "* /server-links/*",
                "* /federation/*",
                "* /network-shares",
                "* /network-shares/*",
                "* /network-shares/*/*",
                "* /connections",
                "* /connections/*",
                "* /connections/*/*",
                "* /integrations",
                "* /integrations/*",
                "* /integrations/*/*",
                "* /integrations/*/*/*",
            ],
        }
    }

    /// Settings and users: each change waits for the person's Apply.
    fn confirmed(self) -> bool {
        matches!(
            self,
            Self::DownloadSettings | Self::IndexersSubtitles | Self::Users | Self::LibrariesServer
        )
    }
}

/// Writes the assistant never makes, whatever the switches: sign-ins, secrets (tokens, link
/// codes, hook secrets, AI models' keys, backups to download), its own settings, restores and
/// updates, the person's own account and what only their device does.
const NEVER: &[&str] = &[
    "* /assistant",
    "* /assistant/*",
    "* /auth/*",
    "POST /setup",
    "POST /join/*",
    "* /links",
    "* /links/*",
    "* /me",
    "* /me/*",
    "* /me/*/*",
    "* /me/*/*/*",
    "* /models",
    "* /models/*",
    "* /models/*/*",
    "* /models/*/*/*",
    "* /server/update",
    // What the server sends Lithium is the owner's own choice.
    "* /server/usage",
    "* /server/restore/*",
    "POST /server/backups/*/download",
    "POST /server-links/codes",
    // An agent's sign-in gives it a token: only the person approves it, in the browser.
    "* /oauth/*",
    "* /oauth/*/*",
    "* /oauth/*/*/*",
    "* /integrations/plex/pin",
    "POST /server/whatsapp/link",
    "* /settings/scan-hook",
    "POST /hooks/scan",
    "POST /items/*/download",
    "* /offline/*",
    "* /offline/*/*",
    "* /offline/*/*/*",
    "* /together",
    "* /together/*",
    "* /together/*/*",
    "POST /sonic/path",
    // Only the player reports what it waited for.
    "POST /playback/*/waits",
    // It has no files to upload.
    "* /imports",
    "* /imports/*",
    "* /imports/*/*",
    "* /imports/*/*/*",
];

/// Writes that only check or preview: they run without a card (their group still must be on).
const CHECKS: &[&str] = &[
    "POST /settings/downloads/preview",
    "POST /downloads/torrent/inspect",
    "POST /indexers/*/test",
    "POST /indexers/catalog/refresh",
    "POST /network-shares/test",
    "POST /network-shares/*/check",
    "POST /server/backups/test",
    "POST /server/backups/*/verify",
    "POST /server/email/test",
    "POST /server/channels/*/test",
    "POST /connections/*/check",
    "POST /integrations/*/test",
    "POST /settings/server/verify",
];

/// Writes that delete without the `DELETE` method: they wait for Apply too.
const DELETING: &[&str] = &["POST /downloads/remove-finished", "POST /organize/*/apply"];

/// What the assistant does with a call.
#[derive(Debug, PartialEq, Eq)]
pub enum Decision {
    /// It runs now.
    Run,
    /// It waits for the person's Apply.
    Confirm,
    /// It never runs, for this reason (said to the model, and to the person on Apply).
    Refuse(String),
}

fn writes(method: &Method) -> bool {
    !matches!(*method, Method::GET | Method::HEAD | Method::OPTIONS)
}

fn group_of(method: &Method, path: &str) -> Option<AssistantGroup> {
    AssistantGroup::ALL
        .into_iter()
        .find(|g| any_rule(g.rules(), method, path))
}

/// What an admin's assistant does with `method` on `path` (under `/api/v1`, its query allowed)
/// when the groups `allowed` are on.
pub fn decide(method: &Method, path: &str, allowed: &[AssistantGroup]) -> Decision {
    let path = path.split('?').next().unwrap_or(path);
    if writes(method) && any_rule(NEVER, method, path) {
        return Decision::Refuse(
            "The assistant never does this (sign-ins, tokens, link codes, AI models, its own \
             settings, restores, updates, a person's own account): it's done in the app."
                .into(),
        );
    }
    if reads(method, path) {
        return Decision::Run;
    }
    let confirm = *method == Method::DELETE || any_rule(DELETING, method, path);
    if let Some(group) = group_of(method, path) {
        if !allowed.contains(&group) {
            return Decision::Refuse(format!(
                "“{}” is turned off for the assistant: an admin turns it on in Server settings › \
                 AI models › Assistant.",
                group.name()
            ));
        }
        let check = any_rule(CHECKS, method, path);
        return if !check && (confirm || group.confirmed()) {
            Decision::Confirm
        } else {
            Decision::Run
        };
    }
    if everyday(method, path) {
        return if confirm {
            Decision::Confirm
        } else {
            Decision::Run
        };
    }
    Decision::Refuse(format!(
        "The assistant doesn't make this change ({method} {path}): it's done in the app."
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use AssistantGroup::*;

    fn all() -> Vec<AssistantGroup> {
        AssistantGroup::ALL.to_vec()
    }

    #[test]
    fn every_write_of_the_api_is_in_a_group_or_never_on_purpose() {
        let doc: serde_json::Value = serde_json::from_str(&crate::api::openapi_document()).unwrap();
        let mut unplaced = Vec::new();
        for (path, item) in doc["paths"].as_object().unwrap() {
            let relative = path.strip_prefix(crate::api::PREFIX).unwrap_or(path);
            // `{id}` stands for one segment, as `*` does in the rules.
            let concrete: String = relative
                .split('/')
                .map(|s| if s.starts_with('{') { "x" } else { s })
                .collect::<Vec<_>>()
                .join("/");
            for method in ["post", "put", "patch", "delete"] {
                if item.get(method).is_none() {
                    continue;
                }
                let method = Method::from_bytes(method.to_uppercase().as_bytes()).unwrap();
                let placed = reads(&method, &concrete)
                    || any_rule(NEVER, &method, &concrete)
                    || group_of(&method, &concrete).is_some()
                    || everyday(&method, &concrete);
                if !placed {
                    unplaced.push(format!("{method} {relative}"));
                }
            }
        }
        assert!(
            unplaced.is_empty(),
            "put these in a group of assistant_admin.rs, or in NEVER: {unplaced:?}"
        );
    }

    #[test]
    fn changes_run_wait_or_are_refused() {
        let post = Method::POST;
        let cases = [
            (Method::GET, "/downloads", Decision::Run),
            (post.clone(), "/downloads/4/pause", Decision::Run),
            (post.clone(), "/requests/2/accept", Decision::Run),
            (post.clone(), "/libraries/1/scan", Decision::Run),
            (post.clone(), "/playlists", Decision::Run),
            (
                Method::DELETE,
                "/downloads/4?delete_files=true",
                Decision::Confirm,
            ),
            (
                post.clone(),
                "/downloads/remove-finished",
                Decision::Confirm,
            ),
            (Method::PUT, "/settings/downloads", Decision::Confirm),
            (post.clone(), "/settings/downloads/preview", Decision::Run),
            (Method::PATCH, "/users/3", Decision::Confirm),
            (Method::PUT, "/libraries/2/access", Decision::Confirm),
            (Method::DELETE, "/playlists/9", Decision::Confirm),
        ];
        for (method, path, expected) in cases {
            assert_eq!(decide(&method, path, &all()), expected, "{method} {path}");
        }
        for (method, path) in [
            (post.clone(), "/me/tokens"),
            (Method::DELETE, "/me/tokens/1"),
            (post.clone(), "/server/update"),
            (post.clone(), "/server/restore/apply"),
            (post.clone(), "/assistant/apply"),
            (post.clone(), "/assistant"),
            (Method::PUT, "/assistant/settings"),
            (Method::PUT, "/models/1"),
            (post.clone(), "/server-links/codes"),
            (post.clone(), "/server/backups/b.zip/download"),
        ] {
            assert!(
                matches!(decide(&method, path, &all()), Decision::Refuse(_)),
                "{method} {path}"
            );
        }
        // A group turned off refuses; the others still work.
        let no_downloads: Vec<_> = all().into_iter().filter(|g| *g != Downloads).collect();
        assert!(matches!(
            decide(&post, "/downloads/4/pause", &no_downloads),
            Decision::Refuse(why) if why.contains("Downloads")
        ));
        assert_eq!(
            decide(&post, "/libraries/1/scan", &no_downloads),
            Decision::Run
        );
    }
}
