//! Configuration: defaults < TOML file < `LITHIUM_*` env < CLI flags.

use std::net::{IpAddr, Ipv4Addr};
use std::path::{Path, PathBuf};

use anyhow::{Context, Result, anyhow};
use clap::{Parser, Subcommand, ValueEnum};
use serde::Deserialize;

pub const DEFAULT_PORT: u16 = 8730;
pub const CONFIG_FILE_NAME: &str = "lithium.toml";

/// Whether to look for hardware video encoders.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, ValueEnum)]
#[serde(rename_all = "lowercase")]
pub enum HardwareAcceleration {
    #[default]
    Auto,
    None,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, ValueEnum)]
#[serde(rename_all = "lowercase")]
pub enum LogFormat {
    #[default]
    Pretty,
    Json,
}

/// Command-line flags. Each one can also come from its `LITHIUM_*` variable.
#[derive(Debug, Default, Parser)]
#[command(name = "lithium-server", version, about = "Lithium media server")]
pub struct Cli {
    /// Print the OpenAPI document as JSON and exit
    #[arg(long)]
    pub openapi: bool,
    /// Config file [default: <data dir>/lithium.toml, optional]
    #[arg(long, env = "LITHIUM_CONFIG", global = true)]
    pub config: Option<PathBuf>,
    /// Data directory (database, config)
    #[arg(long, env = "LITHIUM_DATA_DIR", global = true)]
    pub data_dir: Option<PathBuf>,
    /// Address to listen on [default: 0.0.0.0]
    #[arg(long, env = "LITHIUM_HOST")]
    pub host: Option<IpAddr>,
    /// Port to listen on [default: 8730]
    #[arg(long, env = "LITHIUM_PORT")]
    pub port: Option<u16>,
    /// Directory containing the web UI build [default: `web` next to the server, when there]
    #[arg(long, env = "LITHIUM_UI_DIR")]
    pub ui_dir: Option<PathBuf>,
    /// Log filter, e.g. `info` or `lithium_server=debug` [default: info]
    #[arg(long, env = "LITHIUM_LOG")]
    pub log: Option<String>,
    /// Log format [default: pretty]
    #[arg(long, env = "LITHIUM_LOG_FORMAT", value_enum)]
    pub log_format: Option<LogFormat>,
    /// ffprobe program used to read media information [default: the one bundled with Lithium,
    /// else downloaded, else on PATH]
    #[arg(long, env = "LITHIUM_FFPROBE")]
    pub ffprobe: Option<PathBuf>,
    /// Advertise the server on the local network (mDNS) [default: true]
    #[arg(long, env = "LITHIUM_DISCOVERY")]
    pub discovery: Option<bool>,
    /// ffmpeg program used for direct stream and transcoding [default: the one bundled with
    /// Lithium, else downloaded, else on PATH]
    #[arg(long, env = "LITHIUM_FFMPEG")]
    pub ffmpeg: Option<PathBuf>,
    /// Use hardware video encoders when available [default: auto]
    #[arg(long, env = "LITHIUM_HARDWARE_ACCELERATION", value_enum)]
    pub hardware_acceleration: Option<HardwareAcceleration>,
    /// Maximum simultaneous conversions [default: 4]
    #[arg(long, env = "LITHIUM_MAX_TRANSCODES")]
    pub max_transcodes: Option<usize>,
    /// The app that starts this server (`desktop`), so the server overview says how to change things.
    #[arg(long, env = "LITHIUM_LAUNCHED_BY", hide = true)]
    pub launched_by: Option<String>,
    /// The per-launch secret of the app that manages this server (see `api::manager`).
    #[arg(
        long,
        env = "LITHIUM_MANAGER_SECRET",
        hide = true,
        hide_env_values = true
    )]
    pub manager_secret: Option<String>,
    /// Without a command, the server runs.
    #[command(subcommand)]
    pub command: Option<Command>,
}

/// Commands that do one thing and exit, without starting the server.
#[derive(Debug, Subcommand)]
pub enum Command {
    /// Print the server's name, or rename it: `lithium-server name "Living room"`
    Name {
        /// The new name, 1 to 100 characters
        name: Option<String>,
    },
}

/// Where the data folder was chosen.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize, utoipa::ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum DataDirSource {
    /// The per-OS default.
    #[default]
    Default,
    /// `--data-dir`.
    Flag,
    /// `LITHIUM_DATA_DIR`.
    Env,
    /// `data_dir` in the config file.
    File,
    /// The desktop app, which keeps its server's data in its own folder.
    Desktop,
    /// The Lithium Server app, which passes `--data-dir` from its settings.
    #[serde(rename = "server-app")]
    ServerApp,
}

/// A secret that never shows in logs or `Debug` output.
#[derive(Clone, PartialEq, Eq)]
pub struct Secret(pub String);

impl std::fmt::Debug for Secret {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Secret(..)")
    }
}

/// Settings accepted in the TOML file.
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct FileConfig {
    data_dir: Option<PathBuf>,
    host: Option<IpAddr>,
    port: Option<u16>,
    ui_dir: Option<PathBuf>,
    log: Option<String>,
    log_format: Option<LogFormat>,
    ffprobe: Option<PathBuf>,
    discovery: Option<bool>,
    ffmpeg: Option<PathBuf>,
    hardware_acceleration: Option<HardwareAcceleration>,
    max_transcodes: Option<usize>,
}

/// Resolved configuration.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Config {
    pub data_dir: PathBuf,
    pub data_dir_source: DataDirSource,
    /// The config file read, if any.
    pub config_file: Option<PathBuf>,
    pub host: IpAddr,
    pub port: u16,
    pub ui_dir: Option<PathBuf>,
    pub log: String,
    pub log_format: LogFormat,
    pub ffprobe: PathBuf,
    pub discovery: bool,
    pub ffmpeg: PathBuf,
    pub hardware_acceleration: HardwareAcceleration,
    pub max_transcodes: usize,
    /// Set when an app manages this server: it unlocks `api::manager` for that app only.
    pub manager_secret: Option<Secret>,
}

impl Config {
    /// Resolves the configuration from flags/env and the optional config file.
    pub fn load(cli: Cli) -> Result<Self> {
        let base_dir = match &cli.data_dir {
            Some(dir) => dir.clone(),
            None => default_data_dir()?,
        };
        let config_file = match &cli.config {
            Some(path) => Some(path.clone()),
            None => Some(base_dir.join(CONFIG_FILE_NAME)).filter(|p| p.exists()),
        };
        let file = match &config_file {
            Some(path) => read_file(path)?,
            None => FileConfig::default(),
        };
        let data_dir_source = if cli.launched_by.as_deref() == Some("desktop") {
            DataDirSource::Desktop
        } else if cli.launched_by.as_deref() == Some("server-app") {
            DataDirSource::ServerApp
        } else if let Some(dir) = &cli.data_dir {
            // clap folds the variable into the flag: it was the variable when they match.
            if std::env::var_os("LITHIUM_DATA_DIR").is_some_and(|v| Path::new(&v) == dir) {
                DataDirSource::Env
            } else {
                DataDirSource::Flag
            }
        } else if file.data_dir.is_some() {
            DataDirSource::File
        } else {
            DataDirSource::Default
        };
        let data_dir = cli
            .data_dir
            .clone()
            .or(file.data_dir.clone())
            .unwrap_or(base_dir);
        Ok(Self {
            data_dir: data_dir.clone(),
            data_dir_source,
            config_file,
            host: cli
                .host
                .or(file.host)
                .unwrap_or(IpAddr::V4(Ipv4Addr::UNSPECIFIED)),
            port: cli.port.or(file.port).unwrap_or(DEFAULT_PORT),
            ui_dir: cli
                .ui_dir
                .or(file.ui_dir)
                .or_else(|| std::env::current_exe().ok().and_then(|exe| ui_beside(&exe))),
            log: cli.log.or(file.log).unwrap_or_else(|| "info".into()),
            log_format: cli.log_format.or(file.log_format).unwrap_or_default(),
            ffprobe: crate::tools::locate("ffprobe", cli.ffprobe.or(file.ffprobe), &data_dir),
            discovery: cli.discovery.or(file.discovery).unwrap_or(true),
            ffmpeg: crate::tools::locate("ffmpeg", cli.ffmpeg.or(file.ffmpeg), &data_dir),
            hardware_acceleration: cli
                .hardware_acceleration
                .or(file.hardware_acceleration)
                .unwrap_or_default(),
            max_transcodes: cli
                .max_transcodes
                .or(file.max_transcodes)
                .unwrap_or(4)
                .max(1),
            manager_secret: cli.manager_secret.filter(|s| !s.is_empty()).map(Secret),
        })
    }
}

fn read_file(path: &Path) -> Result<FileConfig> {
    let text = std::fs::read_to_string(path)
        .with_context(|| format!("cannot read config file {}", path.display()))?;
    toml::from_str(&text).map_err(|e| anyhow!("invalid config file {}: {e}", path.display()))
}

/// The web UI shipped next to the server (`web/` beside it, as server archives have it).
fn ui_beside(exe: &Path) -> Option<PathBuf> {
    let dir = exe.parent()?.join("web");
    dir.join("index.html").is_file().then_some(dir)
}

/// Per-OS data directory: `~/Library/Application Support/Lithium` (macOS),
/// `$XDG_DATA_HOME/lithium` (Linux), `%APPDATA%\Lithium` (Windows).
pub fn default_data_dir() -> Result<PathBuf> {
    let name = if cfg!(any(target_os = "macos", windows)) {
        "Lithium"
    } else {
        "lithium"
    };
    dirs::data_dir().map(|dir| dir.join(name)).ok_or_else(|| {
        anyhow!("cannot determine a data directory; set --data-dir or LITHIUM_DATA_DIR")
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir_with_config(toml: &str) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(CONFIG_FILE_NAME), toml).unwrap();
        dir
    }

    fn cli_in(dir: &Path) -> Cli {
        Cli {
            data_dir: Some(dir.to_path_buf()),
            ..Cli::default()
        }
    }

    #[test]
    fn says_where_the_data_folder_came_from() {
        let dir = tempfile::tempdir().unwrap();
        let config = Config::load(cli_in(dir.path())).unwrap();
        assert_eq!(config.data_dir_source, DataDirSource::Flag);
        assert_eq!(config.config_file, None);

        let desktop = Cli {
            launched_by: Some("desktop".into()),
            ..cli_in(dir.path())
        };
        assert_eq!(
            Config::load(desktop).unwrap().data_dir_source,
            DataDirSource::Desktop
        );
        let server_app = Cli {
            launched_by: Some("server-app".into()),
            ..cli_in(dir.path())
        };
        assert_eq!(
            Config::load(server_app).unwrap().data_dir_source,
            DataDirSource::ServerApp
        );

        let elsewhere = tempfile::tempdir().unwrap();
        let toml = format!("data_dir = {:?}", elsewhere.path());
        let with_file = dir_with_config(&toml);
        let path = with_file.path().join(CONFIG_FILE_NAME);
        let config = Config::load(Cli {
            config: Some(path.clone()),
            ..Cli::default()
        })
        .unwrap();
        assert_eq!(config.data_dir_source, DataDirSource::File);
        assert_eq!(config.data_dir, elsewhere.path());
        assert_eq!(config.config_file, Some(path));
    }

    #[test]
    fn defaults_without_file() {
        let dir = tempfile::tempdir().unwrap();
        let config = Config::load(cli_in(dir.path())).unwrap();
        assert_eq!(config.host, IpAddr::V4(Ipv4Addr::UNSPECIFIED));
        assert_eq!(config.port, DEFAULT_PORT);
        assert_eq!(config.data_dir, dir.path());
        assert_eq!(config.ui_dir, None);
        assert_eq!(config.log, "info");
        assert_eq!(config.log_format, LogFormat::Pretty);
        assert_eq!(config.ffprobe, PathBuf::from("ffprobe"));
        assert!(config.discovery);
        assert_eq!(config.ffmpeg, PathBuf::from("ffmpeg"));
        assert_eq!(config.hardware_acceleration, HardwareAcceleration::Auto);
        assert_eq!(config.max_transcodes, 4);
    }

    #[test]
    fn transcoding_settings_from_file() {
        let dir = dir_with_config(
            "hardware_acceleration = \"none\"\nmax_transcodes = 2\nffmpeg = \"/opt/ff/ffmpeg\"\n",
        );
        let config = Config::load(cli_in(dir.path())).unwrap();
        assert_eq!(config.hardware_acceleration, HardwareAcceleration::None);
        assert_eq!(config.max_transcodes, 2);
        assert_eq!(config.ffmpeg, PathBuf::from("/opt/ff/ffmpeg"));
    }

    #[test]
    fn discovery_can_be_turned_off() {
        let dir = dir_with_config("discovery = false\n");
        assert!(!Config::load(cli_in(dir.path())).unwrap().discovery);
        let flag = Cli::try_parse_from(["lithium-server", "--discovery", "false"]).unwrap();
        assert_eq!(flag.discovery, Some(false));
    }

    #[test]
    fn ffprobe_from_file_or_flag() {
        let dir = dir_with_config("ffprobe = \"/opt/ffmpeg/bin/ffprobe\"\n");
        assert_eq!(
            Config::load(cli_in(dir.path())).unwrap().ffprobe,
            PathBuf::from("/opt/ffmpeg/bin/ffprobe")
        );
        let cli = Cli {
            ffprobe: Some("/usr/bin/ffprobe".into()),
            ..cli_in(dir.path())
        };
        assert_eq!(
            Config::load(cli).unwrap().ffprobe,
            PathBuf::from("/usr/bin/ffprobe")
        );
    }

    #[test]
    fn default_data_dir_is_per_os() {
        let dir = default_data_dir().unwrap();
        let name = dir.file_name().unwrap().to_str().unwrap();
        assert_eq!(name.to_lowercase(), "lithium");
    }

    #[test]
    fn file_overrides_defaults() {
        let dir = dir_with_config("port = 9000\nlog_format = \"json\"\n");
        let config = Config::load(cli_in(dir.path())).unwrap();
        assert_eq!(config.port, 9000);
        assert_eq!(config.log_format, LogFormat::Json);
    }

    #[test]
    fn env_or_flag_overrides_file() {
        let dir = dir_with_config("port = 9000\n");
        let cli = Cli {
            port: Some(9100),
            ..cli_in(dir.path())
        };
        assert_eq!(Config::load(cli).unwrap().port, 9100);
    }

    #[test]
    fn flag_overrides_env() {
        // The only test that touches the process environment.
        // SAFETY: no other test reads or writes LITHIUM_PORT.
        unsafe { std::env::set_var("LITHIUM_PORT", "9100") };
        let from_env = Cli::try_parse_from(["lithium-server"]).unwrap();
        let from_flag = Cli::try_parse_from(["lithium-server", "--port", "9200"]).unwrap();
        unsafe { std::env::remove_var("LITHIUM_PORT") };
        assert_eq!(from_env.port, Some(9100));
        assert_eq!(from_flag.port, Some(9200));
    }

    #[test]
    fn explicit_config_path_must_exist() {
        let dir = tempfile::tempdir().unwrap();
        let cli = Cli {
            config: Some(dir.path().join("missing.toml")),
            ..cli_in(dir.path())
        };
        let err = format!("{:#}", Config::load(cli).unwrap_err());
        assert!(err.contains("missing.toml"), "{err}");
    }

    #[test]
    fn invalid_toml_names_the_file() {
        let dir = dir_with_config("port = \n");
        let err = format!("{:#}", Config::load(cli_in(dir.path())).unwrap_err());
        assert!(err.contains(CONFIG_FILE_NAME), "{err}");
        assert!(err.contains("line 1"), "{err}");
    }

    #[test]
    fn unknown_key_is_rejected() {
        let dir = dir_with_config("prot = 9000\n");
        let err = format!("{:#}", Config::load(cli_in(dir.path())).unwrap_err());
        assert!(err.contains("prot"), "{err}");
    }

    #[test]
    fn wrong_type_is_rejected() {
        let dir = dir_with_config("port = \"high\"\n");
        let err = format!("{:#}", Config::load(cli_in(dir.path())).unwrap_err());
        assert!(err.contains("port"), "{err}");
    }

    #[test]
    fn the_ui_next_to_the_server_is_found() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("lithium-server");
        assert_eq!(ui_beside(&exe), None);
        std::fs::create_dir_all(dir.path().join("web")).unwrap();
        assert_eq!(ui_beside(&exe), None, "a folder without the UI");
        std::fs::write(dir.path().join("web/index.html"), "<!doctype html>").unwrap();
        assert_eq!(ui_beside(&exe), Some(dir.path().join("web")));
    }
}
