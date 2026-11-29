//! lithium-server: media library, acquisition and streaming server.

pub mod config;

/// Server version, from Cargo metadata.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
