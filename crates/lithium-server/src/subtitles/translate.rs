//! Subtitles translated by an AI model: the cues' words go in numbered batches, the timings stay
//! exactly as they were.

use serde_json::{Value, json};

use crate::ai::{self, AiError, Usage};

/// One cue: its timing line (kept as is) and its text.
#[derive(Debug, Clone, PartialEq)]
pub struct Cue {
    pub timing: String,
    pub text: String,
}

/// Lines a model translates at once: enough context, answers that stay short.
const BATCH: usize = 60;

/// The cues of WebVTT (or SubRip) text: each block with a `-->` line.
pub fn parse(text: &str) -> Vec<Cue> {
    text.replace("\r\n", "\n")
        .split("\n\n")
        .filter_map(|block| {
            let mut lines = block.lines().skip_while(|l| !l.contains("-->"));
            let timing = lines.next()?.trim().replace(',', ".");
            let text = lines.collect::<Vec<_>>().join("\n");
            (!text.trim().is_empty()).then_some(Cue { timing, text })
        })
        .collect()
}

/// WebVTT text of `cues`.
pub fn write(cues: &[Cue]) -> String {
    let mut out = String::from("WEBVTT\n");
    for cue in cues {
        out.push('\n');
        out.push_str(&cue.timing);
        out.push('\n');
        out.push_str(&cue.text);
        out.push('\n');
    }
    out
}

/// `cues` in `language` (an ISO 639-2 code), each batch asked twice at most; `done` hears how
/// many cues are translated so far.
pub async fn translate(
    client: &reqwest::Client,
    model: &ai::Model,
    cues: &[Cue],
    language: &str,
    mut done: impl FnMut(usize, Usage),
) -> Result<Vec<Cue>, AiError> {
    let schema = json!({
        "type": "object",
        "properties": { "lines": { "type": "array", "items": { "type": "string" } } },
        "required": ["lines"],
        "additionalProperties": false,
    });
    let system = format!(
        "You translate film and TV subtitles into the language with ISO 639-2 code `{language}`. \
         You get a JSON array of subtitle lines in order; answer with `lines`: the same number of \
         lines, each the translation of the line at the same place, natural and as short as the \
         original. Keep line breaks inside a line as \\n. Never merge, split or skip lines."
    );
    let mut out = Vec::with_capacity(cues.len());
    for batch in cues.chunks(BATCH) {
        let asked =
            Value::from(batch.iter().map(|c| c.text.clone()).collect::<Vec<_>>()).to_string();
        let mut translated = None;
        for _ in 0..2 {
            let (answer, usage) = ai::ask(client, model, &system, &asked, &schema).await?;
            done(out.len(), usage);
            let lines: Vec<String> = answer["lines"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|l| l.as_str().map(str::to_owned))
                .collect();
            if lines.len() == batch.len() {
                translated = Some(lines);
                break;
            }
        }
        let lines = translated
            .ok_or_else(|| AiError("the model's lines didn't line up with the subtitles".into()))?;
        out.extend(batch.iter().zip(lines).map(|(cue, text)| Cue {
            timing: cue.timing.clone(),
            text,
        }));
    }
    done(out.len(), Usage::default());
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cues_keep_their_timing() {
        let vtt = "WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.500 align:start\nHello\nthere\n\n00:00:03,000 --> 00:00:04,000\nBye\n\n\n";
        let cues = parse(vtt);
        assert_eq!(
            cues,
            vec![
                Cue {
                    timing: "00:00:01.000 --> 00:00:02.500 align:start".into(),
                    text: "Hello\nthere".into()
                },
                Cue {
                    timing: "00:00:03.000 --> 00:00:04.000".into(),
                    text: "Bye".into()
                },
            ]
        );
        assert_eq!(parse(&write(&cues)), cues);
    }
}
