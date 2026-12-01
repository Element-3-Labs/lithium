//! Integration tests, one module per area, built as a single binary so they link once.

mod common;

mod api;
mod auth;
mod discovery;
mod downloads;
mod events;
mod federation;
mod home;
mod indexers;
mod invites;
mod libraries;
mod library_sort;
mod links;
mod metadata;
mod monitoring;
mod organize;
mod parental;
mod playable;
mod playback;
mod private_indexers;
mod profiles;
mod remote;
mod requests;
mod scan;
mod search;
mod server_settings;
mod smb;
mod startup;
mod stats;
mod streaming;
mod subtitles;
mod thumbnails;
mod transcode;
mod ui;
mod users;
