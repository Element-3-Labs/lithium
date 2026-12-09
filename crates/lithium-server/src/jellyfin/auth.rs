//! Signing in a Jellyfin app: the username and music app password give a random access token,
//! kept as a hash in `jellyfin_tokens`. Later calls send it in a header or the `api_key` query.

use axum::http::HeaderMap;
use serde_json::{Value, json};

use super::{Kind, Query, field, guid, server_id};
use crate::AppState;
use crate::auth::{CurrentUser, NOW, new_token, token_hash};
use crate::error::ApiError;
use crate::music_api::password;
use crate::share::secrets::same;

/// Tokens a person keeps at once; signing in on more devices drops the oldest.
const MAX_TOKENS: i64 = 50;
/// Longest device or client name kept.
const MAX_NAME: usize = 100;

/// The fields of a `MediaBrowser Client="…", Token="…"` header (or `Emby …`), keys lowercase.
fn header_fields(value: &str) -> Vec<(String, String)> {
    let value = value.trim();
    let rest = value
        .split_once(char::is_whitespace)
        .filter(|(scheme, _)| {
            scheme.eq_ignore_ascii_case("mediabrowser") || scheme.eq_ignore_ascii_case("emby")
        })
        .map_or(value, |(_, rest)| rest);
    rest.split(',')
        .filter_map(|pair| {
            let (key, value) = pair.split_once('=')?;
            let value = value.trim().trim_matches('"');
            let value = percent_encoding::percent_decode_str(value)
                .decode_utf8_lossy()
                .into_owned();
            Some((key.trim().to_ascii_lowercase(), value))
        })
        .collect()
}

/// The authorization header's fields: `Authorization`, else `X-Emby-Authorization`.
fn fields(headers: &HeaderMap) -> Vec<(String, String)> {
    ["authorization", "x-emby-authorization"]
        .iter()
        .filter_map(|name| headers.get(*name)?.to_str().ok())
        .map(header_fields)
        .find(|fields| !fields.is_empty())
        .unwrap_or_default()
}

/// The app's name (`Client`), for what Lithium shows as playing.
pub(super) fn client(headers: &HeaderMap) -> Option<String> {
    fields(headers)
        .into_iter()
        .find(|(k, _)| k == "client")
        .map(|(_, v)| short(&v))
}

/// The access token a call carries, wherever the app put it.
fn token(headers: &HeaderMap, query: &Query) -> Option<String> {
    let header = |name: &str| {
        headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned)
    };
    header("x-emby-token")
        .or_else(|| header("x-mediabrowser-token"))
        .or_else(|| {
            fields(headers)
                .into_iter()
                .find(|(k, _)| k == "token")
                .map(|(_, v)| v)
        })
        .or_else(|| {
            query
                .get("api_key")
                .or(query.get("ApiKey"))
                .map(str::to_owned)
        })
        .filter(|t| !t.is_empty())
}

/// The person the call's token is for (and the token's hash); 401 otherwise. A token works
/// while its person keeps a music app password.
pub(super) async fn authenticate(
    state: &AppState,
    headers: &HeaderMap,
    query: &Query,
) -> Result<(CurrentUser, String), ApiError> {
    let hash = token_hash(&token(headers, query).ok_or(ApiError::Unauthorized)?);
    let user_id: i64 = sqlx::query_scalar(
        "SELECT t.user_id FROM jellyfin_tokens t
         JOIN subsonic_passwords p ON p.user_id = t.user_id
         JOIN users u ON u.id = t.user_id AND u.kind = 'local'
         WHERE t.token_hash = ?",
    )
    .bind(&hash)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::Unauthorized)?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE jellyfin_tokens SET last_used_at = {NOW}
         WHERE token_hash = ? AND (last_used_at IS NULL
           OR last_used_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 minutes'))"
    )))
    .bind(&hash)
    .execute(&state.db)
    .await?;
    password::used(state, user_id).await?;
    Ok((password::user(state, user_id).await?, hash))
}

fn short(text: &str) -> String {
    text.chars().take(MAX_NAME).collect()
}

/// `POST /Users/AuthenticateByName` {Username, Pw}: a new token for this device (replacing the
/// device's last one).
pub(super) async fn sign_in(
    state: &AppState,
    headers: &HeaderMap,
    body: &Value,
) -> Result<Value, ApiError> {
    let text = |name: &str| field(body, name).and_then(Value::as_str).unwrap_or("");
    let username = text("Username");
    if username.is_empty() {
        return Err(ApiError::BadRequest("Username is required".into()));
    }
    let given = text("Pw");
    let user = password::sign_in(state, username, |secret| same(given, secret)).await?;
    let device = fields(headers);
    let device = |key: &str| {
        short(
            device
                .iter()
                .find(|(k, _)| k == key)
                .map_or("", |(_, v)| v.as_str()),
        )
    };
    let (client, device_name, device_id) = (device("client"), device("device"), device("deviceid"));
    let token = new_token();
    let id = user.user.id;
    if !device_id.is_empty() {
        sqlx::query("DELETE FROM jellyfin_tokens WHERE user_id = ? AND device_id = ?")
            .bind(id)
            .bind(&device_id)
            .execute(&state.db)
            .await?;
    }
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO jellyfin_tokens
            (token_hash, user_id, device_id, device_name, client, created_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, {NOW}, {NOW})"
    )))
    .bind(token_hash(&token))
    .bind(id)
    .bind(&device_id)
    .bind(&device_name)
    .bind(&client)
    .execute(&state.db)
    .await?;
    sqlx::query(
        "DELETE FROM jellyfin_tokens WHERE user_id = ?1 AND token_hash NOT IN
           (SELECT token_hash FROM jellyfin_tokens WHERE user_id = ?1
            ORDER BY created_at DESC, rowid DESC LIMIT ?2)",
    )
    .bind(id)
    .bind(MAX_TOKENS)
    .execute(&state.db)
    .await?;
    let server = server_id(state);
    let user_json = super::items::Ctx::new(state, &user).user_json();
    Ok(json!({
        "User": user_json,
        "AccessToken": token,
        "ServerId": server,
        "SessionInfo": {
            "Id": token_hash(&format!("session:{token}"))[..32],
            "UserId": guid(Kind::User, id),
            "UserName": user.user.username,
            "Client": client,
            "DeviceName": device_name,
            "DeviceId": device_id,
            "ApplicationVersion": "",
            "IsActive": true,
            "ServerId": server,
            "PlayableMediaTypes": ["Audio"],
            "SupportedCommands": [],
            "SupportsMediaControl": false,
            "SupportsRemoteControl": false,
        },
    }))
}

/// `POST /Sessions/Logout`: this token stops working.
pub(super) async fn logout(state: &AppState, hash: &str) -> Result<(), ApiError> {
    sqlx::query("DELETE FROM jellyfin_tokens WHERE token_hash = ?")
        .bind(hash)
        .execute(&state.db)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_come_from_headers_or_the_query() {
        let fields = header_fields(
            r#"MediaBrowser Client="Finamp", Device="Bea%27s%20iPhone", DeviceId="abc", Version="0.9", Token="t0k""#,
        );
        assert!(fields.contains(&("client".into(), "Finamp".into())));
        assert!(fields.contains(&("device".into(), "Bea's iPhone".into())));
        assert!(fields.contains(&("token".into(), "t0k".into())));
        let none = Query(Vec::new());
        let mut headers = HeaderMap::new();
        assert_eq!(token(&headers, &none), None);
        headers.insert("x-emby-authorization", r#"Emby Token="e""#.parse().unwrap());
        assert_eq!(token(&headers, &none).as_deref(), Some("e"));
        headers.insert(
            "authorization",
            r#"MediaBrowser Token="m""#.parse().unwrap(),
        );
        assert_eq!(token(&headers, &none).as_deref(), Some("m"));
        headers.insert("x-emby-token", "x".parse().unwrap());
        assert_eq!(token(&headers, &none).as_deref(), Some("x"));
        let query = Query(vec![("API_KEY".into(), "q".into())]);
        assert_eq!(token(&HeaderMap::new(), &query).as_deref(), Some("q"));
        // A bearer token for Lithium's own API isn't a Jellyfin token.
        let mut bearer = HeaderMap::new();
        bearer.insert("authorization", "Bearer abc".parse().unwrap());
        assert_eq!(token(&bearer, &none), None);
    }
}
