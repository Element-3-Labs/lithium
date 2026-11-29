//! SQLite storage: connection pool, migrations and server identity.

use std::path::Path;
use std::time::Duration;

use anyhow::{Context, Result};
use serde::Serialize;
use sqlx::SqlitePool;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};

pub const DATABASE_FILE_NAME: &str = "lithium.db";

/// Opens (creating if needed) the database in `data_dir` and applies pending migrations.
pub async fn open(data_dir: &Path) -> Result<SqlitePool> {
    let path = data_dir.join(DATABASE_FILE_NAME);
    let options = SqliteConnectOptions::new()
        .filename(&path)
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .synchronous(SqliteSynchronous::Normal)
        .foreign_keys(true)
        .busy_timeout(Duration::from_secs(5));
    let pool = SqlitePoolOptions::new()
        .connect_with(options)
        .await
        .with_context(|| format!("cannot open database {}", path.display()))?;
    sqlx::migrate!()
        .run(&pool)
        .await
        .context("database migration failed")?;
    Ok(pool)
}

/// Stable identity of this server, created on first start.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Identity {
    pub server_id: String,
    /// Display name at startup; renaming updates the database (see `api::server_settings`).
    pub name: String,
    /// Public key of the server keypair in `data_dir`, z-base-32.
    pub public_key: String,
}

/// Returns the server identity, creating it (and the keypair in `data_dir`) on first call.
pub async fn identity(pool: &SqlitePool, data_dir: &Path) -> Result<Identity> {
    let public_key = crate::identity::ServerKey::load_or_create(data_dir)?.public_key();
    sqlx::query(
        "INSERT INTO server_identity (id, server_id, name, created_at)
         VALUES ('self', ?, ?, datetime('now'))
         ON CONFLICT (id) DO NOTHING",
    )
    .bind(uuid::Uuid::new_v4().to_string())
    .bind(default_server_name())
    .execute(pool)
    .await
    .context("cannot create server identity")?;

    let (server_id, name) = sqlx::query_as::<_, (String, String)>(
        "SELECT server_id, name FROM server_identity WHERE id = 'self'",
    )
    .fetch_one(pool)
    .await
    .context("cannot read server identity")?;
    Ok(Identity {
        server_id,
        name,
        public_key,
    })
}

/// The machine's hostname without its domain (`mac.home` → `mac`), or "Lithium".
fn default_server_name() -> String {
    server_name_from(&gethostname::gethostname().to_string_lossy())
}

fn server_name_from(hostname: &str) -> String {
    let host = hostname.split('.').next().unwrap_or_default().trim();
    if host.is_empty() {
        "Lithium".into()
    } else {
        host.into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn fresh_dir_creates_database_and_applies_migrations() {
        let dir = tempfile::tempdir().unwrap();
        let pool = open(dir.path()).await.unwrap();
        assert!(dir.path().join(DATABASE_FILE_NAME).exists());
        let (tables,): (i64,) = sqlx::query_as(
            "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = 'server_identity'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(tables, 1);
    }

    #[tokio::test]
    async fn restart_keeps_identity_and_migrations() {
        let dir = tempfile::tempdir().unwrap();
        let pool = open(dir.path()).await.unwrap();
        let first = identity(&pool, dir.path()).await.unwrap();
        pool.close().await;

        let pool = open(dir.path()).await.unwrap();
        assert_eq!(identity(&pool, dir.path()).await.unwrap(), first);
        let (applied,): (i64,) = sqlx::query_as("SELECT count(*) FROM _sqlx_migrations")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(applied as usize, sqlx::migrate!().migrations.len());
    }

    #[tokio::test]
    async fn different_data_dirs_get_different_ids() {
        let (a, b) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let id_a = identity(&open(a.path()).await.unwrap(), a.path())
            .await
            .unwrap();
        let id_b = identity(&open(b.path()).await.unwrap(), b.path())
            .await
            .unwrap();
        assert_ne!(id_a.server_id, id_b.server_id);
        assert_ne!(id_a.public_key, id_b.public_key);
    }

    #[test]
    fn server_name_drops_the_domain() {
        assert_eq!(server_name_from("mac.home"), "mac");
        assert_eq!(server_name_from("MacBook-Pro.local"), "MacBook-Pro");
        assert_eq!(server_name_from("nas"), "nas");
        assert_eq!(server_name_from(""), "Lithium");
        assert_eq!(server_name_from(".lan"), "Lithium");
        assert!(!default_server_name().is_empty());
    }
}
