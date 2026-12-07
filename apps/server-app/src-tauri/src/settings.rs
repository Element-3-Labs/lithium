//! The app's settings (`settings.json` in its data folder), and the server flags they make.
//! Flags override the server's own `lithium.toml`, so the app only passes what it sets.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

pub const DEFAULT_PORT: u16 = 8730;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    /// None: the standalone server's default folder (see `default_data_dir`).
    pub data_dir: Option<PathBuf>,
    /// Reachable and announced on the home network; off: this computer only.
    pub share: bool,
    pub start_at_login: bool,
    /// Start the server when the app opens.
    pub start_server: bool,
    /// Install updates when the server is idle; off: ask first.
    pub auto_update: bool,
    // Advanced.
    pub port: u16,
    pub hardware_acceleration: bool,
    /// None: the server's default.
    pub max_transcodes: Option<usize>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            data_dir: None,
            share: true,
            start_at_login: true,
            start_server: true,
            auto_update: true,
            port: DEFAULT_PORT,
            hardware_acceleration: true,
            max_transcodes: None,
        }
    }
}

impl Settings {
    /// The saved settings, or the defaults when there are none or they can't be read.
    pub fn load(path: &Path) -> Self {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, path: &Path) -> Result<(), String> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let text = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        std::fs::write(path, text).map_err(|e| e.to_string())
    }

    /// The server's flags. `data_dir` is the resolved folder (this or the default).
    pub fn args(&self, data_dir: &Path) -> Vec<String> {
        let mut args = vec![
            "--launched-by".into(),
            "server-app".into(),
            "--data-dir".into(),
            data_dir.display().to_string(),
            "--port".into(),
            self.port.to_string(),
            "--log-format".into(),
            "json".into(),
        ];
        if !self.share {
            args.extend(["--host", "127.0.0.1", "--discovery", "false"].map(String::from));
        }
        if !self.hardware_acceleration {
            args.extend(["--hardware-acceleration", "none"].map(String::from));
        }
        if let Some(max) = self.max_transcodes {
            args.extend(["--max-transcodes".into(), max.max(1).to_string()]);
        }
        args
    }

    /// Whether going from `self` to `new` needs the server to restart.
    pub fn restart_needed(&self, new: &Settings) -> bool {
        self.data_dir != new.data_dir
            || self.share != new.share
            || self.port != new.port
            || self.hardware_acceleration != new.hardware_acceleration
            || self.max_transcodes != new.max_transcodes
    }
}

/// The standalone server's default data folder: the one it uses when started without
/// `--data-dir`, so someone coming from the archive keeps their library.
pub fn default_data_dir(system_data_dir: &Path) -> PathBuf {
    system_data_dir.join(if cfg!(any(target_os = "macos", windows)) {
        "Lithium"
    } else {
        "lithium"
    })
}

/// The name a new server takes: the hostname without its domain, as the server picks it.
pub fn suggested_name(hostname: &str) -> String {
    match hostname.split('.').next().unwrap_or_default().trim() {
        "" => "Lithium".into(),
        host => host.into(),
    }
}

/// A name as typed, trimmed; None unless it is 1 to 100 characters (the server's rule).
pub fn clean_name(name: &str) -> Option<&str> {
    let name = name.trim();
    (1..=100).contains(&name.chars().count()).then_some(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_follow_the_servers_rules() {
        assert_eq!(suggested_name("MacBook-Pro.local"), "MacBook-Pro");
        assert_eq!(suggested_name(""), "Lithium");
        assert_eq!(clean_name(" Attic "), Some("Attic"));
        assert_eq!(clean_name(" "), None);
        assert_eq!(clean_name(&"a".repeat(101)), None);
    }

    #[test]
    fn defaults_share_on_the_usual_port() {
        let args = Settings::default().args(Path::new("/data"));
        assert_eq!(
            args,
            [
                "--launched-by",
                "server-app",
                "--data-dir",
                "/data",
                "--port",
                "8730",
                "--log-format",
                "json"
            ]
        );
    }

    #[test]
    fn not_shared_stays_on_this_computer_and_quiet() {
        let settings = Settings {
            share: false,
            ..Settings::default()
        };
        let args = settings.args(Path::new("/data")).join(" ");
        assert!(
            args.ends_with("--host 127.0.0.1 --discovery false"),
            "{args}"
        );
    }

    #[test]
    fn advanced_values_only_when_set() {
        let settings = Settings {
            hardware_acceleration: false,
            max_transcodes: Some(0),
            port: 9000,
            ..Settings::default()
        };
        let args = settings.args(Path::new("/data")).join(" ");
        assert!(args.contains("--port 9000"), "{args}");
        assert!(args.contains("--hardware-acceleration none"), "{args}");
        assert!(args.contains("--max-transcodes 1"), "{args}");
    }

    #[test]
    fn unreadable_settings_fall_back_to_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, "{ not json").unwrap();
        assert_eq!(Settings::load(&path), Settings::default());
        // Missing keys take their default; saved ones are kept.
        std::fs::write(&path, r#"{"share": false}"#).unwrap();
        assert!(!Settings::load(&path).share);
        assert!(Settings::load(&path).auto_update);
    }

    #[test]
    fn only_server_settings_need_a_restart() {
        let old = Settings::default();
        let login = Settings {
            start_at_login: false,
            auto_update: false,
            ..old.clone()
        };
        assert!(!old.restart_needed(&login));
        let port = Settings {
            port: 9000,
            ..old.clone()
        };
        assert!(old.restart_needed(&port));
    }
}
