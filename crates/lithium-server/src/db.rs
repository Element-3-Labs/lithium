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
    pub name: String,
}

/// Returns the server identity, creating it on first call.
pub async fn identity(pool: &SqlitePool) -> Result<Identity> {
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
    Ok(Identity { server_id, name })
}

/// The machine's hostname without a `.local` suffix, or "Lithium".
fn default_server_name() -> String {
    let host = gethostname::gethostname().to_string_lossy().into_owned();
    let host = host.strip_suffix(".local").unwrap_or(&host).trim();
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
        let first = identity(&pool).await.unwrap();
        pool.close().await;

        let pool = open(dir.path()).await.unwrap();
        assert_eq!(identity(&pool).await.unwrap(), first);
        let (applied,): (i64,) = sqlx::query_as("SELECT count(*) FROM _sqlx_migrations")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(applied, 1);
    }

    #[tokio::test]
    async fn different_data_dirs_get_different_ids() {
        let (a, b) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let id_a = identity(&open(a.path()).await.unwrap()).await.unwrap();
        let id_b = identity(&open(b.path()).await.unwrap()).await.unwrap();
        assert_ne!(id_a.server_id, id_b.server_id);
    }

    #[test]
    fn server_name_is_never_empty_or_dot_local() {
        let name = default_server_name();
        assert!(!name.is_empty());
        assert!(!name.ends_with(".local"));
    }
}
