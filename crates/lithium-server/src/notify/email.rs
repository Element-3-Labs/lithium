//! The HTML version of the server's emails: the logo, a card with the title and text, a footer.
//! Inline styles and tables only, since mail clients strip `<style>` and most layout CSS. Same look
//! as the website's emails (`apps/site/functions/lib/emailHtml.ts`).

/// The logo, sent inside the email (`cid:logo`): it shows without loading anything from elsewhere.
pub const LOGO: &[u8] = include_bytes!("logo.png");
pub const LOGO_ID: &str = "logo";
/// The inline poster or preview, when the notice has one.
pub const PICTURE_ID: &str = "picture";

const GROUND: &str = "#141518";
const CARD: &str = "#1c1d21";
const BORDER: &str = "#2a2b30";
const TEXT: &str = "#ececec";
const MUTED: &str = "#9a9ba1";
const FONT: &str = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            '\n' => out.push_str("<br>"),
            c => out.push(c),
        }
    }
    out
}

/// The email's HTML: `title` as its heading, `body` (plain text, line breaks kept) under it.
pub fn html(title: &str, body: &str, picture: bool) -> String {
    let title = escape(title);
    let picture = if picture {
        format!(
            r#"<tr><td style="padding-bottom:20px"><img src="cid:{PICTURE_ID}" alt="" style="display:block;max-width:100%;height:auto;border:0;border-radius:8px"></td></tr>"#
        )
    } else {
        String::new()
    };
    let body = if body.is_empty() {
        String::new()
    } else {
        format!(
            r#"<tr><td style="padding-top:12px;font-size:15px;line-height:1.6;color:{TEXT}">{}</td></tr>"#,
            escape(body)
        )
    };
    format!(
        r#"<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark">
<title>{title}</title></head>
<body style="margin:0;padding:0;background:{GROUND}" bgcolor="{GROUND}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{GROUND}" style="background:{GROUND};font-family:{FONT}">
<tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px">
<tr><td style="padding:0 4px 24px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="vertical-align:middle"><img src="cid:{LOGO_ID}" width="40" height="40" alt="Lithium" style="display:block;border:0"></td>
<td style="vertical-align:middle;padding-left:8px;font-size:20px;font-weight:600;letter-spacing:-.01em;color:{TEXT}">Lithium</td>
</tr></table>
</td></tr>
<tr><td bgcolor="{CARD}" style="background:{CARD};border:1px solid {BORDER};border-radius:12px;padding:28px 28px 32px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
{picture}<tr><td style="font-size:22px;line-height:1.3;font-weight:600;color:{TEXT}">{title}</td></tr>
{body}
</table>
</td></tr>
<tr><td style="padding:24px 4px 0;font-size:12px;line-height:1.7;color:{MUTED}">
Sent by your Lithium server. To change what it emails you, open Settings → Notifications in Lithium.
</td></tr>
</table>
</td></tr>
</table>
</body></html>
"#
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escapes_the_text_and_keeps_its_lines() {
        let page = html("Dune <2021>", "Ready to watch\n& more", false);
        assert!(page.contains("Dune &lt;2021&gt;"));
        assert!(page.contains("Ready to watch<br>&amp; more"));
        assert!(page.contains("cid:logo"));
        assert!(!html("Only a title", "", false).contains("line-height:1.6;color"));
        assert!(!page.contains("cid:picture"));
        assert!(html("t", "", true).contains("cid:picture"));
    }
}
