//! Selecting rows and values: CSS selectors on HTML or XML (with `:contains` and `:has`), and the dotted
//! paths definitions use on JSON (`data.items`, `files[0].name`, `..title` for the parent, and
//! `:has(…)`, `:not(…)`, `:contains(…)` predicates).

use anyhow::{Result, anyhow, bail};
use dom_query::{Document, Matcher, Selection};
use serde_json::Value as Json;

/// An XML answer (an RSS feed, say) as a tree the CSS selectors run on. It's built as written,
/// not parsed as HTML, which would empty `<link>` and drop CDATA. Names are lowercased, as HTML's
/// are, so `pubDate` matches.
pub fn xml(body: &str) -> Result<Document> {
    use quick_xml::events::Event;
    let doc = Document::default();
    let mut open = vec![doc.root()];
    let mut reader = quick_xml::Reader::from_str(body);
    let element = |e: &quick_xml::events::BytesStart| {
        let name = String::from_utf8_lossy(e.name().as_ref()).to_lowercase();
        let node = doc.tree.new_element(&name);
        for a in e.attributes().flatten() {
            let key = String::from_utf8_lossy(a.key.as_ref()).to_lowercase();
            node.set_attr(
                &key,
                &a.normalized_value(quick_xml::XmlVersion::Implicit1_0)
                    .unwrap_or_default(),
            );
        }
        node
    };
    let text = |open: &[dom_query::NodeRef], t: &str| {
        if let Some(parent) = open.last() {
            parent.append_child(&doc.tree.new_text(t));
        }
    };
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => {
                let node = element(&e);
                open.last().expect("the root stays").append_child(&node);
                open.push(node);
            }
            Ok(Event::Empty(e)) => open
                .last()
                .expect("the root stays")
                .append_child(&element(&e)),
            Ok(Event::End(_)) if open.len() > 1 => {
                open.pop();
            }
            Ok(Event::Text(e)) => text(&open, &e.decode().unwrap_or_default()),
            Ok(Event::CData(e)) => text(&open, &e.decode().unwrap_or_default()),
            Ok(Event::GeneralRef(e)) => {
                let name = e.decode().unwrap_or_default();
                let resolved = match e.resolve_char_ref() {
                    Ok(Some(c)) => c.to_string(),
                    _ => quick_xml::escape::resolve_predefined_entity(&name)
                        .unwrap_or_default()
                        .to_owned(),
                };
                text(&open, &resolved);
            }
            Ok(Event::Eof) => break,
            Ok(_) => {}
            Err(e) => bail!("not XML: {e}"),
        }
    }
    if open.len() == 1 && doc.root().first_element_child().is_none() {
        bail!("not XML: no element");
    }
    Ok(doc)
}

/// A selector as the HTML engine takes it: definitions often leave `:contains(…)` unquoted.
pub fn css(selector: &str) -> String {
    static UNQUOTED: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r#":contains\(\s*([^"'\s)][^)]*?)\s*\)"#).expect("static")
    });
    UNQUOTED
        .replace_all(selector, r#":contains("$1")"#)
        .into_owned()
}

/// Checks a CSS selector compiles.
pub fn check_css(selector: &str) -> Result<()> {
    Matcher::new(&css(selector))
        .map(|_| ())
        .map_err(|_| anyhow!("unsupported selector `{selector}`"))
}

/// The text of an element as sites show it: its text, whitespace collapsed.
pub fn text_of(selection: &Selection) -> String {
    selection
        .text()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// The first element matching `selector` under `scope` (the scope itself for an empty selector).
pub fn first<'a>(scope: &Selection<'a>, selector: Option<&str>) -> Option<Selection<'a>> {
    match selector.map(str::trim).filter(|s| !s.is_empty()) {
        None => Some(scope.clone()),
        Some(s) => {
            let found = scope.try_select(&css(s))?;
            found.exists().then(|| found.first())
        }
    }
}

/// A value from an HTML row: the attribute, or the text; `remove` drops matching elements first.
pub fn html_value(
    scope: &Selection,
    selector: Option<&str>,
    attribute: Option<&str>,
    remove: Option<&str>,
) -> Option<String> {
    let element = first(scope, selector)?;
    if let Some(attribute) = attribute {
        return element.attr(attribute).map(|v| v.trim().to_owned());
    }
    match remove {
        Some(remove) => {
            let copy = Document::fragment(element.html());
            if let Some(found) = copy.try_select(&css(remove)) {
                found.remove();
            }
            Some(
                copy.root()
                    .text()
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" "),
            )
        }
        None => Some(text_of(&element)),
    }
}

/// Parses a page (decoded with the site's encoding).
pub fn page(body: &[u8], encoding: Option<&str>) -> String {
    let encoding = encoding
        .and_then(|e| encoding_rs::Encoding::for_label(e.as_bytes()))
        .unwrap_or(encoding_rs::UTF_8);
    encoding.decode(body).0.into_owned()
}

// JSON paths.

#[derive(Debug, Clone, PartialEq)]
pub struct JsonPath {
    /// How many levels up (`..`) before the segments; `$` is the document root.
    parents: usize,
    root: bool,
    segments: Vec<(String, Option<i64>)>,
    predicates: Vec<Predicate>,
}

#[derive(Debug, Clone, PartialEq)]
enum Predicate {
    Has(JsonPath),
    Not(JsonPath),
    Contains(String),
}

/// Parses a JSON selector.
pub fn json_path(source: &str) -> Result<JsonPath> {
    let (path, rest) = parse_path(source.trim())?;
    if !rest.trim().is_empty() {
        bail!("unsupported JSON selector `{source}`");
    }
    Ok(path)
}

fn parse_path(source: &str) -> Result<(JsonPath, &str)> {
    let mut rest = source;
    let mut path = JsonPath {
        parents: 0,
        root: false,
        segments: Vec::new(),
        predicates: Vec::new(),
    };
    if let Some(after) = rest.strip_prefix('$') {
        path.root = true;
        rest = after.strip_prefix('.').unwrap_or(after);
    }
    while let Some(after) = rest.strip_prefix("..") {
        path.parents += 1;
        rest = after;
    }
    // Segments up to the first `:` or `)`.
    let end = rest.find([':', ')']).unwrap_or(rest.len());
    let (base, mut rest) = rest.split_at(end);
    for segment in base.split('.').filter(|s| !s.is_empty()) {
        let (name, index) = match segment.split_once('[') {
            Some((name, index)) => {
                let index = index
                    .strip_suffix(']')
                    .and_then(|i| i.parse().ok())
                    .ok_or_else(|| anyhow!("bad index in `{segment}`"))?;
                (name, Some(index))
            }
            None => (segment, None),
        };
        if name.is_empty() && index.is_none() || name.contains(['*', '?', '@']) {
            bail!("unsupported JSON selector `{source}`");
        }
        path.segments.push((name.to_owned(), index));
    }
    while let Some(after) = rest.strip_prefix(':') {
        let (name, after) = after
            .split_once('(')
            .ok_or_else(|| anyhow!("unsupported JSON selector `{source}`"))?;
        let (predicate, after) = match name {
            "has" | "not" => {
                let (inner, after) = parse_path(after)?;
                let after = after
                    .strip_prefix(')')
                    .ok_or_else(|| anyhow!("unclosed :{name}( in `{source}`"))?;
                (
                    if name == "has" {
                        Predicate::Has(inner)
                    } else {
                        Predicate::Not(inner)
                    },
                    after,
                )
            }
            "contains" => {
                let close = after
                    .find(')')
                    .ok_or_else(|| anyhow!("unclosed :contains( in `{source}`"))?;
                let text = after[..close].trim().trim_matches('"').to_owned();
                (Predicate::Contains(text), &after[close + 1..])
            }
            other => bail!("unsupported JSON predicate :{other}"),
        };
        path.predicates.push(predicate);
        rest = after;
    }
    Ok((path, rest))
}

/// A row: its value, with its parent (for `..`).
#[derive(Debug, Clone)]
pub struct JsonRow<'a> {
    pub value: &'a Json,
    pub parent: Option<&'a Json>,
}

fn walk<'a>(start: &'a Json, segments: &[(String, Option<i64>)]) -> Option<&'a Json> {
    let mut at = start;
    for (name, index) in segments {
        if !name.is_empty() {
            at = at.get(name)?;
        }
        if let Some(i) = index {
            let items = at.as_array()?;
            let i = if *i < 0 { items.len() as i64 + i } else { *i };
            at = items.get(usize::try_from(i).ok()?)?;
        }
    }
    Some(at)
}

impl JsonPath {
    fn resolve<'a>(&self, row: &JsonRow<'a>, root: &'a Json) -> Option<&'a Json> {
        let start = if self.root {
            root
        } else if self.parents > 0 {
            row.parent?
        } else {
            row.value
        };
        walk(start, &self.segments)
    }

    fn holds(&self, value: &Json, root: &Json) -> bool {
        self.predicates.iter().all(|p| match p {
            Predicate::Has(inner) => inner.matches(value, root),
            Predicate::Not(inner) => !inner.matches(value, root),
            Predicate::Contains(text) => {
                json_text(value).is_some_and(|t| t.contains(text.as_str()))
            }
        })
    }

    /// Whether this path resolves from `value` to something its predicates accept.
    fn matches(&self, value: &Json, root: &Json) -> bool {
        let row = JsonRow {
            value,
            parent: None,
        };
        self.resolve(&row, root)
            .is_some_and(|v| !v.is_null() && self.holds(v, root))
    }

    /// A field's text from a row.
    pub fn value(&self, row: &JsonRow, root: &Json) -> Option<String> {
        let v = self.resolve(row, root)?;
        if !self.holds(v, root) {
            return None;
        }
        json_text(v)
    }
}

/// Rows: the selected array's elements (or the selected object) that pass the predicates; then,
/// with `attribute`, that member of each (each element of it, with `multiple`).
pub fn json_rows<'a>(
    root: &'a Json,
    selector: &JsonPath,
    attribute: Option<&str>,
    multiple: bool,
) -> Vec<JsonRow<'a>> {
    let base = JsonPath {
        predicates: Vec::new(),
        ..selector.clone()
    };
    let Some(found) = base.resolve(
        &JsonRow {
            value: root,
            parent: None,
        },
        root,
    ) else {
        return Vec::new();
    };
    let items: Vec<&Json> = match found {
        Json::Array(items) => items.iter().collect(),
        Json::Null => Vec::new(),
        other => vec![other],
    };
    let items = items.into_iter().filter(|v| selector.holds(v, root));
    let mut rows = Vec::new();
    for item in items {
        match attribute.and_then(|a| item.get(a)) {
            Some(Json::Array(inner)) if multiple => rows.extend(inner.iter().map(|v| JsonRow {
                value: v,
                parent: Some(item),
            })),
            Some(inner) => rows.push(JsonRow {
                value: inner,
                parent: Some(item),
            }),
            None if attribute.is_some() => {}
            None => rows.push(JsonRow {
                value: item,
                parent: None,
            }),
        }
    }
    rows
}

fn json_text(v: &Json) -> Option<String> {
    match v {
        Json::Null => None,
        Json::String(s) => Some(s.clone()),
        Json::Bool(b) => Some(if *b { "True" } else { "False" }.to_owned()),
        Json::Number(n) => Some(n.to_string()),
        Json::Array(items) => Some(
            items
                .iter()
                .filter_map(json_text)
                .collect::<Vec<_>>()
                .join(","),
        ),
        Json::Object(_) => Some(v.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn css_with_contains_and_has() {
        let doc = Document::from(
            r#"<table><tr class="r"><td><a href="/t/1">One</a></td><td>Size</td><td>1 GB</td></tr>
               <tr class="r"><td><a href="/t/2">Two <i>x</i></a></td><td>Other</td></tr></table>"#,
        );
        let rows = doc.select("tr.r:has(td:contains(\"Size\"))");
        assert_eq!(rows.length(), 1);
        let row = rows.first();
        assert_eq!(
            html_value(&row, Some("a"), Some("href"), None).as_deref(),
            Some("/t/1")
        );
        assert_eq!(
            html_value(&row, Some("td:nth-child(3)"), None, None).as_deref(),
            Some("1 GB")
        );
        let two = doc.select("tr.r").last();
        assert_eq!(
            html_value(&two, Some("a"), None, Some("i")).as_deref(),
            Some("Two")
        );
        assert_eq!(html_value(&two, Some("b"), None, None), None);
        assert!(check_css("tr:has(td:contains(Size))").is_ok());
        assert!(check_css("tr[").is_err());
    }

    #[test]
    fn json_paths() {
        let root: Json = serde_json::json!({
            "data": [
                {"name": "A", "files": [{"name": "a.mkv"}], "promo": {"down": 1}, "torrents": [{"hash": "h1"}, {"hash": "h2"}]},
                {"name": "B VOSE", "files": [], "promo": {"down": 0.5}},
            ]
        });
        let rows = json_rows(&root, &json_path("data").unwrap(), None, false);
        assert_eq!(rows.len(), 2);
        let name = |sel: &str, row: &JsonRow| json_path(sel).unwrap().value(row, &root);
        assert_eq!(name("files[0].name", &rows[0]).as_deref(), Some("a.mkv"));
        assert_eq!(name("files[0].name", &rows[1]), None);
        assert_eq!(
            name("name:contains(VOSE)", &rows[1]).as_deref(),
            Some("B VOSE")
        );
        assert_eq!(name("name:contains(VOSE)", &rows[0]), None);
        let not_free = json_rows(
            &root,
            &json_path("data:not(promo.down:contains(.))").unwrap(),
            None,
            false,
        );
        assert_eq!(not_free.len(), 1);
        let has_files = json_rows(
            &root,
            &json_path("data:has(files[0])").unwrap(),
            None,
            false,
        );
        assert_eq!(has_files.len(), 1);
        let each = json_rows(&root, &json_path("data").unwrap(), Some("torrents"), true);
        assert_eq!(each.len(), 2);
        assert_eq!(name("hash", &each[1]).as_deref(), Some("h2"));
        assert_eq!(name("..name", &each[1]).as_deref(), Some("A"));
        let top: Json = serde_json::json!([{"id": 1, "username": "x"}, {"id": 2, "username": "y"}]);
        let by = json_rows(
            &top,
            &json_path("$:has(username:contains(y))").unwrap(),
            None,
            false,
        );
        assert_eq!(by.len(), 1);
        assert!(json_path("data[*]").is_err());
        assert!(json_path("data:first(1)").is_err());
    }
}
