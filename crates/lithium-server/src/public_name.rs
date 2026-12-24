//! The server's public name: a domain the owner controls, proven with the DNS TXT record
//! `_lithium.<domain>` = `lithium=1 key=<public key>` (no central directory involved).

use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use std::time::Duration;

use anyhow::Result;
use hickory_resolver::proto::rr::RData;
use serde::Serialize;
use sqlx::SqlitePool;
use utoipa::ToSchema;

use crate::auth::NOW;
use crate::error::ApiError;
use crate::metadata::{set_setting, setting};

pub const SETTING_NAME: &str = "public_name";
pub const SETTING_STATUS: &str = "public_name_status";
pub const SETTING_CHECKED_AT: &str = "public_name_checked_at";
/// How often a configured name is checked again.
pub const RECHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);

type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// TXT lookups, behind a trait so tests can answer without real DNS.
pub trait TxtLookup: Send + Sync {
    /// The TXT strings at `name`; empty when the name or record does not exist.
    /// An error means DNS could not be asked.
    fn txt<'a>(&'a self, name: &'a str) -> BoxFuture<'a, Result<Vec<String>>>;
}

/// Asks the system's DNS resolvers.
pub struct SystemDns;

impl TxtLookup for SystemDns {
    fn txt<'a>(&'a self, name: &'a str) -> BoxFuture<'a, Result<Vec<String>>> {
        Box::pin(async move {
            // Built per lookup: lookups are rare, and this picks up network changes.
            let resolver = hickory_resolver::TokioResolver::builder_tokio()?.build()?;
            match resolver.txt_lookup(format!("{name}.")).await {
                Ok(lookup) => Ok(lookup
                    .answers()
                    .iter()
                    .filter_map(|record| match &record.data {
                        RData::TXT(txt) => Some(
                            txt.txt_data
                                .iter()
                                .map(|part| String::from_utf8_lossy(part))
                                .collect(),
                        ),
                        _ => None,
                    })
                    .collect()),
                Err(e) if e.is_no_records_found() || e.is_nx_domain() => Ok(Vec::new()),
                Err(e) => Err(e.into()),
            }
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    /// No public name configured.
    Unset,
    /// The record carries this server's key.
    Verified,
    /// A Lithium record exists but carries another key.
    Mismatch,
    /// No Lithium record at `_lithium.<name>` (yet).
    Missing,
    /// DNS could not be reached; try again later.
    Unreachable,
}

impl Status {
    fn as_str(self) -> &'static str {
        match self {
            Status::Unset => "unset",
            Status::Verified => "verified",
            Status::Mismatch => "mismatch",
            Status::Missing => "missing",
            Status::Unreachable => "unreachable",
        }
    }

    fn parse(value: &str) -> Self {
        match value {
            "verified" => Status::Verified,
            "mismatch" => Status::Mismatch,
            "unreachable" => Status::Unreachable,
            _ => Status::Missing,
        }
    }
}

/// The DNS name holding the record for `name`.
pub fn record_name(name: &str) -> String {
    format!("_lithium.{name}")
}

/// The record value proving this server owns a name.
pub fn record_value(public_key: &str) -> String {
    format!("lithium=1 key={public_key}")
}

/// The key in a Lithium TXT value (`lithium=1 key=<key>`, any order, extra fields ignored).
pub fn parse_record(value: &str) -> Option<&str> {
    let mut fields = value.split_whitespace();
    let mut is_lithium = false;
    let mut key = None;
    for field in fields.by_ref() {
        match field.split_once('=') {
            Some(("lithium", "1")) => is_lithium = true,
            Some(("key", k)) if !k.is_empty() => key = Some(k),
            _ => {}
        }
    }
    key.filter(|_| is_lithium)
}

/// Normalizes and checks a domain name: lowercase, no trailing dot, at least two labels of
/// letters, digits and inner hyphens, at most 253 characters.
pub fn validate_name(name: &str) -> Result<String, ApiError> {
    let name = name.trim().trim_end_matches('.').to_ascii_lowercase();
    let labels: Vec<&str> = name.split('.').collect();
    let valid = name.len() <= 253
        && labels.len() >= 2
        && labels.iter().all(|label| {
            (1..=63).contains(&label.len())
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
        });
    if valid {
        Ok(name)
    } else {
        Err(ApiError::BadRequest(
            "public name must be a domain name such as den.example.com".into(),
        ))
    }
}

/// The key published for `name`, if any (first Lithium record wins).
pub async fn resolve(dns: &dyn TxtLookup, name: &str) -> Result<Option<String>> {
    let records = dns.txt(&record_name(name)).await?;
    Ok(records
        .iter()
        .find_map(|value| parse_record(value))
        .map(str::to_owned))
}

/// Checks the configured name against `public_key` and stores the result.
pub async fn check(db: &SqlitePool, dns: &dyn TxtLookup, public_key: &str) -> Result<Status> {
    let Some(name) = setting(db, SETTING_NAME).await? else {
        return Ok(Status::Unset);
    };
    let status = match resolve(dns, &name).await {
        Ok(Some(key)) if key == public_key => Status::Verified,
        Ok(Some(_)) => Status::Mismatch,
        Ok(None) => Status::Missing,
        Err(e) => {
            tracing::warn!(name, error = format!("{e:#}"), "cannot check public name");
            Status::Unreachable
        }
    };
    set_setting(db, SETTING_STATUS, Some(status.as_str())).await?;
    let (now,): (String,) = sqlx::query_as(sqlx::AssertSqlSafe(format!("SELECT {NOW}")))
        .fetch_one(db)
        .await?;
    set_setting(db, SETTING_CHECKED_AT, Some(&now)).await?;
    Ok(status)
}

/// The stored name, status and last check time.
pub async fn current(db: &SqlitePool) -> Result<(Option<String>, Status, Option<String>)> {
    let name = setting(db, SETTING_NAME).await?;
    let status = match &name {
        None => Status::Unset,
        Some(_) => setting(db, SETTING_STATUS)
            .await?
            .map_or(Status::Missing, |s| Status::parse(&s)),
    };
    Ok((name, status, setting(db, SETTING_CHECKED_AT).await?))
}

/// Re-checks the configured name every [`RECHECK_EVERY`], starting now.
pub fn spawn_rechecks(db: SqlitePool, dns: Arc<dyn TxtLookup>, public_key: String) {
    tokio::spawn(async move {
        let mut every = tokio::time::interval(RECHECK_EVERY);
        loop {
            every.tick().await;
            if let Err(e) = check(&db, dns.as_ref(), &public_key).await {
                tracing::warn!(error = format!("{e:#}"), "public name check failed");
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn record_round_trip() {
        let value = record_value("abc");
        assert_eq!(value, "lithium=1 key=abc");
        assert_eq!(parse_record(&value), Some("abc"));
        assert_eq!(parse_record("key=abc  lithium=1 extra=x"), Some("abc"));
        assert_eq!(parse_record("key=abc"), None);
        assert_eq!(parse_record("lithium=2 key=abc"), None);
        assert_eq!(parse_record("lithium=1 key="), None);
        assert_eq!(parse_record("v=spf1 -all"), None);
    }

    #[test]
    fn names_are_normalized_and_checked() {
        assert_eq!(
            validate_name(" Den.Example.COM. ").unwrap(),
            "den.example.com"
        );
        assert_eq!(
            validate_name("xn--bcher-kva.ch").unwrap(),
            "xn--bcher-kva.ch"
        );
        for bad in [
            "",
            "localhost",
            "den..example.com",
            "-den.example.com",
            "den-.example.com",
            "den example.com",
            "den_x.example.com",
            "https://den.example.com",
            &format!("{}.com", "a".repeat(64)),
            &format!("{}com", "a.".repeat(127)),
        ] {
            assert!(validate_name(bad).is_err(), "{bad}");
        }
    }
}
