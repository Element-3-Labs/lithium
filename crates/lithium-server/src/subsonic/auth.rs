//! Signing in a Subsonic call: the account's username and its app password, never the account
//! password. Clients send the password (`p`, plain or `enc:` + hex) or `t = md5(password + s)`.

use md5::{Digest, Md5};

use super::{Fail, MISSING, Params};
use crate::AppState;
use crate::auth::CurrentUser;
use crate::music_api::password;
use crate::share::secrets::same;

/// Lowercase hex of `md5(text)`.
pub(crate) fn md5_hex(text: &str) -> String {
    Md5::digest(text.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// `enc:`-prefixed hex as text; other values as given.
fn plain(password: &str) -> Option<String> {
    let Some(hex) = password.strip_prefix("enc:") else {
        return Some(password.to_owned());
    };
    if hex.len() % 2 != 0 {
        return None;
    }
    let bytes: Option<Vec<u8>> = (0..hex.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(hex.get(i..i + 2)?, 16).ok())
        .collect();
    String::from_utf8(bytes?).ok()
}

/// Whether the credentials of `params` match `secret` (the app password).
fn matches(params: &Params, secret: &str) -> Result<bool, Fail> {
    if let Some(token) = params.get("t").filter(|t| !t.is_empty()) {
        let salt = params.required("s")?;
        return Ok(same(
            &token.to_ascii_lowercase(),
            &md5_hex(&format!("{secret}{salt}")),
        ));
    }
    match params.get("p").filter(|p| !p.is_empty()) {
        Some(password) => Ok(plain(password).is_some_and(|p| same(&p, secret))),
        None => Err(Fail::new(
            MISSING,
            "Required parameter is missing: p, or t and s",
        )),
    }
}

/// The person the call acts as; code 40 for a wrong or missing app password.
pub(crate) async fn sign_in(state: &AppState, params: &Params) -> Result<CurrentUser, Fail> {
    let username = params.required("u")?;
    // The credentials must be there, whoever the username is.
    matches(params, "")?;
    Ok(password::sign_in(state, username, |secret| {
        matches(params, secret).unwrap_or(false)
    })
    .await?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn params(query: &str) -> Params {
        Params(super::super::parse_form(query))
    }

    #[test]
    fn token_and_plain_forms() {
        // The example of Subsonic's documentation.
        assert_eq!(md5_hex("sesamec19b2d"), "26719a1196d2a940705a59634eb18eab");
        assert!(
            matches(
                &params("t=26719a1196d2a940705a59634eb18eab&s=c19b2d"),
                "sesame"
            )
            .unwrap()
        );
        assert!(
            matches(
                &params("t=26719A1196D2A940705A59634EB18EAB&s=c19b2d"),
                "sesame"
            )
            .unwrap()
        );
        assert!(
            !matches(
                &params("t=26719a1196d2a940705a59634eb18eab&s=other"),
                "sesame"
            )
            .unwrap()
        );
        assert!(matches(&params("p=sesame"), "sesame").unwrap());
        assert!(matches(&params("p=enc:736573616d65"), "sesame").unwrap());
        assert!(!matches(&params("p=enc:7365736"), "sesame").unwrap());
        assert!(!matches(&params("p=wrong"), "sesame").unwrap());
        assert_eq!(
            matches(&params("t=abc"), "sesame").unwrap_err().code,
            MISSING
        );
        assert_eq!(matches(&params("u=x"), "sesame").unwrap_err().code, MISSING);
    }
}
