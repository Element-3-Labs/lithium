//! Downloads: the web view doesn't save files, so a download link (which authorizes itself)
//! opens in the default browser, which saves it with its own progress and resume.

/// Opens `url` in the default browser. Only web addresses: nothing else is run or opened.
#[tauri::command]
pub fn open_download(url: String) -> Result<(), String> {
    if !(url.starts_with("http://") || url.starts_with("https://"))
        || url.chars().any(char::is_whitespace)
    {
        return Err("not a web address".into());
    }
    #[cfg(target_os = "macos")]
    let mut command = std::process::Command::new("open");
    #[cfg(target_os = "windows")]
    let mut command = {
        // `start`'s first quoted argument is a window title.
        let mut c = std::process::Command::new("cmd");
        c.args(["/C", "start", ""]);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut command = std::process::Command::new("xdg-open");
    command
        .arg(&url)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("couldn't open the browser: {e}"))
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_web_addresses_open() {
        assert!(super::open_download("file:///etc/passwd".into()).is_err());
        assert!(super::open_download("javascript:alert(1)".into()).is_err());
        assert!(super::open_download("http://a b".into()).is_err());
    }
}
