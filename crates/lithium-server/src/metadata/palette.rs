//! Artwork palette: a readable dark background and a vivid accent derived from a poster.

use std::collections::HashMap;
use std::path::Path;

use anyhow::Result;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// Used when the artwork has no usable saturated colour.
const DEFAULT_ACCENT: [f64; 3] = [229.0, 160.0, 13.0];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct Palette {
    /// Dark background; white text on it meets WCAG AA (4.5:1).
    pub background: String,
    /// Vivid accent with at least 3:1 contrast against `background`.
    pub accent: String,
    /// Black or white, whichever reads better on `accent`.
    pub text: String,
}

/// Palette of the image at `path`.
pub fn from_file(path: &Path) -> Result<Palette> {
    let image = super::images::decode(path)?;
    Ok(from_pixels(
        image.thumbnail(48, 72).to_rgb8().pixels().map(|p| p.0),
    ))
}

/// Palette of an image file's bytes (any format the decoder knows).
pub fn from_bytes(bytes: &[u8]) -> Result<Palette> {
    let image = image::ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()?
        .decode()?;
    Ok(from_pixels(
        image.thumbnail(48, 72).to_rgb8().pixels().map(|p| p.0),
    ))
}

pub fn from_pixels(pixels: impl Iterator<Item = [u8; 3]>) -> Palette {
    derive(pixels, false)
}

/// Palette of a logo, from the pixels that show: its own colours whatever they are, green and red
/// too; one without any (black, white, grey) gets a neutral accent.
pub fn from_logo(pixels: impl Iterator<Item = [u8; 3]>) -> Palette {
    derive(pixels, true)
}

fn derive(pixels: impl Iterator<Item = [u8; 3]>, logo: bool) -> Palette {
    // 4-bit buckets: (count, summed rgb).
    let mut buckets: HashMap<[u8; 3], (u32, [f64; 3])> = HashMap::new();
    for [r, g, b] in pixels {
        let entry = buckets.entry([r >> 4, g >> 4, b >> 4]).or_default();
        entry.0 += 1;
        for (sum, c) in entry.1.iter_mut().zip([r, g, b]) {
            *sum += f64::from(c);
        }
    }
    let colors: Vec<(u32, [f64; 3])> = buckets
        .into_values()
        .map(|(n, sum)| (n, sum.map(|s| s / f64::from(n))))
        .collect();

    let base = colors
        .iter()
        .max_by_key(|(n, _)| *n)
        .map_or([20.0, 20.0, 24.0], |(_, c)| *c);
    // Accent: the poster's dominant vivid colour. A contrasting hue wins only when it covers a real
    // share of the vivid pixels (a title, not a stray logo). Greens and reds are never accents:
    // they mean success and danger in the UI.
    let base_hue = hsl(base).0;
    let usable = |c: [f64; 3]| {
        let (h, s, l) = hsl(c);
        // Nearly black or white pixels count as colourful by their numbers only.
        s >= 0.3
            && if logo {
                (0.1..0.95).contains(&l)
            } else {
                !is_state_hue(h)
            }
    };
    let candidates: Vec<&(u32, [f64; 3])> = colors.iter().filter(|(_, c)| usable(*c)).collect();
    let total: u32 = candidates.iter().map(|(n, _)| n).sum();
    let vivid = |(n, c): &&&(u32, [f64; 3])| f64::from(*n) * hsl(*c).1;
    let hue_distance = |c: [f64; 3]| {
        let d = (hsl(c).0 - base_hue).abs();
        d.min(1.0 - d)
    };
    let contrasting = candidates
        .iter()
        .filter(|(n, c)| hue_distance(*c) >= 0.08 && f64::from(*n) >= f64::from(total) * 0.15)
        .max_by(|a, b| vivid(a).total_cmp(&vivid(b)));
    let accent = contrasting
        .or_else(|| {
            candidates
                .iter()
                .max_by(|a, b| vivid(a).total_cmp(&vivid(b)))
        })
        .map(|(_, c)| *c);

    let (h, s, _) = hsl(base);
    let mut background_l = 0.14;
    let mut background = rgb(h, s.min(0.6), background_l);
    while contrast([255.0; 3], background) < 4.5 && background_l > 0.0 {
        background_l -= 0.02;
        background = rgb(h, s.min(0.6), background_l.max(0.0));
    }

    let (h, s, mut l) = match accent {
        None if logo => (0.0, 0.0, 0.85),
        found => {
            let (h, s, l) = hsl(found.unwrap_or(DEFAULT_ACCENT));
            (h, s.max(0.55), l.max(0.5))
        }
    };
    let mut accent = rgb(h, s, l);
    while contrast(accent, background) < 3.0 && l < 0.95 {
        l += 0.03;
        accent = rgb(h, s, l);
    }
    let text = if contrast([0.0; 3], accent) > contrast([255.0; 3], accent) {
        "#000000"
    } else {
        "#ffffff"
    };

    Palette {
        background: hex(background),
        accent: hex(accent),
        text: text.into(),
    }
}

/// Hues the UI reserves for state: green (success) and red (danger).
fn is_state_hue(h: f64) -> bool {
    (0.22..=0.45).contains(&h) || !(0.025..=0.97).contains(&h)
}

fn hex(c: [f64; 3]) -> String {
    let [r, g, b] = c.map(|v| v.round().clamp(0.0, 255.0) as u8);
    format!("#{r:02x}{g:02x}{b:02x}")
}

/// (hue 0..1, saturation 0..1, lightness 0..1)
fn hsl(c: [f64; 3]) -> (f64, f64, f64) {
    let [r, g, b] = c.map(|v| v / 255.0);
    let (max, min) = (r.max(g).max(b), r.min(g).min(b));
    let l = (max + min) / 2.0;
    if max == min {
        return (0.0, 0.0, l);
    }
    let d = max - min;
    let s = if l > 0.5 {
        d / (2.0 - max - min)
    } else {
        d / (max + min)
    };
    let h = if max == r {
        (g - b) / d + if g < b { 6.0 } else { 0.0 }
    } else if max == g {
        (b - r) / d + 2.0
    } else {
        (r - g) / d + 4.0
    };
    (h / 6.0, s, l)
}

fn rgb(h: f64, s: f64, l: f64) -> [f64; 3] {
    if s == 0.0 {
        return [l * 255.0; 3];
    }
    let q = if l < 0.5 {
        l * (1.0 + s)
    } else {
        l + s - l * s
    };
    let p = 2.0 * l - q;
    let channel = |t: f64| {
        let t = t.rem_euclid(1.0);
        let v = if t < 1.0 / 6.0 {
            p + (q - p) * 6.0 * t
        } else if t < 0.5 {
            q
        } else if t < 2.0 / 3.0 {
            p + (q - p) * (2.0 / 3.0 - t) * 6.0
        } else {
            p
        };
        v * 255.0
    };
    [channel(h + 1.0 / 3.0), channel(h), channel(h - 1.0 / 3.0)]
}

fn luminance(c: [f64; 3]) -> f64 {
    let [r, g, b] = c.map(|v| {
        let v = v / 255.0;
        if v <= 0.040_45 {
            v / 12.92
        } else {
            ((v + 0.055) / 1.055).powf(2.4)
        }
    });
    0.2126 * r + 0.7152 * g + 0.0722 * b
}

/// WCAG contrast ratio.
pub fn contrast(a: [f64; 3], b: [f64; 3]) -> f64 {
    let (la, lb) = (luminance(a), luminance(b));
    (la.max(lb) + 0.05) / (la.min(lb) + 0.05)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(hex: &str) -> [f64; 3] {
        let v = |i: usize| f64::from(u8::from_str_radix(&hex[i..i + 2], 16).unwrap());
        [v(1), v(3), v(5)]
    }

    fn image(parts: &[([u8; 3], usize)]) -> Palette {
        from_pixels(parts.iter().flat_map(|(c, n)| std::iter::repeat_n(*c, *n)))
    }

    fn assert_readable(p: &Palette) {
        let (bg, accent) = (parse(&p.background), parse(&p.accent));
        assert!(
            contrast([255.0; 3], bg) >= 4.5,
            "white on {} too weak",
            p.background
        );
        assert!(
            contrast(accent, bg) >= 3.0,
            "{} on {} too weak",
            p.accent,
            p.background
        );
        assert!(
            contrast(parse(&p.text), accent) >= 4.5,
            "{} on {} too weak",
            p.text,
            p.accent
        );
    }

    #[test]
    fn blue_poster_with_orange_title() {
        let p = image(&[([20, 40, 120], 700), ([240, 130, 20], 300)]);
        let (bg, accent) = (parse(&p.background), parse(&p.accent));
        assert!(
            bg[2] > bg[0] && bg[2] > bg[1],
            "background {} should be blue",
            p.background
        );
        assert!(
            accent[0] > accent[2],
            "accent {} should be orange",
            p.accent
        );
        assert_readable(&p);
    }

    #[test]
    fn small_logo_does_not_become_the_accent() {
        // A yellow poster with a small green logo (Breaking Bad-like): the accent stays yellow.
        let p = image(&[
            ([60, 45, 20], 500),
            ([230, 190, 40], 450),
            ([20, 120, 50], 50),
        ]);
        let accent = parse(&p.accent);
        assert!(
            accent[0] > accent[2] && accent[1] > accent[2],
            "accent {} should be yellow",
            p.accent
        );
        assert_readable(&p);
    }

    #[test]
    fn green_and_red_are_never_accents() {
        for colour in [[30, 200, 60], [220, 20, 30]] {
            let p = image(&[([20, 20, 30], 500), (colour, 500)]);
            let (h, _, _) = hsl(parse(&p.accent));
            assert!(
                !is_state_hue(h),
                "{colour:?} gave state-coloured accent {}",
                p.accent
            );
        }
    }

    #[test]
    fn a_logo_keeps_its_own_colour_or_none() {
        for (colour, most) in [([46, 204, 113], 1), ([220, 20, 30], 0), ([30, 80, 230], 2)] {
            let p = from_logo(std::iter::repeat_n(colour, 100));
            let accent = parse(&p.accent);
            assert!(
                (0..3).all(|i| accent[i] <= accent[most]),
                "{colour:?} gave {}",
                p.accent
            );
            assert_readable(&p);
        }
        for grey in [[0, 0, 0], [255, 255, 255], [3, 1, 1]] {
            let p = from_logo(std::iter::repeat_n(grey, 100));
            let [r, g, b] = parse(&p.accent);
            assert!(r == g && g == b, "{grey:?} gave {}", p.accent);
            assert_readable(&p);
        }
    }

    #[test]
    fn near_white_poster_stays_readable() {
        let p = image(&[([245, 245, 240], 1000)]);
        assert_readable(&p);
        let accent = parse(&p.accent);
        assert!(
            accent[0] > accent[1] && accent[1] > accent[2],
            "no saturated colour: amber default, got {}",
            p.accent
        );
    }

    #[test]
    fn dark_and_saturated_posters_stay_readable() {
        for parts in [
            vec![([5, 5, 5], 900), ([200, 0, 0], 100)],
            vec![([255, 0, 255], 1000)],
            vec![([0, 80, 0], 500), ([10, 10, 60], 500)],
        ] {
            assert_readable(&image(&parts));
        }
    }
}
