//! Folder picker: lists server directories for choosing library folders.

use std::path::{Path, PathBuf};

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiQuery};

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct FolderQuery {
    /// Absolute directory path. Defaults to the server user's home directory.
    pub path: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Directory {
    pub name: String,
    pub path: String,
    /// Why this server can't read the folder (so it can't be a library folder), or `null`.
    pub unavailable: Option<String>,
    /// Why media doesn't belong here (a system folder, Lithium's own data), or `null`. It can
    /// still be chosen, after a confirmation.
    pub warning: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Listing {
    pub path: String,
    /// `null` at a filesystem root.
    pub parent: Option<String>,
    pub directories: Vec<Directory>,
    /// The listed folder's own warning, as for a directory.
    pub warning: Option<String>,
}

/// Subdirectories of a server path (admins only).
#[utoipa::path(
    operation_id = "list_folders",
    get,
    path = "/filesystem",
    tag = "libraries",
    params(FolderQuery),
    responses(
        (status = 200, body = Listing),
        (status = 400, description = "Not a readable directory", body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
    )
)]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<FolderQuery>,
) -> Result<Json<Listing>, ApiError> {
    current.require_admin()?;
    let path = match query.path {
        Some(path) => PathBuf::from(path),
        None => dirs::home_dir().unwrap_or_else(|| PathBuf::from("/")),
    };
    let home = dirs::home_dir();
    let avoid = avoided(home.as_deref(), &state.data_dir);
    let listing = tokio::task::spawn_blocking(move || read(&path, &avoid))
        .await
        .map_err(anyhow::Error::from)??;
    Ok(Json(listing))
}

fn read(path: &Path, avoid: &[(PathBuf, &'static str)]) -> Result<Listing, ApiError> {
    let unreadable =
        || ApiError::BadRequest(format!("{} is not a readable directory", path.display()));
    if !path.is_absolute() {
        return Err(unreadable());
    }
    let entries = std::fs::read_dir(path).map_err(|_| unreadable())?;
    let mut directories: Vec<Directory> = entries
        .filter_map(Result::ok)
        .filter(|entry| entry.path().is_dir())
        .filter_map(|entry| {
            let name = entry.file_name().to_str()?.to_owned();
            let path = entry.path();
            (!name.starts_with('.')).then(|| Directory {
                unavailable: unavailable(&path),
                warning: warning(&path, avoid),
                path: path.to_string_lossy().into_owned(),
                name,
            })
        })
        .collect();
    directories.sort_by_key(|d| d.name.to_lowercase());
    Ok(Listing {
        path: path.to_string_lossy().into_owned(),
        parent: path.parent().map(|p| p.to_string_lossy().into_owned()),
        directories,
        warning: warning(path, avoid),
    })
}

const SYSTEM: &str = "A system folder: the computer’s own files live here, not media. A library here would scan them all.";
const APPS: &str = "Apps keep their settings and caches here, not media.";
const DISK: &str = "The whole disk: a library here would scan every file on it.";
const LITHIUM: &str = "Lithium’s own data: its database, caches and pictures live here.";

/// Folders where media doesn't belong, with the reason, on this server's system.
fn avoided(home: Option<&Path>, data_dir: &Path) -> Vec<(PathBuf, &'static str)> {
    let mut list: Vec<(PathBuf, &'static str)> = vec![(data_dir.to_path_buf(), LITHIUM)];
    if cfg!(target_os = "macos") {
        for dir in [
            "/System",
            "/Library",
            "/Applications",
            "/bin",
            "/sbin",
            "/usr",
            "/private",
            "/etc",
            "/var",
            "/tmp",
            "/opt",
            "/cores",
            "/dev",
        ] {
            list.push((dir.into(), SYSTEM));
        }
        if let Some(home) = home {
            list.push((home.join("Library"), APPS));
            list.push((home.join("Applications"), APPS));
        }
    } else if cfg!(windows) {
        for var in [
            "SystemRoot",
            "ProgramFiles",
            "ProgramFiles(x86)",
            "ProgramData",
        ] {
            if let Some(dir) = std::env::var_os(var) {
                list.push((dir.into(), SYSTEM));
            }
        }
        if let Some(home) = home {
            list.push((home.join("AppData"), APPS));
        }
    } else {
        // `/root` isn't listed: in a container it's often the home the server starts in.
        for dir in [
            "/bin", "/boot", "/dev", "/etc", "/lib", "/lib32", "/lib64", "/libx32", "/proc",
            "/run", "/sbin", "/snap", "/sys", "/usr", "/var", "/tmp", "/opt",
        ] {
            list.push((dir.into(), SYSTEM));
        }
        if let Some(home) = home {
            list.push((home.join(".config"), APPS));
            list.push((home.join(".local"), APPS));
        }
    }
    list
}

/// Why `path` (or a folder it's inside) isn't a place for media, if it is one of `avoid`.
fn warning(path: &Path, avoid: &[(PathBuf, &'static str)]) -> Option<String> {
    if path.parent().is_none() {
        return Some(DISK.to_owned());
    }
    // macOS and Windows disks ignore case by default: /system is /System.
    let fold = |p: &Path| {
        let text = p.to_string_lossy().into_owned();
        if cfg!(any(target_os = "macos", windows)) {
            text.to_lowercase()
        } else {
            text
        }
    };
    let path = PathBuf::from(fold(path));
    avoid
        .iter()
        .find(|(dir, _)| path.starts_with(fold(dir)))
        .map(|(_, why)| (*why).to_owned())
}

/// Why the server can't read a folder, or `None` when it can.
#[cfg(unix)]
fn unavailable(path: &Path) -> Option<String> {
    use std::os::unix::ffi::OsStrExt;
    let c_path = std::ffi::CString::new(path.as_os_str().as_bytes()).ok()?;
    // access(2) checks the permission bits without opening the folder: it doesn't set off
    // macOS privacy prompts for every folder listed.
    // SAFETY: `c_path` is a valid NUL-terminated string that outlives the call.
    if unsafe { libc::access(c_path.as_ptr(), libc::R_OK | libc::X_OK) } == 0 {
        return None;
    }
    Some(match std::io::Error::last_os_error().kind() {
        std::io::ErrorKind::PermissionDenied => {
            "Lithium isn’t allowed to read this folder: its permissions keep the server out. Give the server’s user access to it, or pick another folder.".into()
        }
        _ => "Lithium can’t open this folder.".into(),
    })
}

// shortcut: Windows folders are offered as they are; an unreadable one fails when opened. A check
// there needs the folder's ACL against the server's account.
#[cfg(not(unix))]
fn unavailable(_: &Path) -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn system_folders_and_lithiums_own_data_get_a_warning() {
        let home = Path::new("/home/alex");
        let data = Path::new("/srv/lithium");
        let avoid = avoided(Some(home), data);
        if cfg!(windows) {
            return; // Its system folders come from the environment; this checks the Unix ones.
        }
        assert!(
            warning(Path::new("/usr"), &avoid)
                .unwrap()
                .contains("system folder")
        );
        assert!(warning(Path::new("/usr/local/share"), &avoid).is_some());
        assert!(
            warning(Path::new("/srv/lithium/artwork"), &avoid)
                .unwrap()
                .contains("Lithium’s own data")
        );
        assert!(warning(Path::new("/home/alex/Movies"), &avoid).is_none());
        // A sibling whose name only starts the same isn't inside: /usr-media is fine.
        assert!(warning(Path::new("/usr-media"), &avoid).is_none());
        assert!(
            warning(Path::new("/"), &avoid)
                .unwrap()
                .contains("whole disk")
        );
        if cfg!(target_os = "macos") {
            assert!(
                warning(Path::new("/home/alex/Library/Caches"), &avoid)
                    .unwrap()
                    .contains("Apps")
            );
            assert!(warning(Path::new("/SYSTEM/Volumes"), &avoid).is_some());
        }
    }
}
