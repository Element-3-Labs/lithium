//! SQLite storage: connection pool, migrations and server identity.

use std::path::Path;
use std::time::Duration;

use anyhow::{Context, Result};
use serde::Serialize;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{ConnectOptions, Connection, SqlitePool};

pub const DATABASE_FILE_NAME: &str = "lithium.db";

/// The migrations this server knows.
pub static MIGRATOR: sqlx::migrate::Migrator = sqlx::migrate!();

/// Opens (creating if needed) the database in `data_dir` and applies pending migrations.
pub async fn open(data_dir: &Path) -> Result<SqlitePool> {
    let path = data_dir.join(DATABASE_FILE_NAME);
    let options = SqliteConnectOptions::new()
        .filename(&path)
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .synchronous(SqliteSynchronous::Normal)
        .busy_timeout(Duration::from_secs(5));
    migrate(options.clone().foreign_keys(false), data_dir)
        .await
        .with_context(|| format!("database migration failed ({})", path.display()))?;
    SqlitePoolOptions::new()
        .connect_with(options.foreign_keys(true))
        .await
        .with_context(|| format!("cannot open database {}", path.display()))
}

/// Applies migrations on one connection with foreign keys off, as SQLite requires for table
/// rebuilds (dropping a referenced table would otherwise cascade-delete its children), then
/// checks that every reference is still valid.
async fn migrate(options: SqliteConnectOptions, data_dir: &Path) -> Result<()> {
    let mut conn = options.connect().await?;
    if let Some(copy) = before_upgrade(&mut conn, data_dir)
        .await
        .context("couldn't back up the database before upgrading it, so it was left as it was")?
    {
        tracing::info!(copy = %copy.display(), "backed up the database before upgrading it");
    }
    MIGRATOR.run(&mut conn).await?;
    let broken: Vec<(String,)> = sqlx::query_as("SELECT \"table\" FROM pragma_foreign_key_check")
        .fetch_all(&mut conn)
        .await?;
    anyhow::ensure!(broken.is_empty(), "broken references in {broken:?}");
    conn.close().await?;
    Ok(())
}

/// How many copies made before upgrades are kept.
const KEEP_BEFORE_UPGRADE: usize = 3;

/// When an existing database has migrations to apply, copies it and the keys to
/// `backups/before-<version>-<date>/` first (keeping the last 3), so an upgrade can be undone.
async fn before_upgrade(
    conn: &mut sqlx::SqliteConnection,
    data_dir: &Path,
) -> Result<Option<std::path::PathBuf>> {
    let (tracked,): (i64,) = sqlx::query_as(
        "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = '_sqlx_migrations'",
    )
    .fetch_one(&mut *conn)
    .await?;
    if tracked == 0 {
        return Ok(None);
    }
    let applied: Vec<(i64,)> = sqlx::query_as("SELECT version FROM _sqlx_migrations")
        .fetch_all(&mut *conn)
        .await?;
    let applied: std::collections::HashSet<i64> = applied.into_iter().map(|(v,)| v).collect();
    let pending = MIGRATOR
        .iter()
        .any(|m| m.migration_type.is_up_migration() && !applied.contains(&m.version));
    if applied.is_empty() || !pending {
        return Ok(None);
    }
    let backups = data_dir.join("backups");
    let dir = backups.join(format!(
        "before-{}-{}",
        crate::VERSION,
        chrono::Local::now().format("%Y-%m-%d-%H%M%S")
    ));
    std::fs::create_dir_all(&dir)?;
    let db = dir.join(DATABASE_FILE_NAME);
    sqlx::query("VACUUM INTO ?")
        .bind(db.to_string_lossy().as_ref())
        .execute(&mut *conn)
        .await?;
    for key in ["identity.key", "secrets.key"] {
        let from = data_dir.join(key);
        if from.exists() {
            std::fs::copy(&from, dir.join(key))?;
        }
    }
    // Keep the newest few.
    let mut old: Vec<_> = std::fs::read_dir(&backups)?
        .filter_map(|e| e.ok())
        .filter(|e| e.file_name().to_string_lossy().starts_with("before-") && e.path().is_dir())
        .filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path())))
        .collect();
    old.sort();
    for (_, path) in old.iter().rev().skip(KEEP_BEFORE_UPGRADE) {
        std::fs::remove_dir_all(path)?;
    }
    Ok(Some(dir))
}

/// Starts a write transaction. `BEGIN IMMEDIATE` takes the write lock up front, so the busy
/// timeout applies; a deferred transaction that reads first can't upgrade while another
/// connection writes and fails with "database is locked" at once.
pub async fn begin_write(
    pool: &SqlitePool,
) -> Result<sqlx::Transaction<'static, sqlx::Sqlite>, sqlx::Error> {
    pool.begin_with("BEGIN IMMEDIATE").await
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

/// A server name as typed, trimmed; None unless it is 1 to 100 characters.
pub fn clean_name(name: &str) -> Option<&str> {
    let name = name.trim();
    (1..=100).contains(&name.chars().count()).then_some(name)
}

/// Renames the server; `name` comes from `clean_name`.
pub async fn set_name(pool: &SqlitePool, name: &str) -> Result<()> {
    sqlx::query("UPDATE server_identity SET name = ? WHERE id = 'self'")
        .bind(name)
        .execute(pool)
        .await
        .context("cannot rename the server")?;
    Ok(())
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

    /// A database from an older server: migration 1 applied, the rest pending.
    async fn older_database(dir: &Path) {
        let path = dir.join(DATABASE_FILE_NAME);
        let mut conn = SqliteConnectOptions::new()
            .filename(&path)
            .create_if_missing(true)
            .connect()
            .await
            .unwrap();
        let first = MIGRATOR.iter().next().unwrap().version;
        sqlx::query("CREATE TABLE _sqlx_migrations (version BIGINT PRIMARY KEY, description TEXT, installed_on TEXT, success BOOLEAN, checksum BLOB, execution_time BIGINT)")
            .execute(&mut conn).await.unwrap();
        sqlx::query(
            "INSERT INTO _sqlx_migrations (version, description, success) VALUES (?, 'old', 1)",
        )
        .bind(first)
        .execute(&mut conn)
        .await
        .unwrap();
        conn.close().await.unwrap();
        std::fs::write(dir.join("identity.key"), b"id").unwrap();
    }

    #[tokio::test]
    async fn backs_up_before_an_upgrade_and_keeps_three() {
        let dir = tempfile::tempdir().unwrap();
        older_database(dir.path()).await;
        let path = dir.path().join(DATABASE_FILE_NAME);
        let backups = dir.path().join("backups");
        for i in 0..4 {
            // Each start that upgrades makes a copy; names differ by the second.
            let mut conn = SqliteConnectOptions::new()
                .filename(&path)
                .connect()
                .await
                .unwrap();
            let copy = before_upgrade(&mut conn, dir.path())
                .await
                .unwrap()
                .unwrap();
            assert!(copy.join(DATABASE_FILE_NAME).exists() && copy.join("identity.key").exists());
            if i < 3 {
                tokio::time::sleep(Duration::from_millis(1100)).await;
            }
        }
        assert_eq!(
            std::fs::read_dir(&backups).unwrap().count(),
            KEEP_BEFORE_UPGRADE
        );

        // Up to date: no copy.
        let fresh = tempfile::tempdir().unwrap();
        open(fresh.path()).await.unwrap().close().await;
        let mut conn = SqliteConnectOptions::new()
            .filename(fresh.path().join(DATABASE_FILE_NAME))
            .connect()
            .await
            .unwrap();
        assert!(
            before_upgrade(&mut conn, fresh.path())
                .await
                .unwrap()
                .is_none()
        );
        assert!(!fresh.path().join("backups").exists());
    }

    #[tokio::test]
    async fn a_failed_copy_stops_the_start_and_leaves_the_database() {
        let dir = tempfile::tempdir().unwrap();
        older_database(dir.path()).await;
        std::fs::write(dir.path().join("backups"), b"not a folder").unwrap();
        let err = open(dir.path()).await.unwrap_err();
        assert!(
            format!("{err:#}").contains("back up the database"),
            "{err:#}"
        );
        let mut conn = SqliteConnectOptions::new()
            .filename(dir.path().join(DATABASE_FILE_NAME))
            .connect()
            .await
            .unwrap();
        let (applied,): (i64,) = sqlx::query_as("SELECT count(*) FROM _sqlx_migrations")
            .fetch_one(&mut conn)
            .await
            .unwrap();
        assert_eq!(applied, 1);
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

    /// Upgrading to 0009 rebuilds `users` without losing sessions, grants or watch state.
    #[tokio::test]
    async fn users_rebuild_keeps_related_rows_and_backfills_uids() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(DATABASE_FILE_NAME);
        let options = SqliteConnectOptions::new()
            .filename(&path)
            .create_if_missing(true)
            .foreign_keys(true);
        let pool = SqlitePoolOptions::new()
            .connect_with(options)
            .await
            .unwrap();
        let mut before = sqlx::migrate!();
        before.migrations = before
            .migrations
            .iter()
            .filter(|m| m.version < 9)
            .cloned()
            .collect::<Vec<_>>()
            .into();
        before.run(&pool).await.unwrap();
        for statement in [
            "INSERT INTO users (id, username, display_name, password_hash, role, created_at)
             VALUES (1, 'owner', 'Owner', 'h', 'owner', 'x'), (2, 'kid', 'Kid', 'h', 'user', 'x')",
            "INSERT INTO sessions (user_id, name, token_hash, created_at, last_used_at) VALUES (2, 'tv', 'th', 'x', 'x')",
            "INSERT INTO libraries (id, name, kind, created_at) VALUES (1, 'Movies', 'movies', 'x')",
            "INSERT INTO library_access (library_id, user_id) VALUES (1, 2)",
        ] {
            sqlx::query(statement).execute(&pool).await.unwrap();
        }
        pool.close().await;

        let pool = open(dir.path()).await.unwrap();
        let count = |sql: &'static str| {
            let pool = pool.clone();
            async move {
                sqlx::query_as::<_, (i64,)>(sql)
                    .fetch_one(&pool)
                    .await
                    .unwrap()
                    .0
            }
        };
        assert_eq!(
            count("SELECT count(*) FROM sessions WHERE user_id = 2").await,
            1
        );
        assert_eq!(
            count("SELECT count(*) FROM library_access WHERE user_id = 2").await,
            1
        );
        assert_eq!(
            count("SELECT count(DISTINCT uid) FROM users WHERE kind = 'local'").await,
            2
        );
        assert_eq!(
            count("SELECT count(*) FROM pragma_foreign_key_check").await,
            0
        );
        let (fk,): (i64,) = sqlx::query_as("PRAGMA foreign_keys")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(fk, 1, "foreign keys are back on");
    }

    /// Concurrent read-then-write transactions wait for each other instead of failing.
    #[tokio::test]
    async fn write_transactions_do_not_fail_when_concurrent() {
        let dir = tempfile::tempdir().unwrap();
        let pool = open(dir.path()).await.unwrap();
        sqlx::query("INSERT INTO settings (key, value) VALUES ('n', '0')")
            .execute(&pool)
            .await
            .unwrap();
        let tasks: Vec<_> = (0..8)
            .map(|_| {
                let pool = pool.clone();
                tokio::spawn(async move {
                    let mut tx = begin_write(&pool).await?;
                    let n: String =
                        sqlx::query_scalar("SELECT value FROM settings WHERE key = 'n'")
                            .fetch_one(&mut *tx)
                            .await?;
                    tokio::time::sleep(Duration::from_millis(5)).await;
                    sqlx::query("UPDATE settings SET value = ? WHERE key = 'n'")
                        .bind((n.parse::<i64>().unwrap() + 1).to_string())
                        .execute(&mut *tx)
                        .await?;
                    tx.commit().await
                })
            })
            .collect();
        for task in tasks {
            task.await.unwrap().unwrap();
        }
        let n: String = sqlx::query_scalar("SELECT value FROM settings WHERE key = 'n'")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(n, "8", "no lost updates");
    }

    #[test]
    fn names_are_trimmed_and_1_to_100_characters() {
        assert_eq!(clean_name("  Living room "), Some("Living room"));
        assert_eq!(clean_name("   "), None);
        assert_eq!(clean_name(&"é".repeat(100)), Some("é".repeat(100).as_str()));
        assert_eq!(clean_name(&"a".repeat(101)), None);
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
