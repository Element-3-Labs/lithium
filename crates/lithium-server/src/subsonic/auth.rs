//! Signing in a Subsonic call: the account's username and its app password, never the account
//! password. Clients send the password (`p`, plain or `enc:` + hex) or `t = md5(password + s)`.

use md5::{Digest, Md5};

use super::{Fail, MISSING, Params, WRONG_CREDENTIALS};
use crate::AppState;
use crate::auth::{CurrentUser, NOW, USER_COLUMNS, User};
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
    // Its own count: a client with an old password doesn't lock the person's web sign-in.
    let key = format!("subsonic:{username}");
    state.throttle.check(&key)?;
    let row: Option<(i64, String)> = sqlx::query_as(
        "SELECT u.id, p.secret FROM users u JOIN subsonic_passwords p ON p.user_id = u.id
         WHERE u.username = ? AND u.kind = 'local'",
    )
    .bind(username)
    .fetch_optional(&state.db)
    .await?;
    let secret = row.as_ref().and_then(|(_, sealed)| {
        state
            .shares
            .secrets
            .open(sealed)
            .inspect_err(|_| tracing::warn!("a Subsonic app password can't be read anymore"))
            .ok()
    });
    let signed_in = match &secret {
        Some(secret) => matches(params, secret)?,
        None => {
            // Same answer as a wrong password, after checking the parameters are there.
            matches(params, "")?;
            false
        }
    };
    let Some((id, _)) = row.filter(|_| signed_in) else {
        state.throttle.failed(&key);
        return Err(Fail::new(WRONG_CREDENTIALS, "Wrong username or password"));
    };
    state.throttle.succeeded(&key);
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE subsonic_passwords SET last_used_at = {NOW}
         WHERE user_id = ? AND (last_used_at IS NULL
           OR last_used_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 minutes'))"
    )))
    .bind(id)
    .execute(&state.db)
    .await?;
    let user: User = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {USER_COLUMNS} FROM users WHERE users.id = ?"
    )))
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    Ok(CurrentUser {
        user,
        session_id: 0,
        scope: None,
    })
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
