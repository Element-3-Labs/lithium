//! The subset of Go's `text/template` that site definitions use: `{{ .Var }}`, `{{ if … }}`,
//! `{{ else if … }}`, `{{ else }}`, `{{ range .Categories }}{{ . }}{{ end }}`, and the functions
//! `and`, `or`, `not`, `eq`, `ne`, `join` and `re_replace`. Anything else fails to parse, so an
//! unsupported definition is found when it loads, never during a search.

use std::collections::HashMap;

use anyhow::{Result, bail};

/// Rendered output is capped: definitions are untrusted.
const MAX_OUTPUT: usize = 64 * 1024;

#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    Str(String),
    List(Vec<String>),
    Bool(bool),
}

impl Value {
    fn truthy(&self) -> bool {
        match self {
            Value::Str(s) => !s.is_empty(),
            Value::List(l) => !l.is_empty(),
            Value::Bool(b) => *b,
        }
    }
    fn text(&self) -> String {
        match self {
            Value::Str(s) => s.clone(),
            Value::List(l) => format!("[{}]", l.join(" ")),
            Value::Bool(b) => b.to_string(),
        }
    }
}

/// What a template can read: `.Keywords`, `.Categories`, `.Query.*`, `.Config.*`, `.Result.*`,
/// `.Today.Year`, `.True` and `.False`. A missing name is empty.
#[derive(Debug, Default, Clone)]
pub struct Context {
    pub keywords: String,
    pub categories: Vec<String>,
    pub query: HashMap<String, String>,
    pub config: HashMap<String, Value>,
    pub result: HashMap<String, String>,
}

impl Context {
    fn lookup(&self, path: &str, dot: Option<&str>) -> Value {
        let str_of = |m: &HashMap<String, String>, k: &str| {
            Value::Str(m.get(k).cloned().unwrap_or_default())
        };
        match path.split_once('.').map_or((path, ""), |(a, b)| (a, b)) {
            ("", "") => Value::Str(dot.unwrap_or_default().to_owned()),
            ("Keywords", "") => Value::Str(self.keywords.clone()),
            ("Categories", "") => Value::List(self.categories.clone()),
            ("True", "") => Value::Bool(true),
            ("False", "") => Value::Bool(false),
            ("Query", key) => str_of(&self.query, key),
            ("Result", key) => str_of(&self.result, key),
            ("Config", key) => self
                .config
                .get(key)
                .cloned()
                .unwrap_or(Value::Str(String::new())),
            ("Today", "Year") => Value::Str(chrono::Utc::now().format("%Y").to_string()),
            _ => Value::Str(String::new()),
        }
    }
}

#[derive(Debug, Clone)]
enum Expr {
    /// A dotted path (without the leading dot); empty for `.` itself.
    Var(String),
    Str(String),
    Call(String, Vec<Expr>),
}

#[derive(Debug, Clone)]
enum Node {
    Text(String),
    Print(Expr),
    If(Vec<(Expr, Vec<Node>)>, Vec<Node>),
    Range(Expr, Vec<Node>),
}

/// A parsed template.
#[derive(Debug, Clone)]
pub struct Template(Vec<Node>);

const FUNCTIONS: &[(&str, usize, usize)] = &[
    ("and", 1, 64),
    ("or", 1, 64),
    ("not", 1, 1),
    ("eq", 2, 64),
    ("ne", 2, 2),
    ("join", 2, 2),
    ("re_replace", 3, 3),
];

impl Template {
    pub fn parse(source: &str) -> Result<Self> {
        let mut parts = Vec::new();
        let mut rest = source;
        while let Some(start) = rest.find("{{") {
            let (text, after) = rest.split_at(start);
            let Some(end) = after.find("}}") else {
                bail!("unclosed {{{{ in template");
            };
            let mut action = &after[2..end];
            let mut text = text.to_owned();
            if let Some(trimmed) = action.strip_prefix('-') {
                text = text.trim_end().to_owned();
                action = trimmed;
            }
            let trim_next = action.ends_with('-') && action.len() > 1 && !action.ends_with("\\-");
            if trim_next {
                action = &action[..action.len() - 1];
            }
            parts.push(Part::Text(text));
            parts.push(Part::Action(action.trim().to_owned()));
            rest = &after[end + 2..];
            if trim_next {
                rest = rest.trim_start();
            }
        }
        parts.push(Part::Text(rest.to_owned()));
        let mut iter = parts.into_iter().peekable();
        let (nodes, end) = block(&mut iter)?;
        if end.is_some() {
            bail!("unexpected {{{{ end }}}} or {{{{ else }}}}");
        }
        Ok(Template(nodes))
    }

    pub fn render(&self, ctx: &Context) -> Result<String> {
        let mut out = String::new();
        write(&self.0, ctx, None, &mut out)?;
        Ok(out)
    }
}

/// Parses and renders in one go.
pub fn render(source: &str, ctx: &Context) -> Result<String> {
    if !source.contains("{{") {
        return Ok(source.to_owned());
    }
    Template::parse(source)?.render(ctx)
}

enum Part {
    Text(String),
    Action(String),
}

/// How a block ended: `end`, or `else` / `else if <cond>`.
enum End {
    End,
    Else(Option<Expr>),
}

fn block(
    parts: &mut std::iter::Peekable<impl Iterator<Item = Part>>,
) -> Result<(Vec<Node>, Option<End>)> {
    let mut nodes = Vec::new();
    while let Some(part) = parts.next() {
        match part {
            Part::Text(t) if !t.is_empty() => nodes.push(Node::Text(t)),
            Part::Text(_) => {}
            Part::Action(a) => {
                if a == "end" {
                    return Ok((nodes, Some(End::End)));
                }
                if a == "else" {
                    return Ok((nodes, Some(End::Else(None))));
                }
                if let Some(cond) = a.strip_prefix("else if ") {
                    return Ok((nodes, Some(End::Else(Some(expr(cond)?)))));
                }
                if let Some(cond) = a.strip_prefix("if ") {
                    let mut branches = Vec::new();
                    let mut cond = expr(cond)?;
                    let otherwise = loop {
                        let (body, end) = block(parts)?;
                        branches.push((cond, body));
                        match end {
                            Some(End::End) => break Vec::new(),
                            Some(End::Else(Some(next))) => cond = next,
                            Some(End::Else(None)) => match block(parts)? {
                                (body, Some(End::End)) => break body,
                                _ => bail!("{{{{ else }}}} without {{{{ end }}}}"),
                            },
                            None => bail!("{{{{ if }}}} without {{{{ end }}}}"),
                        }
                    };
                    nodes.push(Node::If(branches, otherwise));
                } else if let Some(over) = a.strip_prefix("range ") {
                    if over.contains(":=") {
                        bail!("range with variables isn't supported");
                    }
                    let over = expr(over)?;
                    match block(parts)? {
                        (body, Some(End::End)) => nodes.push(Node::Range(over, body)),
                        _ => bail!("{{{{ range }}}} without {{{{ end }}}}"),
                    }
                } else {
                    nodes.push(Node::Print(expr(&a)?));
                }
            }
        }
    }
    Ok((nodes, None))
}

/// Splits an action into tokens: strings, parenthesized groups and words.
fn tokens(source: &str) -> Result<Vec<String>> {
    let mut out = Vec::new();
    let chars: Vec<char> = source.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c.is_whitespace() {
            i += 1;
        } else if c == '"' || c == '`' {
            let mut s = String::from('"');
            i += 1;
            while i < chars.len() && chars[i] != c {
                if c == '"' && chars[i] == '\\' && i + 1 < chars.len() {
                    i += 1;
                    s.push(match chars[i] {
                        'n' => '\n',
                        't' => '\t',
                        other => other,
                    });
                } else {
                    s.push(chars[i]);
                }
                i += 1;
            }
            if i >= chars.len() {
                bail!("unclosed string in template");
            }
            i += 1;
            out.push(s);
        } else if c == '(' {
            let mut depth = 0;
            let start = i;
            while i < chars.len() {
                match chars[i] {
                    '(' => depth += 1,
                    ')' => {
                        depth -= 1;
                        if depth == 0 {
                            break;
                        }
                    }
                    '"' => {
                        i += 1;
                        while i < chars.len() && chars[i] != '"' {
                            i += if chars[i] == '\\' { 2 } else { 1 };
                        }
                    }
                    _ => {}
                }
                i += 1;
            }
            if i >= chars.len() {
                bail!("unclosed ( in template");
            }
            out.push(chars[start..=i].iter().collect());
            i += 1;
        } else {
            let start = i;
            while i < chars.len() && !chars[i].is_whitespace() && chars[i] != '(' {
                i += 1;
            }
            out.push(chars[start..i].iter().collect());
        }
    }
    Ok(out)
}

fn term(token: &str) -> Result<Expr> {
    if let Some(s) = token.strip_prefix('"') {
        return Ok(Expr::Str(s.to_owned()));
    }
    if let Some(inner) = token.strip_prefix('(').and_then(|t| t.strip_suffix(')')) {
        return expr(inner);
    }
    if token == "." {
        return Ok(Expr::Var(String::new()));
    }
    if let Some(path) = token.strip_prefix('.')
        && !path.is_empty()
        && path
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '_' | '.' | '-'))
    {
        return Ok(Expr::Var(path.to_owned()));
    }
    if token.chars().all(|c| c.is_ascii_digit()) {
        return Ok(Expr::Str(token.to_owned()));
    }
    bail!("unsupported template term `{token}`")
}

fn expr(source: &str) -> Result<Expr> {
    let tokens = tokens(source)?;
    let Some((first, args)) = tokens.split_first() else {
        bail!("empty template action");
    };
    if let Some(&(name, min, max)) = FUNCTIONS.iter().find(|(name, ..)| name == first) {
        if args.len() < min || args.len() > max {
            bail!("{name} takes {min} to {max} arguments");
        }
        return Ok(Expr::Call(
            name.to_owned(),
            args.iter().map(|a| term(a)).collect::<Result<_>>()?,
        ));
    }
    if !args.is_empty() {
        bail!("unsupported template function `{first}`");
    }
    term(first)
}

fn eval(e: &Expr, ctx: &Context, dot: Option<&str>) -> Result<Value> {
    Ok(match e {
        Expr::Var(path) => ctx.lookup(path, dot),
        Expr::Str(s) => Value::Str(s.clone()),
        Expr::Call(name, args) => {
            let mut values = Vec::with_capacity(args.len());
            for a in args {
                values.push(eval(a, ctx, dot)?);
            }
            match name.as_str() {
                // Go's and/or return the deciding operand.
                "and" => values
                    .iter()
                    .find(|v| !v.truthy())
                    .unwrap_or(values.last().expect("min 1"))
                    .clone(),
                "or" => values
                    .iter()
                    .find(|v| v.truthy())
                    .unwrap_or(values.last().expect("min 1"))
                    .clone(),
                "not" => Value::Bool(!values[0].truthy()),
                "eq" => Value::Bool(values[1..].iter().any(|v| v.text() == values[0].text())),
                "ne" => Value::Bool(values[0].text() != values[1].text()),
                "join" => match &values[0] {
                    Value::List(l) => Value::Str(l.join(&values[1].text())),
                    other => Value::Str(other.text()),
                },
                "re_replace" => {
                    let re = super::filters::regex(&values[1].text())?;
                    Value::Str(
                        re.try_replacen(
                            &values[0].text(),
                            0,
                            super::filters::replacement(&values[2].text()).as_str(),
                        )?
                        .into_owned(),
                    )
                }
                _ => unreachable!("checked at parse"),
            }
        }
    })
}

fn write(nodes: &[Node], ctx: &Context, dot: Option<&str>, out: &mut String) -> Result<()> {
    for node in nodes {
        match node {
            Node::Text(t) => out.push_str(t),
            Node::Print(e) => out.push_str(&eval(e, ctx, dot)?.text()),
            Node::If(branches, otherwise) => {
                let chosen = branches
                    .iter()
                    .map(|(cond, body)| eval(cond, ctx, dot).map(|v| (v.truthy(), body)))
                    .collect::<Result<Vec<_>>>()?
                    .into_iter()
                    .find(|(yes, _)| *yes)
                    .map_or(otherwise, |(_, body)| body);
                write(chosen, ctx, dot, out)?;
            }
            Node::Range(over, body) => {
                let items = match eval(over, ctx, dot)? {
                    Value::List(l) => l,
                    Value::Str(s) if s.is_empty() => Vec::new(),
                    Value::Str(s) => vec![s],
                    Value::Bool(_) => Vec::new(),
                };
                for item in &items {
                    write(body, ctx, Some(item), out)?;
                }
            }
        }
        if out.len() > MAX_OUTPUT {
            bail!("template output too long");
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ctx() -> Context {
        let mut c = Context {
            keywords: "the matrix".into(),
            categories: vec!["201".into(), "207".into()],
            ..Default::default()
        };
        c.config.insert("sort".into(), Value::Str("seeders".into()));
        c.config.insert("freeleech".into(), Value::Bool(false));
        c.query.insert("IMDBID".into(), "tt0133093".into());
        c.result.insert("_id".into(), "42".into());
        c
    }

    #[test]
    fn renders_the_forms_definitions_use() {
        let c = ctx();
        let r = |s: &str| render(s, &c).unwrap();
        assert_eq!(
            r("q={{ .Keywords }}&cat={{ join .Categories \",\" }}"),
            "q=the matrix&cat=201,207"
        );
        assert_eq!(
            r("{{ range .Categories }}c[]={{.}}&{{end}}"),
            "c[]=201&c[]=207&"
        );
        assert_eq!(
            r("{{ if .Query.IMDBID }}imdb={{ .Query.IMDBID }}{{ else }}q={{ .Keywords }}{{ end }}"),
            "imdb=tt0133093"
        );
        assert_eq!(
            r(
                "{{ if .Config.freeleech }}fl{{ else if eq .Config.sort \"seeders\" }}s{{ else }}x{{ end }}"
            ),
            "s"
        );
        assert_eq!(
            r("{{ if and .Keywords (eq .Config.sort \"seeders\") }}yes{{ end }}"),
            "yes"
        );
        assert_eq!(r("{{ or .Query.Missing .Keywords }}"), "the matrix");
        assert_eq!(
            r("{{ if not .False }}t{{ end }}{{ if or .False .False }}f{{ end }}"),
            "t"
        );
        assert_eq!(
            r("{{ re_replace .Keywords \"\\\\s+\" \"+\" }}"),
            "the+matrix"
        );
        assert_eq!(r("id={{ .Result._id }}{{ .Config.nothing }}"), "id=42");
        assert_eq!(r("a {{- \" b \" -}} c"), "a b c");
    }

    #[test]
    fn rejects_what_it_does_not_run() {
        assert!(Template::parse("{{ printf \"%s\" .Keywords }}").is_err());
        assert!(Template::parse("{{ if .Keywords }}x").is_err());
        assert!(Template::parse("{{ end }}").is_err());
        assert!(Template::parse("{{ range $i, $c := .Categories }}{{ end }}").is_err());
        assert!(Template::parse("{{ .Keywords").is_err());
    }

    #[test]
    fn output_is_capped() {
        let mut c = ctx();
        c.categories = vec!["x".repeat(1000); 100];
        assert!(render("{{ range .Categories }}{{.}}{{end}}", &c).is_err());
    }
}
