//! Where backups go: a folder (local or on a network share), S3-compatible storage, WebDAV or
//! SFTP.

use std::path::Path;
use std::sync::Arc;

use anyhow::{Context, Result};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::share::{self, Shares};

/// A destination's settings; its secret (password or key) is kept apart, sealed.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema, PartialEq)]
#[schema(as = BackupDestination)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Config {
    /// A local folder or a folder on a network share (`smb://…`).
    Folder { path: String },
    /// S3-compatible storage; the secret is the secret access key.
    S3 {
        /// `https://s3.eu-central-1.amazonaws.com`, `http://nas:9000`, …
        endpoint: String,
        /// Empty: `us-east-1`.
        #[serde(default)]
        region: String,
        bucket: String,
        /// A folder in the bucket, if any.
        #[serde(default)]
        prefix: String,
        key_id: String,
    },
    /// A WebDAV folder (`https://host/remote.php/dav/files/me/backups`); the secret is the password.
    Webdav {
        url: String,
        #[serde(default)]
        user: String,
    },
    /// A folder over SFTP; the secret is the password or a private key (OpenSSH or PEM text).
    Sftp {
        host: String,
        #[serde(default = "ssh_port")]
        port: u16,
        user: String,
        path: String,
        /// The server's key (SHA-256 fingerprint), trusted when the destination was tested.
        #[serde(default)]
        host_key: Option<String>,
    },
}

fn ssh_port() -> u16 {
    22
}

fn http_url(url: &str, what: &str) -> Result<reqwest::Url> {
    let parsed = reqwest::Url::parse(url.trim())
        .ok()
        .filter(|u| matches!(u.scheme(), "http" | "https") && u.host_str().is_some());
    parsed.with_context(|| format!("The {what} must be a full http:// or https:// address"))
}

impl Config {
    /// The folder, for a folder destination.
    pub fn folder(&self) -> Option<String> {
        match self {
            Self::Folder { path } => Some(path.clone()),
            _ => None,
        }
    }

    /// Checks the settings alone (no connection).
    pub fn validate(&self) -> Result<()> {
        match self {
            Self::Folder { path } => {
                anyhow::ensure!(!path.trim().is_empty(), "Choose a folder for the backups");
                anyhow::ensure!(
                    share::is_share(path) || Path::new(path).is_absolute(),
                    "The backup folder must be a full path"
                );
            }
            Self::S3 {
                endpoint,
                bucket,
                key_id,
                ..
            } => {
                http_url(endpoint, "storage address")?;
                anyhow::ensure!(!bucket.trim().is_empty(), "Enter the bucket");
                anyhow::ensure!(!key_id.trim().is_empty(), "Enter the access key");
            }
            Self::Webdav { url, .. } => {
                http_url(url, "WebDAV address")?;
            }
            Self::Sftp {
                host, user, path, ..
            } => {
                anyhow::ensure!(!host.trim().is_empty(), "Enter the SFTP server");
                anyhow::ensure!(!user.trim().is_empty(), "Enter the user");
                anyhow::ensure!(
                    !path.trim().is_empty(),
                    "Enter the folder on the SFTP server"
                );
            }
        }
        Ok(())
    }
}

/// A file at the destination.
#[derive(Debug, Clone, PartialEq)]
pub struct Found {
    pub name: String,
    pub size: u64,
    pub modified: Option<DateTime<Utc>>,
}

/// An opened destination.
pub enum Destination {
    Folder { shares: Arc<Shares>, path: String },
    S3(S3),
    Webdav(Webdav),
    Sftp(Sftp),
}

pub struct S3 {
    bucket: rusty_s3::Bucket,
    credentials: rusty_s3::Credentials,
    /// Empty, or ending with `/`.
    prefix: String,
    http: reqwest::Client,
}

pub struct Webdav {
    /// The folder, ending with `/`.
    base: reqwest::Url,
    user: String,
    password: Option<String>,
    http: reqwest::Client,
}

#[derive(Clone)]
pub struct Sftp {
    host: String,
    port: u16,
    user: String,
    path: String,
    host_key: Option<String>,
    secret: String,
}

fn http_client() -> Result<reqwest::Client> {
    Ok(reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(30))
        .read_timeout(std::time::Duration::from_secs(300))
        .build()?)
}

fn needs(secret: Option<&str>, what: &str) -> Result<String> {
    secret
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .with_context(|| format!("Enter the {what}"))
}

/// The destination the settings name, with its saved secret.
pub async fn open(state: &AppState, config: &Config) -> Result<Destination> {
    let secret = super::dest_secret(state).await?;
    open_with(state, config, secret.as_deref()).await
}

/// The destination `config` names, with `secret` (its password or key).
pub async fn open_with(
    state: &AppState,
    config: &Config,
    secret: Option<&str>,
) -> Result<Destination> {
    config.validate()?;
    Ok(match config {
        Config::Folder { path } => Destination::Folder {
            shares: Arc::clone(&state.shares),
            path: path.trim_end_matches(['/', '\\']).to_owned(),
        },
        Config::S3 {
            endpoint,
            region,
            bucket,
            prefix,
            key_id,
        } => {
            let region = match region.trim() {
                "" => "us-east-1".to_owned(),
                r => r.to_owned(),
            };
            // shortcut: path-style URLs only (what MinIO, Garage, B2 and AWS all accept); a
            // provider that requires virtual-host style would need a switch here.
            let bucket = rusty_s3::Bucket::new(
                http_url(endpoint, "storage address")?,
                rusty_s3::UrlStyle::Path,
                bucket.trim().to_owned(),
                region,
            )
            .context("The storage address or bucket isn't valid")?;
            let prefix = prefix.trim().trim_matches('/');
            Destination::S3(S3 {
                bucket,
                credentials: rusty_s3::Credentials::new(
                    key_id.trim(),
                    needs(secret, "secret key")?,
                ),
                prefix: if prefix.is_empty() {
                    String::new()
                } else {
                    format!("{prefix}/")
                },
                http: http_client()?,
            })
        }
        Config::Webdav { url, user } => {
            let mut base = http_url(url, "WebDAV address")?;
            if !base.path().ends_with('/') {
                base.set_path(&format!("{}/", base.path()));
            }
            Destination::Webdav(Webdav {
                base,
                user: user.trim().to_owned(),
                password: secret.filter(|s| !s.is_empty()).map(str::to_owned),
                http: http_client()?,
            })
        }
        Config::Sftp {
            host,
            port,
            user,
            path,
            host_key,
        } => Destination::Sftp(Sftp {
            host: host.trim().to_owned(),
            port: *port,
            user: user.trim().to_owned(),
            path: path.trim().trim_end_matches('/').to_owned(),
            host_key: host_key.clone(),
            secret: needs(secret, "password or private key")?,
        }),
    })
}

impl Destination {
    /// The backup's path when the server can read it in place (a folder): no copy needed.
    pub fn path_of(&self, name: &str) -> Option<String> {
        match self {
            Self::Folder { path, .. } => Some(Self::at(path, name)),
            _ => None,
        }
    }

    fn at(path: &str, name: &str) -> String {
        if share::is_share(path) {
            format!("{path}/{name}")
        } else {
            Path::new(path).join(name).to_string_lossy().into_owned()
        }
    }

    /// Writes `local` as `name`; the file shows under that name only once complete.
    pub async fn put(&self, local: &Path, name: &str) -> Result<()> {
        match self {
            Self::Folder { shares, path } => {
                shares
                    .create_dir_all(path)
                    .await
                    .with_context(|| format!("cannot create {path}"))?;
                shares
                    .copy_in(local, &Self::at(path, name))
                    .await
                    .map_err(|e| {
                        anyhow::anyhow!("cannot write to {path}: {}", share::reason(&e))
                    })?;
            }
            Self::S3(s3) => s3.put(local, name).await?,
            Self::Webdav(dav) => dav.put(local, name).await?,
            Self::Sftp(sftp) => sftp.put(local, name).await?,
        }
        Ok(())
    }

    /// The files at the destination (none when its folder doesn't exist yet).
    pub async fn list(&self) -> Result<Vec<Found>> {
        match self {
            Self::Folder { shares, path } => {
                let entries = match shares.list(path).await {
                    Ok(entries) => entries,
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
                    Err(e) => anyhow::bail!("cannot read {path}: {}", share::reason(&e)),
                };
                Ok(entries
                    .into_iter()
                    .filter(|(_, meta)| !meta.is_dir)
                    .map(|(name, meta)| Found {
                        name,
                        size: meta.size,
                        modified: (meta.mtime_ns > 0)
                            .then(|| DateTime::from_timestamp_nanos(meta.mtime_ns)),
                    })
                    .collect())
            }
            Self::S3(s3) => s3.list().await,
            Self::Webdav(dav) => dav.list().await,
            Self::Sftp(sftp) => sftp.list().await,
        }
    }

    /// Copies `name` into the local file `to`.
    pub async fn fetch(&self, name: &str, to: &Path) -> Result<()> {
        match self {
            Self::Folder { shares, path } => {
                let from = Self::at(path, name);
                if !share::is_share(&from) {
                    tokio::fs::copy(&from, to)
                        .await
                        .with_context(|| format!("cannot read {from}"))?;
                    return Ok(());
                }
                let reader = shares
                    .reader(&from)
                    .await
                    .map_err(|e| anyhow::anyhow!("cannot read {from}: {}", share::reason(&e)))?;
                let mut out = tokio::fs::File::create(to).await?;
                let mut offset = 0;
                while offset < reader.size() {
                    let chunk = reader.read_at(offset, 1 << 20).await?;
                    anyhow::ensure!(!chunk.is_empty(), "{from} ended early");
                    tokio::io::AsyncWriteExt::write_all(&mut out, &chunk).await?;
                    offset += chunk.len() as u64;
                }
                tokio::io::AsyncWriteExt::flush(&mut out).await?;
            }
            Self::S3(s3) => s3.fetch(name, to).await?,
            Self::Webdav(dav) => dav.fetch(name, to).await?,
            Self::Sftp(sftp) => sftp.fetch(name, to).await?,
        }
        Ok(())
    }

    pub async fn delete(&self, name: &str) -> Result<()> {
        match self {
            Self::Folder { shares, path } => shares
                .remove(&Self::at(path, name))
                .await
                .map_err(|e| anyhow::anyhow!("cannot delete {name}: {}", share::reason(&e))),
            Self::S3(s3) => s3.delete(name).await,
            Self::Webdav(dav) => dav.delete(name).await,
            Self::Sftp(sftp) => sftp.delete(name).await,
        }
    }

    /// Checks the server can write, list and delete there. For SFTP, returns the server's key,
    /// trusted from now on (pinned in the settings).
    pub async fn test(&self) -> Result<Option<String>> {
        if let Self::Sftp(sftp) = self {
            let seen = sftp.server_key().await?;
            if let Some(pinned) = &sftp.host_key {
                anyhow::ensure!(pinned == &seen, "{}", key_changed(pinned, &seen));
            }
            let pinned = Self::Sftp(Sftp {
                host_key: Some(seen.clone()),
                ..sftp.clone()
            });
            pinned.probe().await?;
            return Ok(Some(seen));
        }
        self.probe().await?;
        Ok(None)
    }

    async fn probe(&self) -> Result<()> {
        let probe = std::env::temp_dir().join(format!("lithium-probe-{}", uuid::Uuid::new_v4()));
        tokio::fs::write(&probe, b"lithium").await?;
        let name = ".lithium-backup-test";
        let result = async {
            self.put(&probe, name).await?;
            anyhow::ensure!(
                self.list().await?.iter().any(|f| f.name == name),
                "the test file was written but isn't listed"
            );
            self.delete(name).await
        }
        .await;
        let _ = tokio::fs::remove_file(&probe).await;
        result
    }
}

/// A local file as a request body, streamed, with its length (S3 and WebDAV need it up front).
async fn file_body(local: &Path) -> Result<(reqwest::Body, u64)> {
    let file = tokio::fs::File::open(local).await?;
    let len = file.metadata().await?.len();
    Ok((
        reqwest::Body::wrap_stream(tokio_util::io::ReaderStream::new(file)),
        len,
    ))
}

/// Streams a response into the local file `to`.
async fn save(mut response: reqwest::Response, to: &Path) -> Result<()> {
    let mut out = tokio::fs::File::create(to).await?;
    while let Some(chunk) = response.chunk().await? {
        tokio::io::AsyncWriteExt::write_all(&mut out, &chunk).await?;
    }
    tokio::io::AsyncWriteExt::flush(&mut out).await?;
    Ok(())
}

/// The response, or an error that says what the server answered.
async fn ok(response: reqwest::Response, what: &str) -> Result<reqwest::Response> {
    let status = response.status();
    if status.is_success() {
        return Ok(response);
    }
    let body = response.text().await.unwrap_or_default();
    let detail = body
        .split("<Message>")
        .nth(1)
        .and_then(|m| m.split('<').next())
        .unwrap_or("")
        .trim()
        .to_owned();
    let why = match status.as_u16() {
        401 | 403 => "the user, key or password was refused".to_owned(),
        404 => "it wasn't found".to_owned(),
        _ if detail.is_empty() => format!("the server answered {status}"),
        _ => detail,
    };
    anyhow::bail!("couldn't {what}: {why}")
}

/// Signed S3 URLs live this long; a part or a whole backup must start within it.
const SIGNED_FOR: std::time::Duration = std::time::Duration::from_secs(3600);
/// Backups above this go up in parts of this size (S3 caps one request at 5 GB). Tests use the
/// smallest part S3 allows.
const PART: u64 = if cfg!(test) { 5 << 20 } else { 100 << 20 };

impl S3 {
    fn key(&self, name: &str) -> String {
        format!("{}{name}", self.prefix)
    }

    async fn put(&self, local: &Path, name: &str) -> Result<()> {
        use rusty_s3::S3Action;
        let key = self.key(name);
        let len = tokio::fs::metadata(local).await?.len();
        if len <= PART {
            let url = self
                .bucket
                .put_object(Some(&self.credentials), &key)
                .sign(SIGNED_FOR);
            let (body, len) = file_body(local).await?;
            let sent = self
                .http
                .put(url)
                .header(reqwest::header::CONTENT_LENGTH, len)
                .body(body)
                .send()
                .await?;
            ok(sent, "upload the backup").await?;
            return Ok(());
        }
        let url = self
            .bucket
            .create_multipart_upload(Some(&self.credentials), &key)
            .sign(SIGNED_FOR);
        let created = ok(self.http.post(url).send().await?, "start the upload").await?;
        // Read the id alone: S3-compatible servers name the answer's root differently.
        let created = created.text().await?;
        let id = created
            .split("<UploadId>")
            .nth(1)
            .and_then(|rest| rest.split("</UploadId>").next())
            .filter(|id| !id.is_empty())
            .context("the storage didn't start the upload")?
            .to_owned();
        let sent = self.parts(local, &key, &id).await;
        let completed = match sent {
            Ok(etags) => {
                let action = self.bucket.complete_multipart_upload(
                    Some(&self.credentials),
                    &key,
                    &id,
                    etags.iter().map(String::as_str),
                );
                let url = action.sign(SIGNED_FOR);
                match self.http.post(url).body(action.body()).send().await {
                    Ok(r) => ok(r, "finish the upload").await.map(|_| ()),
                    Err(e) => Err(e.into()),
                }
            }
            Err(e) => Err(e),
        };
        if completed.is_err() {
            let url = self
                .bucket
                .abort_multipart_upload(Some(&self.credentials), &key, &id)
                .sign(SIGNED_FOR);
            let _ = self.http.delete(url).send().await;
        }
        completed
    }

    /// Sends `local` in parts; their ETags, in order.
    async fn parts(&self, local: &Path, key: &str, id: &str) -> Result<Vec<String>> {
        use rusty_s3::S3Action;
        use tokio::io::AsyncReadExt;
        let mut file = tokio::fs::File::open(local).await?;
        let mut etags = Vec::new();
        loop {
            let mut part = Vec::with_capacity(PART as usize);
            (&mut file).take(PART).read_to_end(&mut part).await?;
            if part.is_empty() {
                break;
            }
            let number = u16::try_from(etags.len() + 1).context("the backup is too large")?;
            let url = self
                .bucket
                .upload_part(Some(&self.credentials), key, number, id)
                .sign(SIGNED_FOR);
            let sent = ok(self.http.put(url).body(part).send().await?, "upload a part").await?;
            let etag = sent
                .headers()
                .get(reqwest::header::ETAG)
                .and_then(|v| v.to_str().ok())
                .context("the storage didn't confirm a part")?;
            etags.push(etag.to_owned());
        }
        Ok(etags)
    }

    async fn list(&self) -> Result<Vec<Found>> {
        use rusty_s3::S3Action;
        let mut found = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let mut action = self.bucket.list_objects_v2(Some(&self.credentials));
            if !self.prefix.is_empty() {
                action.with_prefix(self.prefix.as_str());
            }
            if let Some(token) = &token {
                action
                    .query_mut()
                    .insert("continuation-token", token.clone());
            }
            let url = action.sign(SIGNED_FOR);
            let listed = ok(self.http.get(url).send().await?, "list the backups").await?;
            let listed = rusty_s3::actions::ListObjectsV2::parse_response(&listed.text().await?)?;
            for object in listed.contents {
                let Some(name) = object.key.strip_prefix(&self.prefix) else {
                    continue;
                };
                if name.is_empty() || name.contains('/') {
                    continue;
                }
                found.push(Found {
                    name: name.to_owned(),
                    size: object.size.unwrap_or(0),
                    modified: object
                        .last_modified
                        .as_deref()
                        .and_then(|t| DateTime::parse_from_rfc3339(t).ok())
                        .map(|t| t.with_timezone(&Utc)),
                });
            }
            match listed.next_continuation_token {
                Some(next) => token = Some(next),
                None => return Ok(found),
            }
        }
    }

    async fn fetch(&self, name: &str, to: &Path) -> Result<()> {
        use rusty_s3::S3Action;
        let key = self.key(name);
        let url = self
            .bucket
            .get_object(Some(&self.credentials), &key)
            .sign(SIGNED_FOR);
        save(
            ok(self.http.get(url).send().await?, "download the backup").await?,
            to,
        )
        .await
    }

    async fn delete(&self, name: &str) -> Result<()> {
        use rusty_s3::S3Action;
        let key = self.key(name);
        let url = self
            .bucket
            .delete_object(Some(&self.credentials), &key)
            .sign(SIGNED_FOR);
        ok(self.http.delete(url).send().await?, "delete the backup").await?;
        Ok(())
    }
}

impl Webdav {
    fn url(&self, name: &str) -> Result<reqwest::Url> {
        let name = percent_encoding::utf8_percent_encode(name, percent_encoding::NON_ALPHANUMERIC);
        Ok(self.base.join(&name.to_string())?)
    }

    fn request(&self, method: &str, url: reqwest::Url) -> Result<reqwest::RequestBuilder> {
        let request = self
            .http
            .request(reqwest::Method::from_bytes(method.as_bytes())?, url);
        Ok(if self.user.is_empty() {
            request
        } else {
            request.basic_auth(&self.user, self.password.as_deref())
        })
    }

    async fn put(&self, local: &Path, name: &str) -> Result<()> {
        // The folder may exist already (405): only an answer that isn't one is an error.
        let made = self.request("MKCOL", self.base.clone())?.send().await?;
        if !made.status().is_success() && made.status().as_u16() != 405 {
            ok(made, "create the backup folder").await?;
        }
        let partial = format!("{name}.partial");
        let (body, len) = file_body(local).await?;
        let sent = self
            .request("PUT", self.url(&partial)?)?
            .header(reqwest::header::CONTENT_LENGTH, len)
            .body(body)
            .send()
            .await?;
        ok(sent, "upload the backup").await?;
        let moved = self
            .request("MOVE", self.url(&partial)?)?
            .header("Destination", self.url(name)?.as_str())
            .header("Overwrite", "T")
            .send()
            .await;
        let moved = match moved {
            Ok(r) => ok(r, "name the backup").await.map(|_| ()),
            Err(e) => Err(e.into()),
        };
        if moved.is_err() {
            let _ = self.request("DELETE", self.url(&partial)?)?.send().await;
        }
        moved
    }

    async fn list(&self) -> Result<Vec<Found>> {
        const PROPS: &str = r#"<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>"#;
        let listed = self
            .request("PROPFIND", self.base.clone())?
            .header("Depth", "1")
            .header(reqwest::header::CONTENT_TYPE, "application/xml")
            .body(PROPS)
            .send()
            .await?;
        if listed.status().as_u16() == 404 {
            return Ok(vec![]);
        }
        let xml = ok(listed, "list the backups").await?.text().await?;
        parse_propfind(&xml)
    }

    async fn fetch(&self, name: &str, to: &Path) -> Result<()> {
        let got = self.request("GET", self.url(name)?)?.send().await?;
        save(ok(got, "download the backup").await?, to).await
    }

    async fn delete(&self, name: &str) -> Result<()> {
        ok(
            self.request("DELETE", self.url(name)?)?.send().await?,
            "delete the backup",
        )
        .await?;
        Ok(())
    }
}

/// The files (not folders) in a `PROPFIND` (depth 1) answer.
fn parse_propfind(xml: &str) -> Result<Vec<Found>> {
    use quick_xml::events::Event;
    let mut reader = quick_xml::Reader::from_str(xml);
    let mut found = Vec::new();
    let (mut href, mut size, mut modified, mut folder) = (String::new(), 0u64, None, false);
    let mut field = String::new();
    loop {
        match reader.read_event()? {
            Event::Start(e) | Event::Empty(e) => {
                let local = String::from_utf8_lossy(e.local_name().as_ref()).into_owned();
                if local == "response" {
                    (href, size, modified, folder) = (String::new(), 0, None, false);
                } else if local == "collection" {
                    folder = true;
                }
                field = local;
            }
            Event::Text(t) => {
                let text = t.decode()?.into_owned();
                match field.as_str() {
                    "href" => href.push_str(&text),
                    "getcontentlength" => size = text.trim().parse().unwrap_or(0),
                    "getlastmodified" => {
                        modified = DateTime::parse_from_rfc2822(text.trim())
                            .ok()
                            .map(|t| t.with_timezone(&Utc));
                    }
                    _ => {}
                }
            }
            Event::End(e) => {
                if e.local_name().as_ref() == b"response" && !folder {
                    let last = href.trim_end_matches('/').rsplit('/').next().unwrap_or("");
                    let name = percent_encoding::percent_decode_str(last).decode_utf8_lossy();
                    if !name.is_empty() {
                        found.push(Found {
                            name: name.into_owned(),
                            size,
                            modified,
                        });
                    }
                }
                field.clear();
            }
            Event::Eof => return Ok(found),
            _ => {}
        }
    }
}

/// The secret as a private key's text, when it is one. A key pasted into a one-line field lost
/// its line breaks: they are put back.
fn private_key(secret: &str) -> Option<String> {
    let secret = secret.trim();
    let begin = secret.find("-----BEGIN ")?;
    let header_end = begin + 11 + secret[begin + 11..].find("-----")? + 5;
    let footer = secret.rfind("-----END ")?;
    let body: String = secret[header_end..footer]
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect();
    let lines: Vec<&str> = body
        .as_bytes()
        .chunks(70)
        .map(|c| std::str::from_utf8(c).unwrap_or_default())
        .collect();
    Some(format!(
        "{}\n{}\n{}\n",
        &secret[begin..header_end],
        lines.join("\n"),
        &secret[footer..]
    ))
}

fn key_changed(pinned: &str, seen: &str) -> String {
    format!(
        "The SFTP server's key changed (it was {pinned}, it is now {seen}). If you expected it, test the destination again and save."
    )
}

/// Checks the SFTP server's key against the pinned one (or records it, when none is).
struct Pin {
    pinned: Option<String>,
    seen: Arc<std::sync::Mutex<Option<String>>>,
}

impl russh::client::Handler for Pin {
    type Error = anyhow::Error;

    async fn check_server_key(
        &mut self,
        key: &russh::keys::PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let russh::keys::PublicKeyOrCertificate::PublicKey { key, .. } = key else {
            // shortcut: host certificates aren't accepted; pinning one would need its CA.
            anyhow::bail!("The SFTP server presents a certificate, which isn't supported");
        };
        let seen = key.fingerprint(russh::keys::HashAlg::Sha256).to_string();
        let trusted = self.pinned.as_ref().is_none_or(|p| p == &seen);
        *self.seen.lock().expect("pin lock") = Some(seen);
        Ok(trusted)
    }
}

impl Sftp {
    /// Connects, checks the server's key and signs in. `trust_any`: only to learn the key.
    async fn connect(
        &self,
        trust_any: bool,
    ) -> Result<(russh::client::Handle<Pin>, Option<String>)> {
        if !trust_any && self.host_key.is_none() {
            anyhow::bail!("Test the SFTP destination first, so Lithium knows its server");
        }
        let config = Arc::new(russh::client::Config {
            inactivity_timeout: Some(std::time::Duration::from_secs(120)),
            ..Default::default()
        });
        let seen = Arc::new(std::sync::Mutex::new(None));
        let pin = Pin {
            pinned: if trust_any {
                None
            } else {
                self.host_key.clone()
            },
            seen: Arc::clone(&seen),
        };
        let connected = russh::client::connect(config, (self.host.as_str(), self.port), pin).await;
        let seen = seen.lock().expect("pin lock").clone();
        let mut handle = match connected {
            Ok(handle) => handle,
            Err(e) => match (&self.host_key, &seen) {
                (Some(pinned), Some(seen)) if !trust_any && pinned != seen => {
                    anyhow::bail!("{}", key_changed(pinned, seen))
                }
                _ => return Err(e.context(format!("couldn't reach {}:{}", self.host, self.port))),
            },
        };
        let signed_in = if let Some(key) = private_key(&self.secret) {
            let key = russh::keys::decode_secret_key(&key, None).context(
                "The private key can't be read (a key with a passphrase isn't supported)",
            )?;
            let hash = handle.best_supported_rsa_hash().await?.flatten();
            handle
                .authenticate_publickey(
                    &self.user,
                    russh::keys::PrivateKeyWithHashAlg::new(Arc::new(key), hash),
                )
                .await?
        } else {
            handle
                .authenticate_password(&self.user, &self.secret)
                .await?
        };
        anyhow::ensure!(
            signed_in.success(),
            "The SFTP server refused the user, password or key"
        );
        Ok((handle, seen))
    }

    async fn session(
        &self,
    ) -> Result<(russh::client::Handle<Pin>, russh_sftp::client::SftpSession)> {
        let (handle, _) = self.connect(false).await?;
        let channel = handle.channel_open_session().await?;
        channel.request_subsystem(true, "sftp").await?;
        let sftp = russh_sftp::client::SftpSession::new(channel.into_stream()).await?;
        Ok((handle, sftp))
    }

    /// The server's key, as `test` pins it.
    async fn server_key(&self) -> Result<String> {
        let (_, seen) = self.connect(true).await?;
        seen.context("the SFTP server showed no key")
    }

    fn at(&self, name: &str) -> String {
        format!("{}/{name}", self.path)
    }

    async fn put(&self, local: &Path, name: &str) -> Result<()> {
        let (_handle, sftp) = self.session().await?;
        // Make the folder and its parents; existing ones fail, harmlessly.
        let mut so_far = String::new();
        for part in self.path.split('/') {
            so_far = if so_far.is_empty() && self.path.starts_with('/') {
                format!("/{part}")
            } else if so_far.is_empty() {
                part.to_owned()
            } else {
                format!("{so_far}/{part}")
            };
            if !part.is_empty() && !sftp.try_exists(so_far.clone()).await.unwrap_or(false) {
                let _ = sftp.create_dir(so_far.clone()).await;
            }
        }
        let partial = self.at(&format!("{name}.partial"));
        let written = async {
            let mut remote = sftp.create(partial.clone()).await?;
            let mut file = tokio::fs::File::open(local).await?;
            tokio::io::copy(&mut file, &mut remote).await?;
            tokio::io::AsyncWriteExt::shutdown(&mut remote).await?;
            sftp.rename(partial.clone(), self.at(name)).await?;
            anyhow::Ok(())
        }
        .await;
        if written.is_err() {
            let _ = sftp.remove_file(partial).await;
        }
        written.with_context(|| format!("couldn't write to {}", self.path))
    }

    async fn list(&self) -> Result<Vec<Found>> {
        let (_handle, sftp) = self.session().await?;
        if !sftp.try_exists(self.path.clone()).await? {
            return Ok(vec![]);
        }
        Ok(sftp
            .read_dir(self.path.clone())
            .await?
            .filter(|entry| !entry.metadata().is_dir())
            .map(|entry| {
                let meta = entry.metadata();
                Found {
                    name: entry.file_name().to_string(),
                    size: meta.len(),
                    modified: meta
                        .mtime
                        .and_then(|t| DateTime::from_timestamp(i64::from(t), 0)),
                }
            })
            .collect())
    }

    async fn fetch(&self, name: &str, to: &Path) -> Result<()> {
        let (_handle, sftp) = self.session().await?;
        let mut remote = sftp.open(self.at(name)).await?;
        let mut out = tokio::fs::File::create(to).await?;
        tokio::io::copy(&mut remote, &mut out).await?;
        tokio::io::AsyncWriteExt::flush(&mut out).await?;
        Ok(())
    }

    async fn delete(&self, name: &str) -> Result<()> {
        let (_handle, sftp) = self.session().await?;
        sftp.remove_file(self.at(name)).await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn folder_puts_lists_fetches_and_deletes() {
        let dir = tempfile::tempdir().unwrap();
        let state = crate::AppState::open(&dir.path().join("data"))
            .await
            .unwrap();
        let target = dir.path().join("backups");
        let dest = open(
            &state,
            &Config::Folder {
                path: target.to_string_lossy().into(),
            },
        )
        .await
        .unwrap();
        assert!(
            dest.list().await.unwrap().is_empty(),
            "a missing folder lists nothing"
        );
        dest.test().await.unwrap();

        let local = dir.path().join("b.zip");
        std::fs::write(&local, b"zip").unwrap();
        dest.put(&local, "lithium-backup-x.zip").await.unwrap();
        let listed = dest.list().await.unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(
            (listed[0].name.as_str(), listed[0].size),
            ("lithium-backup-x.zip", 3)
        );
        let back = dir.path().join("back.zip");
        dest.fetch("lithium-backup-x.zip", &back).await.unwrap();
        assert_eq!(std::fs::read(back).unwrap(), b"zip");
        dest.delete("lithium-backup-x.zip").await.unwrap();
        assert!(dest.list().await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn failed_put_leaves_no_final_name() {
        let dir = tempfile::tempdir().unwrap();
        let state = crate::AppState::open(&dir.path().join("data"))
            .await
            .unwrap();
        let target = dir.path().join("backups");
        let dest = open(
            &state,
            &Config::Folder {
                path: target.to_string_lossy().into(),
            },
        )
        .await
        .unwrap();
        // The source vanishes: nothing may appear under the backup's name.
        assert!(
            dest.put(&dir.path().join("gone.zip"), "lithium-backup-y.zip")
                .await
                .is_err()
        );
        assert!(!target.join("lithium-backup-y.zip").exists());
    }

    #[tokio::test]
    async fn relative_and_empty_folders_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let state = crate::AppState::open(&dir.path().join("data"))
            .await
            .unwrap();
        for path in ["", "backups"] {
            assert!(
                open(&state, &Config::Folder { path: path.into() })
                    .await
                    .is_err()
            );
        }
    }

    /// `rclone serve <kind>` on a free port over `root`, or None (and the test is skipped) when
    /// rclone isn't installed.
    async fn rclone(
        kind: &str,
        root: &Path,
        args: &[&str],
    ) -> Option<(tokio::process::Child, u16)> {
        let port = std::net::TcpListener::bind("127.0.0.1:0")
            .ok()?
            .local_addr()
            .ok()?
            .port();
        let child = tokio::process::Command::new("rclone")
            .args(["serve", kind])
            .arg(root)
            .args(["--addr", &format!("127.0.0.1:{port}")])
            .args(args)
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .kill_on_drop(true)
            .spawn();
        let Ok(child) = child else {
            eprintln!("rclone not found; skipping");
            return None;
        };
        for _ in 0..100 {
            if tokio::net::TcpStream::connect(("127.0.0.1", port))
                .await
                .is_ok()
            {
                return Some((child, port));
            }
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
        panic!("rclone serve {kind} didn't start");
    }

    /// Tests, puts (a `size`-byte backup), lists, fetches and deletes.
    async fn round_trip(dest: &Destination, size: usize) {
        let dir = tempfile::tempdir().unwrap();
        assert!(dest.list().await.unwrap().is_empty(), "nothing there yet");
        let local = dir.path().join("b.zip");
        let bytes: Vec<u8> = (0..size).map(|i| (i % 251) as u8).collect();
        std::fs::write(&local, &bytes).unwrap();
        dest.put(&local, "lithium-backup-x.zip").await.unwrap();
        let listed = dest.list().await.unwrap();
        assert_eq!(
            listed.len(),
            1,
            "{:?}",
            listed.iter().map(|f| &f.name).collect::<Vec<_>>()
        );
        assert_eq!(
            (listed[0].name.as_str(), listed[0].size),
            ("lithium-backup-x.zip", size as u64)
        );
        assert!(listed[0].modified.is_some());
        let back = dir.path().join("back.zip");
        dest.fetch("lithium-backup-x.zip", &back).await.unwrap();
        assert!(
            std::fs::read(back).unwrap() == bytes,
            "the same bytes come back"
        );
        dest.delete("lithium-backup-x.zip").await.unwrap();
        assert!(dest.list().await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn s3_round_trip_and_multipart() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("s3");
        std::fs::create_dir_all(root.join("lithium")).unwrap();
        let Some((_server, port)) = rclone("s3", &root, &["--auth-key", "AKID,s3cret"]).await
        else {
            return;
        };
        let state = crate::AppState::open(&dir.path().join("data"))
            .await
            .unwrap();
        let config = Config::S3 {
            endpoint: format!("http://127.0.0.1:{port}"),
            region: String::new(),
            bucket: "lithium".into(),
            prefix: "/home/backups/".into(),
            key_id: "AKID".into(),
        };
        let dest = open_with(&state, &config, Some("s3cret")).await.unwrap();
        assert_eq!(dest.test().await.unwrap(), None);
        round_trip(&dest, 1000).await;
        // Above the part size: sent in 3 parts, read back whole.
        round_trip(&dest, (11 << 20) + 7).await;

        let wrong = open_with(&state, &config, Some("nope")).await.unwrap();
        assert!(wrong.list().await.is_err());
        assert!(
            open_with(&state, &config, None).await.is_err(),
            "the secret is required"
        );
    }

    #[tokio::test]
    async fn webdav_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("dav");
        std::fs::create_dir_all(&root).unwrap();
        let Some((_server, port)) =
            rclone("webdav", &root, &["--user", "me", "--pass", "pw"]).await
        else {
            return;
        };
        let state = crate::AppState::open(&dir.path().join("data"))
            .await
            .unwrap();
        let config = Config::Webdav {
            url: format!("http://127.0.0.1:{port}/lithium backups"),
            user: "me".into(),
        };
        let dest = open_with(&state, &config, Some("pw")).await.unwrap();
        dest.test().await.unwrap();
        round_trip(&dest, 5000).await;
        assert!(root.join("lithium backups").is_dir(), "the folder was made");

        let wrong = open_with(&state, &config, Some("nope")).await.unwrap();
        let err = wrong.list().await.unwrap_err();
        assert!(format!("{err:#}").contains("refused"), "{err:#}");
    }

    #[test]
    fn a_key_pasted_on_one_line_gets_its_lines_back() {
        let key = "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW\nQyNTUxOQ==\n-----END OPENSSH PRIVATE KEY-----\n";
        assert_eq!(private_key(key).as_deref(), Some(key));
        assert_eq!(private_key(&key.replace('\n', "")).as_deref(), Some(key));
        assert_eq!(private_key(&key.replace('\n', " ")).as_deref(), Some(key));
        assert_eq!(private_key("hunter2"), None);
    }

    #[tokio::test]
    async fn sftp_round_trip_with_a_pinned_key() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("sftp");
        std::fs::create_dir_all(&root).unwrap();
        let Some((_server, port)) = rclone("sftp", &root, &["--user", "me", "--pass", "pw"]).await
        else {
            return;
        };
        let state = crate::AppState::open(&dir.path().join("data"))
            .await
            .unwrap();
        let config = |host_key: Option<String>| Config::Sftp {
            host: "127.0.0.1".into(),
            port,
            user: "me".into(),
            path: "/backups/lithium".into(),
            host_key,
        };
        // Not tested yet: no backup goes there.
        let untested = open_with(&state, &config(None), Some("pw")).await.unwrap();
        assert!(format!("{:#}", untested.list().await.unwrap_err()).contains("Test the SFTP"));
        // Test learns the server's key; with it, everything works.
        let key = untested.test().await.unwrap().expect("the server's key");
        assert!(key.starts_with("SHA256:"), "{key}");
        let dest = open_with(&state, &config(Some(key.clone())), Some("pw"))
            .await
            .unwrap();
        round_trip(&dest, 70_000).await;
        // Another key: refused.
        let other = open_with(
            &state,
            &config(Some("SHA256:someone-else".into())),
            Some("pw"),
        )
        .await
        .unwrap();
        assert!(format!("{:#}", other.list().await.unwrap_err()).contains("key changed"));
        // A wrong password.
        let wrong = open_with(&state, &config(Some(key)), Some("nope"))
            .await
            .unwrap();
        assert!(format!("{:#}", wrong.list().await.unwrap_err()).contains("refused"));
    }
}
