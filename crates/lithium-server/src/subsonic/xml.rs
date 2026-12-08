//! Subsonic's XML from the same JSON value the JSON format sends: scalars become attributes,
//! objects and arrays child elements (one per array entry), and a `value` key the element's text.

use quick_xml::escape::escape;
use serde_json::{Map, Value};

const NAMESPACE: &str = "http://subsonic.org/restapi";

/// The document for root element `name` with `fields`.
pub fn document(name: &str, fields: &Map<String, Value>) -> String {
    let mut out = String::from(r#"<?xml version="1.0" encoding="UTF-8"?>"#);
    element(&mut out, name, fields, true);
    out
}

fn scalar(value: &Value) -> Option<String> {
    match value {
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        Value::Bool(b) => Some(b.to_string()),
        _ => None,
    }
}

fn element(out: &mut String, name: &str, fields: &Map<String, Value>, root: bool) {
    out.push('<');
    out.push_str(name);
    if root {
        out.push_str(&format!(r#" xmlns="{NAMESPACE}""#));
    }
    let mut text = None;
    let mut children = false;
    for (key, value) in fields {
        match scalar(value) {
            Some(v) if key == "value" => text = Some(v),
            Some(v) => out.push_str(&format!(r#" {key}="{}""#, escape(&v))),
            None => {
                children |= match value {
                    Value::Object(_) => true,
                    Value::Array(entries) => !entries.is_empty(),
                    _ => false,
                }
            }
        }
    }
    if text.is_none() && !children {
        out.push_str("/>");
        return;
    }
    out.push('>');
    if let Some(text) = text {
        out.push_str(&escape(&text));
    }
    for (key, value) in fields {
        match value {
            Value::Object(map) => element(out, key, map, false),
            Value::Array(entries) => {
                for entry in entries {
                    match entry {
                        Value::Object(map) => element(out, key, map, false),
                        other => {
                            if let Some(v) = scalar(other) {
                                out.push_str(&format!("<{key}>{}</{key}>", escape(&v)));
                            }
                        }
                    }
                }
            }
            _ => {}
        }
    }
    out.push_str(&format!("</{name}>"));
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn scalars_are_attributes_and_lists_repeat() {
        let body = json!({
            "status": "ok",
            "artists": { "ignoredArticles": "The", "index": [
                { "name": "A", "artist": [{ "id": "1", "name": "AC/DC & \"friends\"", "albumCount": 2 }] },
                { "name": "B", "artist": [] }
            ] },
            "genres": { "genre": [{ "value": "Rock <live>", "songCount": 3 }] },
            "openSubsonicExtensions": [{ "name": "formPost", "versions": [1] }],
            "empty": {},
            "gone": null
        });
        let xml = document("subsonic-response", body.as_object().unwrap());
        assert!(xml.starts_with(r#"<?xml version="1.0" encoding="UTF-8"?><subsonic-response xmlns="http://subsonic.org/restapi""#), "{xml}");
        assert!(xml.contains(r#" status="ok""#), "{xml}");
        assert!(xml.contains(r#"<artists ignoredArticles="The"><index name="A"><artist albumCount="2" id="1" name="AC/DC &amp; &quot;friends&quot;"/></index><index name="B"/></artists>"#), "{xml}");
        assert!(
            xml.contains(r#"<genre songCount="3">Rock &lt;live&gt;</genre>"#),
            "{xml}"
        );
        assert!(xml.contains(r#"<openSubsonicExtensions name="formPost"><versions>1</versions></openSubsonicExtensions>"#), "{xml}");
        assert!(xml.contains("<empty/>"), "{xml}");
        assert!(!xml.contains("gone"), "{xml}");
        assert!(xml.ends_with("</subsonic-response>"), "{xml}");
    }
}
