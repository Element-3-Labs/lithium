//! Local AI models: GGUF files the server downloads into `data/models` and runs itself with
//! llama.cpp's llama-server in router mode: one process that loads the model a request names, one
//! at a time, and unloads it after 10 idle minutes. llama-server is downloaded on first use and
//! checked against the SHA-256s pinned in `llama.sha256`, as FFmpeg is.
//!
//! `LITHIUM_LLAMA_SERVER` runs another llama-server program; `LITHIUM_LOCAL_AI_URL` uses a
//! llama-server already running in router mode (its key in `LITHIUM_LOCAL_AI_KEY`) instead of
//! starting one.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use anyhow::{Context, Result, bail};
use futures_util::StreamExt;
use serde::Serialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt};
use utoipa::ToSchema;

use crate::tools::{hex, pinned};

/// The llama.cpp build Lithium runs (its archives' SHA-256s in `llama.sha256`).
pub const BUILD: &str = "b12995";
const RELEASES: &str = "https://github.com/ggml-org/llama.cpp/releases/download";
const PINNED: &str = include_str!("../llama.sha256");
const TARGET: &str = env!("LITHIUM_TARGET");
/// A model is unloaded after this long without a request, so its memory is free again.
const IDLE_SECONDS: &str = "600";
/// Room for the assistant's tools and a few steps of conversation.
const CONTEXT: &str = "16384";
/// The largest llama-server archive accepted (the Vulkan ones are about 40 MB).
const MOST_ARCHIVE: u64 = 300 * 1024 * 1024;
/// How long loading a model may take (a big one from a slow disk).
const LOADING: Duration = Duration::from_secs(600);

/// A model Lithium offers to download, its file pinned.
#[derive(Debug)]
pub struct Catalogued {
    pub id: &'static str,
    pub name: &'static str,
    pub repo: &'static str,
    pub revision: &'static str,
    pub file: &'static str,
    pub size: u64,
    pub sha256: &'static str,
    /// The machine's memory it needs, in GB, with room for the conversation.
    pub memory_gb: u64,
    pub good_for: &'static str,
}

/// The models offered, smallest first (ggml-org's own GGUF files, single files only).
pub const CATALOG: &[Catalogued] = &[
    Catalogued {
        id: "qwen3.5-4b",
        name: "Qwen 3.5 4B",
        repo: "ggml-org/Qwen3.5-4B-GGUF",
        revision: "8d43d974efc48399cb58957ad49c8b26bf5a109c",
        file: "Qwen3.5-4B-Q4_K_M.gguf",
        size: 3_032_091_584,
        sha256: "217002fa8008ef4fc6d548353a3aebef055a96e6ff8e0e2c0953ef8254a89c14",
        memory_gb: 8,
        good_for: "Recognizing titles in Matches. Small and quick; too small for the assistant.",
    },
    Catalogued {
        id: "gemma-4-12b",
        name: "Gemma 4 12B",
        repo: "ggml-org/gemma-4-12B-it-GGUF",
        revision: "501d13dba70e3c02b1b12c78fd9e6b08ad413960",
        file: "gemma-4-12B-it-Q4_0.gguf",
        size: 7_219_673_216,
        sha256: "3712b9bd32cae83a22f67ee7a4466d8d7a4f21646ac8a07d19bf9418e8767a70",
        memory_gb: 16,
        good_for: "Matches and translated subtitles; simple questions to the assistant.",
    },
    Catalogued {
        id: "gpt-oss-20b",
        name: "gpt-oss 20B",
        repo: "ggml-org/gpt-oss-20b-GGUF",
        revision: "41e8a94d15d62070b36cf4553a0250717ecf46b8",
        file: "gpt-oss-20b-MXFP4.gguf",
        size: 12_109_566_624,
        sha256: "27cd6c432c7672cb812a92f611cf3ba7bbc35928262bb1e1253ff4ee6ae35901",
        memory_gb: 24,
        good_for: "The assistant: good with its tools, and quick.",
    },
    Catalogued {
        id: "gemma-4-26b-a4b",
        name: "Gemma 4 26B A4B",
        repo: "ggml-org/gemma-4-26B-A4B-it-GGUF",
        revision: "1ca99aae748b4b01f609fa51eb23682ee5f00b85",
        file: "gemma-4-26B-A4B-it-Q4_0.gguf",
        size: 14_618_145_824,
        sha256: "d208665ab1cd3a69f7a9a4bc59430e8448c8093d9b06334f566ac59d6d504a03",
        memory_gb: 24,
        good_for: "Translated subtitles and the assistant; quick for its size.",
    },
    Catalogued {
        id: "qwen3.8-27b",
        name: "Qwen 3.8 27B",
        repo: "ggml-org/Qwen3.8-27B-GGUF",
        revision: "04022f64f79dd60cc01a1916a0021683f6bf5a06",
        file: "Qwen3.8-27B-Q4_K_M.gguf",
        size: 19_403_678_976,
        sha256: "53c76c79094c8f908c185c12a7b341454be014f18bf43f140c4589890657c8cb",
        memory_gb: 32,
        good_for: "The best answers here, for everything; slower without a strong GPU.",
    },
];

/// A file to download into the models folder.
#[derive(Debug, Clone)]
pub struct Wanted {
    pub name: String,
    pub file: String,
    pub url: String,
    pub sha256: Option<String>,
}

/// The job a model's download runs as.
pub fn job(file: &str) -> String {
    format!("local-model:{file}")
}

/// A download under way, or one that failed (until it's tried again).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct ModelDownload {
    pub file: String,
    /// Its job, to cancel it (`/activity/{job}/cancel`).
    pub job: String,
    pub name: String,
    pub done: u64,
    /// Its size, when the server said.
    pub total: Option<u64>,
    /// Why it stopped.
    pub error: Option<String>,
}

struct Running {
    child: tokio::process::Child,
    root: String,
    key: String,
}

/// The local models' runner: one per server.
pub struct Runner {
    data_dir: PathBuf,
    /// Where models are downloaded from: Hugging Face, or a stand-in (tests).
    hub: String,
    external: Option<(String, String)>,
    client: reqwest::Client,
    process: tokio::sync::Mutex<Option<Running>>,
    program: tokio::sync::Mutex<()>,
    downloads: Mutex<BTreeMap<String, ModelDownload>>,
}

impl Runner {
    pub fn new(data_dir: &Path, hub: &str) -> Self {
        let external = std::env::var("LITHIUM_LOCAL_AI_URL").ok().map(|url| {
            (
                url.trim_end_matches('/').to_owned(),
                std::env::var("LITHIUM_LOCAL_AI_KEY").unwrap_or_default(),
            )
        });
        Self {
            data_dir: data_dir.to_path_buf(),
            hub: hub.trim_end_matches('/').to_owned(),
            external,
            // No overall timeout: a model is many gigabytes.
            client: reqwest::Client::builder()
                .connect_timeout(Duration::from_secs(30))
                .read_timeout(Duration::from_secs(120))
                .build()
                .unwrap_or_default(),
            process: tokio::sync::Mutex::new(None),
            program: tokio::sync::Mutex::new(()),
            downloads: Mutex::new(BTreeMap::new()),
        }
    }

    pub fn models_dir(&self) -> PathBuf {
        self.data_dir.join("models")
    }

    /// Whether this server can run local models: a llama-server build exists for its platform,
    /// or one is configured.
    pub fn supported(&self) -> bool {
        self.external.is_some()
            || std::env::var_os("LITHIUM_LLAMA_SERVER").is_some()
            || archive().is_some()
    }

    /// The file to download: a catalog model by id, or a GGUF file's Hugging Face address.
    pub fn wanted(&self, catalog: Option<&str>, url: Option<&str>) -> Result<Wanted, String> {
        match (catalog, url.map(str::trim).filter(|u| !u.is_empty())) {
            (Some(id), _) => {
                let model = CATALOG
                    .iter()
                    .find(|m| m.id == id)
                    .ok_or_else(|| format!("no model {id} in the list"))?;
                Ok(Wanted {
                    name: model.name.to_owned(),
                    file: model.file.to_owned(),
                    url: format!(
                        "{}/{}/resolve/{}/{}",
                        self.hub, model.repo, model.revision, model.file
                    ),
                    sha256: Some(model.sha256.to_owned()),
                })
            }
            (None, Some(url)) => {
                let (url, file) = hub_file(&self.hub, url)?;
                Ok(Wanted {
                    name: file.trim_end_matches(".gguf").to_owned(),
                    file,
                    url,
                    sha256: None,
                })
            }
            (None, None) => Err("choose a model, or enter a GGUF file's address".into()),
        }
    }

    /// Downloads under way, and those that failed.
    pub fn downloads(&self) -> Vec<ModelDownload> {
        self.downloads.lock().unwrap().values().cloned().collect()
    }

    /// Marks `wanted` as downloading; refused when it already is.
    pub fn begin(&self, wanted: &Wanted) -> bool {
        let mut downloads = self.downloads.lock().unwrap();
        if downloads
            .get(&wanted.file)
            .is_some_and(|d| d.error.is_none())
        {
            return false;
        }
        downloads.insert(
            wanted.file.clone(),
            ModelDownload {
                file: wanted.file.clone(),
                job: job(&wanted.file),
                name: wanted.name.clone(),
                done: 0,
                total: None,
                error: None,
            },
        );
        true
    }

    /// Ends `file`'s download: gone when it succeeded, kept with its error otherwise.
    pub fn end(&self, file: &str, error: Option<String>) {
        let mut downloads = self.downloads.lock().unwrap();
        match error {
            Some(error) => {
                if let Some(d) = downloads.get_mut(file) {
                    d.error = Some(error);
                }
            }
            None => {
                downloads.remove(file);
            }
        }
    }

    /// Forgets a failed download.
    pub fn dismiss(&self, file: &str) {
        let mut downloads = self.downloads.lock().unwrap();
        if downloads.get(file).is_some_and(|d| d.error.is_some()) {
            downloads.remove(file);
        }
    }

    /// Downloads `wanted` into the models folder (llama-server too, the first time), checking it's
    /// a GGUF file and, for a catalog model, its SHA-256. `keep_going(done, total)` is asked as it
    /// comes; false cancels. Returns the file's SHA-256.
    pub async fn fetch(
        &self,
        wanted: &Wanted,
        keep_going: impl Fn(u64, Option<u64>) -> bool,
    ) -> Result<String> {
        if self.external.is_none() {
            self.program().await?;
        }
        let dir = self.models_dir();
        tokio::fs::create_dir_all(&dir).await?;
        let path = dir.join(&wanted.file);
        if tokio::fs::try_exists(&path).await? {
            bail!("{} is already downloaded", wanted.file);
        }
        let part = dir.join(format!("{}.part", wanted.file));
        let saved = save(
            &self.client,
            &wanted.url,
            &part,
            Check {
                sha256: wanted.sha256.as_deref(),
                most: None,
                gguf: true,
            },
            |done, total| {
                if let Some(d) = self.downloads.lock().unwrap().get_mut(&wanted.file) {
                    d.done = done;
                    d.total = total;
                }
                keep_going(done, total)
            },
        )
        .await;
        match saved {
            Ok(sha) => {
                tokio::fs::rename(&part, &path).await?;
                // The router reads the folder when it starts.
                self.stop().await;
                Ok(sha)
            }
            Err(e) => {
                let _ = tokio::fs::remove_file(&part).await;
                Err(e)
            }
        }
    }

    /// Removes a downloaded model's file.
    pub async fn remove(&self, file: &str) -> Result<()> {
        self.stop().await;
        let path = self.models_dir().join(file);
        match tokio::fs::remove_file(&path).await {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                Err(e).with_context(|| format!("removing {}", path.display()))
            }
            _ => Ok(()),
        }
    }

    /// Stops llama-server (it starts again at the next request).
    pub async fn stop(&self) {
        if let Some(mut running) = self.process.lock().await.take() {
            let _ = running.child.kill().await;
        }
    }

    /// The model in memory now, by name (its file without `.gguf`).
    pub async fn loaded(&self) -> Option<String> {
        let (root, key) = {
            let mut process = self.process.lock().await;
            if !process.as_mut().is_some_and(alive) {
                *process = None;
            }
            match (&self.external, process.as_ref()) {
                (Some((url, key)), _) => (url.clone(), key.clone()),
                (None, Some(running)) => (running.root.clone(), running.key.clone()),
                (None, None) => return None,
            }
        };
        let models = self.models(&root, &key).await.ok()?;
        models
            .into_iter()
            .find_map(|(id, status)| (status["value"] == "loaded").then_some(id))
    }

    /// The address (OpenAI-style, ending in `/v1`) and key to ask model `name` at, once it's
    /// loaded: llama-server starts first when it isn't running.
    pub async fn endpoint(&self, name: &str) -> Result<(String, String)> {
        let (root, key) = match &self.external {
            Some((url, key)) => (url.clone(), key.clone()),
            None => {
                let mut process = self.process.lock().await;
                if !process.as_mut().is_some_and(alive) {
                    *process = Some(self.start().await?);
                }
                let running = process.as_ref().expect("started");
                (running.root.clone(), running.key.clone())
            }
        };
        self.load(&root, &key, name).await?;
        Ok((format!("{root}/v1"), key))
    }

    async fn models(&self, root: &str, key: &str) -> Result<Vec<(String, Value)>> {
        let body: Value = self
            .client
            .get(format!("{root}/v1/models"))
            .bearer_auth(key)
            .timeout(Duration::from_secs(10))
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        Ok(body["data"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|m| Some((m["id"].as_str()?.to_owned(), m["status"].clone())))
            .collect())
    }

    /// Loads model `name` (unloading the one before) and waits until it's ready.
    async fn load(&self, root: &str, key: &str, name: &str) -> Result<()> {
        let status = |models: Vec<(String, Value)>| {
            models
                .into_iter()
                .find_map(|(id, status)| (id == name).then_some(status))
        };
        match status(self.models(root, key).await?) {
            None => bail!("the model file {name}.gguf is missing: download it again"),
            Some(s) if s["value"] == "loaded" => return Ok(()),
            Some(_) => {}
        }
        // Refused when another request started loading it: the wait below covers both.
        let _ = self
            .client
            .post(format!("{root}/models/load"))
            .bearer_auth(key)
            .json(&json!({ "model": name }))
            .timeout(Duration::from_secs(10))
            .send()
            .await?;
        let started = Instant::now();
        let mut seen_loading = false;
        while started.elapsed() < LOADING {
            if let Some(s) = status(self.models(root, key).await?) {
                match s["value"].as_str() {
                    Some("loaded") => return Ok(()),
                    Some("loading") => seen_loading = true,
                    // A failure from before shows until this load starts.
                    _ if s["failed"] == true
                        && (seen_loading || started.elapsed() > Duration::from_secs(3)) =>
                    {
                        bail!(
                            "{name} couldn't be loaded: not enough memory, or a file llama.cpp can't read (see the server log)"
                        )
                    }
                    _ => {}
                }
            }
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
        bail!("{name} took more than 10 minutes to load")
    }

    async fn start(&self) -> Result<Running> {
        let program = self.program().await?;
        let models = self.models_dir();
        tokio::fs::create_dir_all(&models).await?;
        let pid_file = self.data_dir.join("tools").join("llama-server.pid");
        stop_stale(&pid_file).await;
        let port = std::net::TcpListener::bind("127.0.0.1:0")?
            .local_addr()?
            .port();
        let key = hex(&rand::random::<[u8; 16]>());
        let mut child = tokio::process::Command::new(&program)
            .arg("--models-dir")
            .arg(&models)
            .args(["--models-max", "1", "--sleep-idle-seconds", IDLE_SECONDS])
            .args(["--ctx-size", CONTEXT, "--host", "127.0.0.1", "--no-webui"])
            // No thinking first: Lithium asks for short JSON answers and tool calls, which thinking
            // makes minutes long on modest hardware (and small models think without end).
            .args(["--reasoning-budget", "0"])
            .args(["--port", &port.to_string(), "--api-key", &key])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .with_context(|| format!("starting {}", program.display()))?;
        if let Some(pid) = child.id() {
            tokio::fs::write(&pid_file, pid.to_string()).await?;
        }
        if let Some(stderr) = child.stderr.take() {
            tokio::spawn(async move {
                let mut lines = tokio::io::BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    tracing::debug!(target: "llama_server", "{line}");
                }
            });
        }
        let root = format!("http://127.0.0.1:{port}");
        for _ in 0..120 {
            if let Some(status) = child.try_wait()? {
                bail!("llama-server stopped as it started ({status})");
            }
            let health = self
                .client
                .get(format!("{root}/health"))
                .timeout(Duration::from_secs(2))
                .send()
                .await;
            if health.is_ok_and(|r| r.status().is_success()) {
                tracing::info!(port, "llama-server started");
                return Ok(Running { child, root, key });
            }
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
        bail!("llama-server didn't start within 30 seconds")
    }

    /// llama-server: the one configured, else the one downloaded, else downloaded now.
    async fn program(&self) -> Result<PathBuf> {
        if let Some(path) = std::env::var_os("LITHIUM_LLAMA_SERVER") {
            return Ok(path.into());
        }
        let _one = self.program.lock().await;
        let dir = self.data_dir.join("tools").join(format!("llama-{BUILD}"));
        if let Some(found) = find_program(&dir) {
            return Ok(found);
        }
        let Some(archive) = archive() else {
            bail!(
                "Lithium can't run AI models on this platform ({TARGET}) yet: use Ollama or LM Studio"
            );
        };
        let sha = pinned(PINNED, &archive)
            .with_context(|| format!("{archive} isn't pinned in llama.sha256"))?;
        let base = std::env::var("LITHIUM_LLAMA_DOWNLOADS").unwrap_or_else(|_| RELEASES.into());
        let url = format!("{}/{BUILD}/{archive}", base.trim_end_matches('/'));
        tracing::info!("getting llama.cpp's llama-server {BUILD}, to run local AI models");
        tokio::fs::create_dir_all(&dir).await?;
        let file = dir.join(&archive);
        let saved = save(
            &self.client,
            &url,
            &file,
            Check {
                sha256: Some(sha),
                most: Some(MOST_ARCHIVE),
                gguf: false,
            },
            |_, _| true,
        )
        .await;
        if let Err(e) = saved {
            let _ = tokio::fs::remove_file(&file).await;
            return Err(e);
        }
        // tar reads both .tar.gz and .zip (Windows 10 and later have bsdtar), symbolic links kept.
        let unpacked = tokio::process::Command::new("tar")
            .arg("-xf")
            .arg(&file)
            .arg("-C")
            .arg(&dir)
            .output()
            .await
            .context("running tar to unpack llama-server")?;
        let _ = tokio::fs::remove_file(&file).await;
        if !unpacked.status.success() {
            bail!(
                "couldn't unpack llama-server: {}",
                String::from_utf8_lossy(&unpacked.stderr).trim()
            );
        }
        let program = find_program(&dir).context("llama-server isn't in its archive")?;
        // A build for a newer system (glibc) says so here rather than at the first question.
        let version = tokio::process::Command::new(&program)
            .arg("--version")
            .output()
            .await?;
        if !version.status.success() {
            let said = String::from_utf8_lossy(&version.stderr);
            let _ = tokio::fs::remove_dir_all(&dir).await;
            bail!(
                "llama-server doesn't run on this system (it needs glibc 2.38 on Linux, as in Ubuntu 24.04 or Debian 13): {}",
                said.lines().next().unwrap_or("").trim()
            );
        }
        Ok(program)
    }
}

/// Stops the llama-server a server that didn't stop cleanly left running (its pid in `pid_file`),
/// after checking the pid is still a llama-server's.
async fn stop_stale(pid_file: &Path) {
    let Ok(pid) = tokio::fs::read_to_string(pid_file).await else {
        return;
    };
    let Ok(pid) = pid.trim().parse::<usize>() else {
        return;
    };
    let _ = tokio::task::spawn_blocking(move || {
        let pid = sysinfo::Pid::from(pid);
        let mut system = sysinfo::System::new();
        system.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[pid]), true);
        if let Some(process) = system.process(pid)
            && process.name().to_string_lossy().starts_with("llama-server")
        {
            tracing::info!(%pid, "stopping the llama-server left running");
            process.kill();
        }
    })
    .await;
}

fn alive(running: &mut Running) -> bool {
    matches!(running.child.try_wait(), Ok(None))
}

/// This platform's llama-server archive: Vulkan builds, which use the CPU when there's no GPU.
fn archive() -> Option<String> {
    let platform = match TARGET {
        "aarch64-apple-darwin" => "macos-arm64.tar.gz",
        "x86_64-apple-darwin" => "macos-x64.tar.gz",
        "x86_64-unknown-linux-gnu" => "ubuntu-vulkan-x64.tar.gz",
        "aarch64-unknown-linux-gnu" => "ubuntu-vulkan-arm64.tar.gz",
        "x86_64-pc-windows-msvc" => "win-vulkan-x64.zip",
        "aarch64-pc-windows-msvc" => "win-vulkan-arm64.zip",
        _ => return None,
    };
    Some(format!("llama-{BUILD}-bin-{platform}"))
}

fn find_program(dir: &Path) -> Option<PathBuf> {
    let name = if cfg!(windows) {
        "llama-server.exe"
    } else {
        "llama-server"
    };
    walkdir::WalkDir::new(dir)
        .max_depth(3)
        .into_iter()
        .flatten()
        .find(|e| e.file_type().is_file() && e.file_name() == name)
        .map(walkdir::DirEntry::into_path)
}

/// A Hugging Face GGUF file's download address and file name, from its page or download link
/// (`{hub}/{owner}/{repo}/blob|resolve/{revision}/…/{file}.gguf`).
pub fn hub_file(hub: &str, url: &str) -> Result<(String, String), String> {
    let refused = || {
        format!(
            "enter a .gguf file's address on Hugging Face, like {hub}/owner/model-GGUF/blob/main/model-Q4_K_M.gguf"
        )
    };
    let rest = url
        .split(['?', '#'])
        .next()
        .and_then(|u| u.strip_prefix(hub))
        .and_then(|u| u.strip_prefix('/'))
        .ok_or_else(refused)?;
    let parts: Vec<&str> = rest.split('/').collect();
    let [owner, repo, kind, revision, path @ ..] = parts.as_slice() else {
        return Err(refused());
    };
    let file = *path.last().ok_or_else(refused)?;
    let safe = |s: &str| {
        !s.is_empty()
            && s != "."
            && s != ".."
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    };
    if !matches!(*kind, "blob" | "resolve")
        || ![owner, repo, revision].iter().all(|s| safe(s))
        || !path.iter().all(|s| safe(s))
        || !file.to_ascii_lowercase().ends_with(".gguf")
    {
        return Err(refused());
    }
    if is_split(file) {
        return Err(
            "this model is split into several files: Lithium runs single-file models".into(),
        );
    }
    Ok((
        format!("{hub}/{owner}/{repo}/resolve/{revision}/{}", path.join("/")),
        file.to_owned(),
    ))
}

/// `name-00001-of-00003.gguf`: one part of a split model.
fn is_split(file: &str) -> bool {
    let stem = file.to_ascii_lowercase();
    let stem = stem.trim_end_matches(".gguf");
    stem.rsplit_once("-of-").is_some_and(|(before, count)| {
        count.len() == 5
            && count.chars().all(|c| c.is_ascii_digit())
            && before
                .rsplit_once('-')
                .is_some_and(|(_, n)| n.len() == 5 && n.chars().all(|c| c.is_ascii_digit()))
    })
}

struct Check<'a> {
    sha256: Option<&'a str>,
    most: Option<u64>,
    /// The file must start with GGUF's magic bytes.
    gguf: bool,
}

/// Streams `url` into `path`, checking it as it comes; returns its SHA-256.
async fn save(
    client: &reqwest::Client,
    url: &str,
    path: &Path,
    check: Check<'_>,
    keep_going: impl Fn(u64, Option<u64>) -> bool,
) -> Result<String> {
    let response = client
        .get(url)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .with_context(|| format!("downloading {url}"))?;
    let total = response.content_length();
    if let (Some(total), Some(most)) = (total, check.most)
        && total > most
    {
        bail!("{url} is too big");
    }
    if let Some(total) = total {
        let dir = path.parent().unwrap_or(path).to_path_buf();
        let free = tokio::task::spawn_blocking(move || fs4::statvfs(dir))
            .await??
            .available_space();
        // Room to spare: a full disk stops the server's database too.
        if free < total + (1 << 30) {
            bail!(
                "not enough free space: it needs {:.1} GB, {:.1} GB are free",
                total as f64 / 1e9,
                free as f64 / 1e9
            );
        }
    }
    let mut out = tokio::fs::File::create(path).await?;
    let mut hasher = Sha256::new();
    let mut done = 0u64;
    let mut stream = response.bytes_stream();
    let mut last = Instant::now();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.with_context(|| format!("downloading {url}"))?;
        if check.gguf && done < 4 {
            let start = done as usize;
            let head = &b"GGUF"[start..4.min(start + chunk.len())];
            if !chunk.starts_with(head) {
                bail!("this file isn't a GGUF model");
            }
        }
        done += chunk.len() as u64;
        if check.most.is_some_and(|most| done > most) {
            bail!("{url} is too big");
        }
        hasher.update(&chunk);
        out.write_all(&chunk).await?;
        if last.elapsed() > Duration::from_millis(500) || total == Some(done) {
            last = Instant::now();
            if !keep_going(done, total) {
                bail!("cancelled");
            }
        }
    }
    out.flush().await?;
    if check.gguf && done < 4 {
        bail!("this file isn't a GGUF model");
    }
    let got = hex(&hasher.finalize());
    if let Some(expected) = check.sha256
        && got != expected
    {
        bail!("the file isn't the expected one (SHA-256 {got}, expected {expected})");
    }
    Ok(got)
}

#[cfg(test)]
mod tests {
    use super::*;

    const HUB: &str = "https://huggingface.co";

    #[test]
    fn hugging_face_addresses() {
        assert_eq!(
            hub_file(
                HUB,
                "https://huggingface.co/ggml-org/Qwen3.5-4B-GGUF/blob/main/Qwen3.5-4B-Q4_K_M.gguf?download=true"
            ),
            Ok((
                "https://huggingface.co/ggml-org/Qwen3.5-4B-GGUF/resolve/main/Qwen3.5-4B-Q4_K_M.gguf".into(),
                "Qwen3.5-4B-Q4_K_M.gguf".into()
            ))
        );
        assert_eq!(
            hub_file(HUB, "https://huggingface.co/a/b/resolve/abc123/sub/m.gguf")
                .unwrap()
                .1,
            "m.gguf"
        );
        for refused in [
            "https://example.com/a/b/resolve/main/m.gguf",
            "https://huggingface.co.evil.com/a/b/resolve/main/m.gguf",
            "https://huggingface.co/a/b/resolve/main/m.bin",
            "https://huggingface.co/a/b/tree/main/m.gguf",
            "https://huggingface.co/a/b/resolve/main/../m.gguf",
            "https://huggingface.co/a/b/resolve/main/m%2F.gguf",
            "https://huggingface.co/a/b",
        ] {
            assert!(hub_file(HUB, refused).is_err(), "{refused}");
        }
        assert!(
            hub_file(
                HUB,
                "https://huggingface.co/a/b/resolve/main/Q-00001-of-00003.gguf"
            )
            .unwrap_err()
            .contains("split")
        );
    }

    #[test]
    fn split_files() {
        assert!(is_split("Qwen4-35B-A3B-Q4_K-00002-of-00003.gguf"));
        assert!(!is_split("Qwen3.5-4B-Q4_K_M.gguf"));
        assert!(!is_split("model-of-00003.gguf"));
    }

    #[test]
    fn catalog_is_pinned_and_sorted() {
        for model in CATALOG {
            assert_eq!(model.sha256.len(), 64, "{}", model.id);
            assert_eq!(model.revision.len(), 40, "{}", model.id);
            assert!(model.file.ends_with(".gguf") && !is_split(model.file));
            assert!(
                hub_file(
                    HUB,
                    &format!(
                        "{HUB}/{}/resolve/{}/{}",
                        model.repo, model.revision, model.file
                    )
                )
                .is_ok()
            );
        }
        assert!(CATALOG.windows(2).all(|w| w[0].size <= w[1].size));
    }

    #[test]
    fn every_platform_build_is_pinned() {
        for target in [
            "macos-arm64.tar.gz",
            "macos-x64.tar.gz",
            "ubuntu-vulkan-x64.tar.gz",
            "ubuntu-vulkan-arm64.tar.gz",
            "win-vulkan-x64.zip",
            "win-vulkan-arm64.zip",
        ] {
            let file = format!("llama-{BUILD}-bin-{target}");
            assert!(
                pinned(PINNED, &file).is_some_and(|s| s.len() == 64),
                "{file}"
            );
        }
    }

    #[tokio::test]
    async fn downloads_are_checked() {
        use axum::{Router, routing::get};
        let app = Router::new()
            .route("/ok.gguf", get(|| async { b"GGUF-model".to_vec() }))
            .route("/not.gguf", get(|| async { b"<html>".to_vec() }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await });
        let dir = tempfile::tempdir().unwrap();
        let client = reqwest::Client::new();
        let path = dir.path().join("m");
        let gguf = |sha256| Check {
            sha256,
            most: None,
            gguf: true,
        };
        let sha = save(
            &client,
            &format!("{base}/ok.gguf"),
            &path,
            gguf(None),
            |_, _| true,
        )
        .await
        .unwrap();
        assert_eq!(sha, hex(&Sha256::digest(b"GGUF-model")));
        assert!(
            save(
                &client,
                &format!("{base}/ok.gguf"),
                &path,
                gguf(Some("00")),
                |_, _| true
            )
            .await
            .unwrap_err()
            .to_string()
            .contains("expected")
        );
        assert!(
            save(
                &client,
                &format!("{base}/not.gguf"),
                &path,
                gguf(None),
                |_, _| true
            )
            .await
            .unwrap_err()
            .to_string()
            .contains("GGUF")
        );
        assert!(
            save(
                &client,
                &format!("{base}/ok.gguf"),
                &path,
                gguf(None),
                |_, _| false
            )
            .await
            .unwrap_err()
            .to_string()
            .contains("cancelled")
        );
    }
}
