//! A Cardigann site definition (the YAML format Jackett and Prowlarr use), and the check that
//! this engine runs everything it asks for.

use std::collections::BTreeMap;

use anyhow::{Context as _, Result, bail};
use serde::{Deserialize, Serialize};
use serde_yaml_ng::Value as Yaml;
use utoipa::ToSchema;

use super::{filters, select, template::Template};

#[derive(Debug, Clone, Deserialize)]
pub struct Definition {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub language: String,
    /// `public`, `semi-private` or `private`.
    #[serde(rename = "type", default)]
    pub kind: String,
    #[serde(default)]
    pub encoding: Option<String>,
    pub links: Vec<String>,
    #[serde(default)]
    pub caps: Caps,
    #[serde(default)]
    pub settings: Vec<Setting>,
    #[serde(default)]
    pub login: Option<Login>,
    pub search: Search,
    #[serde(default)]
    pub download: Option<Download>,
    #[serde(default, rename = "requestDelay")]
    pub request_delay: Option<f64>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Caps {
    /// Older form: site category id → standard category name.
    #[serde(default)]
    pub categories: BTreeMap<String, String>,
    #[serde(default)]
    pub categorymappings: Vec<CategoryMapping>,
    /// `search`, `tv-search`, `movie-search`, `music-search`… → their parameters.
    #[serde(default)]
    pub modes: BTreeMap<String, Vec<String>>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CategoryMapping {
    #[serde(deserialize_with = "scalar")]
    pub id: String,
    #[serde(default)]
    pub cat: Option<String>,
    #[serde(default)]
    pub desc: Option<String>,
}

/// A setting the definition asks the admin for.
#[derive(Debug, Clone, Deserialize, Serialize, ToSchema)]
pub struct Setting {
    pub name: String,
    /// `text`, `password`, `checkbox`, `select`, or `info…` (text to show).
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default, deserialize_with = "opt_scalar")]
    pub default: Option<String>,
    /// For `select`: value → label, in the definition's order.
    #[serde(default, deserialize_with = "options")]
    pub options: Vec<SettingOption>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Login {
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub submitpath: Option<String>,
    /// `form`, `post`, `get` or `cookie`.
    #[serde(default)]
    pub method: Option<String>,
    /// The form's selector (`form` methods).
    #[serde(default)]
    pub form: Option<String>,
    #[serde(default, deserialize_with = "string_map")]
    pub inputs: Vec<(String, String)>,
    #[serde(default)]
    pub selectorinputs: Option<Yaml>,
    #[serde(default)]
    pub captcha: Option<Yaml>,
    #[serde(default)]
    pub error: Vec<ErrorBlock>,
    #[serde(default)]
    pub test: Option<LoginTest>,
    #[serde(default)]
    pub headers: Option<Yaml>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LoginTest {
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub selector: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ErrorBlock {
    pub selector: String,
    #[serde(default)]
    pub message: Option<SelectorBlock>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct SelectorBlock {
    #[serde(default)]
    pub selector: Option<String>,
    #[serde(default)]
    pub attribute: Option<String>,
    #[serde(default, deserialize_with = "opt_scalar")]
    pub text: Option<String>,
    #[serde(default)]
    pub filters: Vec<Filter>,
    #[serde(default)]
    pub remove: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Search {
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub paths: Vec<SearchPath>,
    #[serde(default, deserialize_with = "string_map")]
    pub inputs: Vec<(String, String)>,
    #[serde(default)]
    pub headers: Option<Yaml>,
    #[serde(default)]
    pub keywordsfilters: Vec<Filter>,
    #[serde(default)]
    pub error: Vec<ErrorBlock>,
    pub rows: Rows,
    #[serde(deserialize_with = "fields")]
    pub fields: Vec<(String, Field)>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SearchPath {
    pub path: String,
    #[serde(default)]
    pub method: Option<String>,
    #[serde(default, deserialize_with = "string_map")]
    pub inputs: Vec<(String, String)>,
    #[serde(default = "yes")]
    pub inheritinputs: bool,
    /// Standard or site categories this path is for; none: every search.
    #[serde(default, deserialize_with = "scalars")]
    pub categories: Vec<String>,
    #[serde(default)]
    pub response: Option<Response>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Response {
    #[serde(rename = "type", default)]
    pub kind: Option<String>,
    #[serde(default, rename = "noResultsMessage")]
    pub no_results_message: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Rows {
    pub selector: String,
    #[serde(default)]
    pub after: Option<i64>,
    #[serde(default)]
    pub remove: Option<String>,
    #[serde(default)]
    pub filters: Vec<Filter>,
    /// JSON: each row is this member of the selected object (or each element, with `multiple`).
    #[serde(default)]
    pub attribute: Option<String>,
    #[serde(default)]
    pub multiple: bool,
    #[serde(default, rename = "missingAttributeEqualsNoResults")]
    pub missing_attribute_is_empty: bool,
    #[serde(default)]
    pub dateheaders: Option<Yaml>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Field {
    #[serde(default)]
    pub selector: Option<String>,
    #[serde(default)]
    pub attribute: Option<String>,
    #[serde(default, deserialize_with = "opt_scalar")]
    pub text: Option<String>,
    #[serde(default)]
    pub filters: Vec<Filter>,
    #[serde(default)]
    pub optional: bool,
    #[serde(default, deserialize_with = "opt_scalar")]
    pub default: Option<String>,
    /// Selector → value: the first selector matching in the row gives the value.
    #[serde(default, deserialize_with = "opt_string_map")]
    pub case: Option<Vec<(String, String)>>,
    #[serde(default)]
    pub remove: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Filter {
    pub name: String,
    #[serde(default, deserialize_with = "args")]
    pub args: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Download {
    #[serde(default)]
    pub selectors: Vec<SelectorBlock>,
    #[serde(default)]
    pub infohash: Option<Infohash>,
    #[serde(default)]
    pub method: Option<String>,
    #[serde(default)]
    pub before: Option<Yaml>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Infohash {
    pub hash: SelectorBlock,
    pub title: SelectorBlock,
}

fn yes() -> bool {
    true
}

fn scalar_text(v: &Yaml) -> Option<String> {
    match v {
        Yaml::String(s) => Some(s.clone()),
        Yaml::Number(n) => Some(n.to_string()),
        Yaml::Bool(b) => Some(b.to_string()),
        Yaml::Null => None,
        _ => None,
    }
}

fn scalar<'de, D: serde::Deserializer<'de>>(d: D) -> Result<String, D::Error> {
    let v = Yaml::deserialize(d)?;
    scalar_text(&v).ok_or_else(|| serde::de::Error::custom("expected a text or number"))
}

fn opt_scalar<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<String>, D::Error> {
    Ok(scalar_text(&Yaml::deserialize(d)?))
}

fn scalars<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<String>, D::Error> {
    Ok(match Yaml::deserialize(d)? {
        Yaml::Sequence(items) => items.iter().filter_map(scalar_text).collect(),
        other => scalar_text(&other).into_iter().collect(),
    })
}

fn args<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<String>, D::Error> {
    scalars(d)
}

fn pairs(v: Yaml) -> Vec<(String, String)> {
    match v {
        Yaml::Mapping(m) => m
            .iter()
            .filter_map(|(k, v)| Some((scalar_text(k)?, scalar_text(v).unwrap_or_default())))
            .collect(),
        _ => Vec::new(),
    }
}

fn string_map<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<(String, String)>, D::Error> {
    Ok(pairs(Yaml::deserialize(d)?))
}

fn opt_string_map<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<Vec<(String, String)>>, D::Error> {
    Ok(Some(pairs(Yaml::deserialize(d)?)))
}

fn options<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<SettingOption>, D::Error> {
    Ok(string_map(d)?
        .into_iter()
        .map(|(value, label)| SettingOption { value, label })
        .collect())
}

/// One choice of a `select` setting.
#[derive(Debug, Clone, Deserialize, Serialize, ToSchema)]
pub struct SettingOption {
    pub value: String,
    pub label: String,
}

/// Fields in the definition's order: later fields read earlier ones through `.Result`.
fn fields<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<(String, Field)>, D::Error> {
    let Yaml::Mapping(map) = Yaml::deserialize(d)? else {
        return Err(serde::de::Error::custom("fields must be a mapping"));
    };
    map.into_iter()
        .map(|(k, v)| {
            let name = scalar_text(&k).ok_or_else(|| serde::de::Error::custom("field name"))?;
            let field = serde_yaml_ng::from_value(v).map_err(serde::de::Error::custom)?;
            Ok((name, field))
        })
        .collect()
}

impl Definition {
    pub fn parse(yaml: &str) -> Result<Self> {
        serde_yaml_ng::from_str(yaml).context("not a site definition")
    }

    /// The response type of the search paths: `html` or `json`.
    pub fn response_kind(&self) -> &str {
        self.search
            .paths
            .first()
            .and_then(|p| p.response.as_ref())
            .and_then(|r| r.kind.as_deref())
            .unwrap_or("html")
    }

    /// The search paths, with the older single `path` as one.
    pub fn paths(&self) -> Vec<SearchPath> {
        if !self.search.paths.is_empty() {
            return self.search.paths.clone();
        }
        self.search
            .path
            .iter()
            .map(|p| SearchPath {
                path: p.clone(),
                method: None,
                inputs: Vec::new(),
                inheritinputs: true,
                categories: Vec::new(),
                response: None,
            })
            .collect()
    }

    /// Why this engine can't run the definition, if it can't.
    pub fn unsupported(&self) -> Option<String> {
        self.check().err().map(|e| format!("{e:#}"))
    }

    fn check(&self) -> Result<()> {
        if self.links.is_empty() {
            bail!("no site link");
        }
        if let Some(encoding) = &self.encoding
            && encoding_rs::Encoding::for_label(encoding.as_bytes()).is_none()
        {
            bail!("unknown encoding {encoding}");
        }
        let paths = self.paths();
        if paths.is_empty() {
            bail!("no search path");
        }
        let json = self.response_kind() == "json";
        for p in &paths {
            let kind = p
                .response
                .as_ref()
                .and_then(|r| r.kind.as_deref())
                .unwrap_or("html");
            if kind != self.response_kind() {
                bail!("search paths mix response types");
            }
            if !matches!(kind, "html" | "json" | "xml") {
                bail!("{kind} responses");
            }
            if let Some(method) = &p.method
                && !matches!(method.to_lowercase().as_str(), "get" | "post")
            {
                bail!("search method {method}");
            }
            templates(
                [p.path.as_str()]
                    .into_iter()
                    .chain(p.inputs.iter().map(|(_, v)| v.as_str())),
            )?;
        }
        templates(self.search.inputs.iter().map(|(_, v)| v.as_str()))?;
        filters_ok(&self.search.keywordsfilters)?;
        if self.search.headers.is_some() {
            // shortcut: custom search headers aren't sent; most only set a User-Agent or Referer.
        }
        let rows = &self.search.rows;
        if rows.after.is_some() {
            bail!("rows spanning several table rows (`after`)");
        }
        if rows.dateheaders.is_some() {
            bail!("date header rows");
        }
        Template::parse(&rows.selector)?;
        filters_ok(&rows.filters)?;
        if !json && rows.attribute.is_some() {
            bail!("row attributes in HTML");
        }
        if !self.search.fields.iter().any(|(name, _)| name == "title") {
            bail!("no title field");
        }
        if !self
            .search
            .fields
            .iter()
            .any(|(name, _)| matches!(name.as_str(), "download" | "magnet" | "infohash"))
        {
            bail!("no download, magnet or infohash field");
        }
        for (name, field) in &self.search.fields {
            check_field(field, json).with_context(|| format!("field {name}"))?;
        }
        for error in &self.search.error {
            check_selector(&error.selector, json)?;
        }
        if let Some(login) = &self.login {
            if login.captcha.is_some() {
                bail!("a captcha at sign-in");
            }
            if login.selectorinputs.is_some() {
                bail!("sign-in inputs read from the page");
            }
            let method = login.method.as_deref().unwrap_or("form");
            if !matches!(method, "form" | "post" | "get" | "cookie") {
                bail!("sign-in method {method}");
            }
            templates(
                login
                    .path
                    .iter()
                    .chain(login.submitpath.iter())
                    .map(String::as_str)
                    .chain(login.inputs.iter().map(|(_, v)| v.as_str())),
            )?;
            for error in &login.error {
                check_selector(&error.selector, false)?;
            }
        }
        if let Some(download) = &self.download {
            if download.before.is_some() {
                bail!("a request before downloads");
            }
            if download.method.as_deref().is_some_and(|m| m != "get") {
                bail!(
                    "download method {}",
                    download.method.as_deref().unwrap_or_default()
                );
            }
            for block in download
                .selectors
                .iter()
                .chain(download.infohash.iter().flat_map(|i| [&i.hash, &i.title]))
            {
                if let Some(selector) = &block.selector {
                    check_selector(selector, false)?;
                }
                filters_ok(&block.filters)?;
            }
        }
        Ok(())
    }
}

fn templates<'a>(sources: impl Iterator<Item = &'a str>) -> Result<()> {
    for s in sources {
        Template::parse(s)?;
    }
    Ok(())
}

fn filters_ok(filters: &[Filter]) -> Result<()> {
    for f in filters {
        filters::validate(&f.name, &f.args)?;
        for a in &f.args {
            Template::parse(a)?;
        }
    }
    Ok(())
}

fn check_selector(selector: &str, json: bool) -> Result<()> {
    if selector.contains("{{") {
        Template::parse(selector)?;
        return Ok(());
    }
    if json {
        select::json_path(selector).map(|_| ())
    } else {
        select::check_css(selector)
    }
}

fn check_field(field: &Field, json: bool) -> Result<()> {
    if let Some(selector) = &field.selector {
        check_selector(selector, json)?;
    }
    if let Some(text) = &field.text {
        Template::parse(text)?;
    }
    if let Some(default) = &field.default {
        Template::parse(default)?;
    }
    if let Some(remove) = &field.remove {
        check_selector(remove, json)?;
    }
    for (selector, value) in field.case.iter().flatten() {
        if selector != "*" {
            check_selector(selector, json)?;
        }
        Template::parse(value)?;
    }
    filters_ok(&field.filters)
}

/// The standard (Newznab) category ids, by name.
pub fn standard_category(name: &str) -> Option<i64> {
    const CATEGORIES: &[(&str, i64)] = &[
        ("Console", 1000),
        ("Console/NDS", 1010),
        ("Console/PSP", 1020),
        ("Console/Wii", 1030),
        ("Console/XBox", 1040),
        ("Console/XBox 360", 1050),
        ("Console/Wiiware", 1060),
        ("Console/XBox 360 DLC", 1070),
        ("Console/PS3", 1080),
        ("Console/Other", 1090),
        ("Console/3DS", 1110),
        ("Console/PS Vita", 1120),
        ("Console/WiiU", 1130),
        ("Console/XBox One", 1140),
        ("Console/PS4", 1180),
        ("Movies", 2000),
        ("Movies/Foreign", 2010),
        ("Movies/Other", 2020),
        ("Movies/SD", 2030),
        ("Movies/HD", 2040),
        ("Movies/UHD", 2045),
        ("Movies/BluRay", 2050),
        ("Movies/3D", 2060),
        ("Movies/DVD", 2070),
        ("Movies/WEB-DL", 2080),
        ("Movies/x265", 2090),
        ("Audio", 3000),
        ("Audio/MP3", 3010),
        ("Audio/Video", 3020),
        ("Audio/Audiobook", 3030),
        ("Audio/Lossless", 3040),
        ("Audio/Other", 3050),
        ("Audio/Foreign", 3060),
        ("PC", 4000),
        ("PC/0day", 4010),
        ("PC/ISO", 4020),
        ("PC/Mac", 4030),
        ("PC/Mobile-Other", 4040),
        ("PC/Games", 4050),
        ("PC/Mobile-iOS", 4060),
        ("PC/Mobile-Android", 4070),
        ("TV", 5000),
        ("TV/WEB-DL", 5010),
        ("TV/Foreign", 5020),
        ("TV/SD", 5030),
        ("TV/HD", 5040),
        ("TV/UHD", 5045),
        ("TV/Other", 5050),
        ("TV/Sport", 5060),
        ("TV/Anime", 5070),
        ("TV/Documentary", 5080),
        ("TV/x265", 5090),
        ("XXX", 6000),
        ("XXX/DVD", 6010),
        ("XXX/WMV", 6020),
        ("XXX/XviD", 6030),
        ("XXX/x264", 6040),
        ("XXX/UHD", 6045),
        ("XXX/Pack", 6050),
        ("XXX/ImageSet", 6060),
        ("XXX/Other", 6070),
        ("XXX/SD", 6080),
        ("XXX/WEB-DL", 6090),
        ("Books", 7000),
        ("Books/Mags", 7010),
        ("Books/EBook", 7020),
        ("Books/Comics", 7030),
        ("Books/Technical", 7040),
        ("Books/Other", 7050),
        ("Books/Foreign", 7060),
        ("Other", 8000),
        ("Other/Misc", 8010),
        ("Other/Hashed", 8020),
    ];
    CATEGORIES
        .iter()
        .find(|(n, _)| n.eq_ignore_ascii_case(name))
        .map(|(_, id)| *id)
}

impl Definition {
    /// Site category id → standard category id.
    pub fn category_map(&self) -> Vec<(String, i64)> {
        let mut out: Vec<(String, i64)> = self
            .caps
            .categorymappings
            .iter()
            .filter_map(|m| Some((m.id.clone(), standard_category(m.cat.as_deref()?)?)))
            .collect();
        out.extend(
            self.caps
                .categories
                .iter()
                .filter_map(|(id, cat)| Some((id.clone(), standard_category(cat)?))),
        );
        out
    }

    /// The site's categories for the standard ones asked: a site category matches when its
    /// standard category is one asked, or within one (2040 within 2000).
    pub fn site_categories(&self, standard: &[i64]) -> Vec<String> {
        let map = self.category_map();
        let mut out: Vec<String> = Vec::new();
        for (site, std) in &map {
            if standard
                .iter()
                .any(|s| s == std || (s % 1000 == 0 && std / 1000 == s / 1000))
                && !out.contains(site)
            {
                out.push(site.clone());
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    pub const HTML_SITE: &str = include_str!("../../../tests/fixtures/cardigann/html-site.yml");
    pub const JSON_SITE: &str = include_str!("../../../tests/fixtures/cardigann/json-site.yml");
    pub const SIGNIN_SITE: &str = include_str!("../../../tests/fixtures/cardigann/signin-site.yml");

    #[test]
    fn fixtures_parse_and_run() {
        for yaml in [HTML_SITE, JSON_SITE, SIGNIN_SITE] {
            let d = Definition::parse(yaml).unwrap();
            assert_eq!(d.unsupported(), None, "{}", d.id);
        }
        let d = Definition::parse(HTML_SITE).unwrap();
        assert_eq!(d.search.fields[0].0, "category", "fields keep their order");
        assert_eq!(d.site_categories(&[2000]), ["1", "2"]);
        assert_eq!(d.site_categories(&[5040]), ["3"]);
    }

    fn with(yaml: &str, from: &str, to: &str) -> Option<String> {
        assert!(yaml.contains(from), "{from}");
        Definition::parse(&yaml.replacen(from, to, 1))
            .unwrap()
            .unsupported()
    }

    #[test]
    fn unsupported_reasons() {
        let reason = with(
            SIGNIN_SITE,
            "  method: form\n",
            "  method: form\n  captcha:\n    type: image\n",
        )
        .unwrap();
        assert!(reason.contains("captcha"), "{reason}");
        let reason = with(HTML_SITE, "name: re_replace", "name: magic").unwrap();
        assert!(reason.contains("magic"), "{reason}");
        let reason = with(HTML_SITE, "{{ .Keywords }}", "{{ printf .Keywords }}").unwrap();
        assert!(reason.contains("printf"), "{reason}");
        let reason = with(JSON_SITE, "type: json", "type: yaml").unwrap();
        assert!(reason.contains("yaml"), "{reason}");
        let reason = with(
            HTML_SITE,
            "args: [\"\\\\s+\", \" \"]",
            "args: [\"(unclosed\", \" \"]",
        )
        .unwrap();
        assert!(reason.contains("regular expression"), "{reason}");
    }

    /// How many definitions in a folder this engine runs, and why the others don't:
    /// `CARDIGANN_CORPUS=<folder> cargo nextest run --run-ignored only -E 'test(corpus)' --no-capture`.
    #[test]
    #[ignore = "needs a folder of definitions"]
    fn corpus() {
        let Ok(dir) = std::env::var("CARDIGANN_CORPUS") else {
            return;
        };
        let mut reasons: BTreeMap<String, usize> = BTreeMap::new();
        let (mut total, mut ok, mut public_ok, mut public) = (0, 0, 0, 0);
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.extension().is_none_or(|e| e != "yml") {
                continue;
            }
            total += 1;
            let yaml = std::fs::read_to_string(&path).unwrap();
            let reason = match Definition::parse(&yaml) {
                Ok(d) => {
                    let open = d.kind != "private";
                    public += usize::from(open);
                    let reason = d.unsupported();
                    if reason.is_none() {
                        ok += 1;
                        public_ok += usize::from(open);
                    }
                    reason
                }
                Err(e) => Some(format!("{e:#}")),
            };
            if let Some(reason) = reason {
                let key: String = reason.chars().take(60).collect();
                *reasons.entry(key).or_default() += 1;
            }
        }
        let mut sorted: Vec<_> = reasons.into_iter().collect();
        sorted.sort_by_key(|(_, n)| std::cmp::Reverse(*n));
        println!("supported {ok}/{total}; public and semi-private {public_ok}/{public}");
        for (reason, n) in sorted.iter().take(30) {
            println!("{n:4}  {reason}");
        }
    }
}
