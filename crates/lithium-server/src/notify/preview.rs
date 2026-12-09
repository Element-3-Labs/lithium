//! The picture a notice carries: one title's poster, or a preview of the first four posters side
//! by side on a dark card (like a library's thumbnail), the last one marked "+N" when more came.

use image::{DynamicImage, Rgb, RgbImage, imageops};

use crate::AppState;

const TILE_W: u32 = 240;
const TILE_H: u32 = 360;
const GAP: u32 = 16;
const PAD: u32 = 24;
const RADIUS: u32 = 14;
const CARD: Rgb<u8> = Rgb([0x1c, 0x1c, 0x1f]);
/// Posters read for a preview; more titles only add to "+N".
const MOST: usize = 4;

/// The picture for `ids` as JPEG: `None` when none of them has a poster or it can't be made.
pub async fn picture(state: &AppState, ids: &[i64]) -> Option<Vec<u8>> {
    let mut posters = Vec::new();
    for &id in ids.iter().take(MOST * 3) {
        if posters.len() == MOST {
            break;
        }
        // Drawn covers (SVG) and missing artwork are left out.
        if let Ok(Some((bytes, kind))) =
            crate::api::items::image_file(state, id, "poster", Some(480), false).await
            && kind != "image/svg+xml"
        {
            posters.push(bytes);
        }
    }
    if posters.is_empty() {
        return None;
    }
    let more = ids.len().saturating_sub(MOST);
    let single = ids.len() == 1;
    tokio::task::spawn_blocking(move || {
        let images: Vec<DynamicImage> = posters
            .iter()
            .filter_map(|b| image::load_from_memory(b).ok())
            .collect();
        if images.is_empty() {
            return None;
        }
        let picture = if single {
            images[0].to_rgb8()
        } else {
            compose(&images, more)
        };
        let mut out = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 85)
            .encode_image(&picture)
            .ok()?;
        Some(out)
    })
    .await
    .ok()
    .flatten()
}

/// The test message's picture: Lithium's logo on a poster-shaped card, as JPEG (made once).
pub fn logo_poster() -> Option<Vec<u8>> {
    static POSTER: std::sync::OnceLock<Option<Vec<u8>>> = std::sync::OnceLock::new();
    POSTER
        .get_or_init(|| {
            let logo = image::load_from_memory(include_bytes!("mark.png")).ok()?;
            let side = TILE_W * 2 * 2 / 3;
            let logo = logo.resize(side, side, imageops::FilterType::CatmullRom);
            let (w, h) = (TILE_W * 2, TILE_H * 2);
            let mut card =
                image::RgbaImage::from_pixel(w, h, image::Rgba([CARD[0], CARD[1], CARD[2], 255]));
            let x = i64::from((w - logo.width()) / 2);
            let y = i64::from((h - logo.height()) / 2);
            imageops::overlay(&mut card, &logo.to_rgba8(), x, y);
            let mut out = Vec::new();
            image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 85)
                .encode_image(&DynamicImage::ImageRgba8(card).to_rgb8())
                .ok()?;
            Some(out)
        })
        .clone()
}

/// Posters side by side, each cropped to 2:3 with rounded corners, on the card colour; the last
/// one dimmed under "+`more`" when `more` > 0.
pub fn compose(posters: &[DynamicImage], more: usize) -> RgbImage {
    let n = posters.len() as u32;
    let width = PAD * 2 + n * TILE_W + (n - 1) * GAP;
    let mut card = RgbImage::from_pixel(width, PAD * 2 + TILE_H, CARD);
    for (i, poster) in posters.iter().enumerate() {
        let mut tile = poster
            .resize_to_fill(TILE_W, TILE_H, imageops::FilterType::CatmullRom)
            .to_rgb8();
        if more > 0 && i + 1 == posters.len() {
            for p in tile.pixels_mut() {
                p.0 = p.0.map(|c| c / 5);
            }
            draw_text(&mut tile, &format!("+{more}"));
        }
        let x0 = PAD + i as u32 * (TILE_W + GAP);
        for (x, y, p) in tile.enumerate_pixels() {
            if inside_rounded(x, y) {
                card.put_pixel(x0 + x, PAD + y, *p);
            }
        }
    }
    card
}

/// Whether (x, y) of a tile is inside its rounded corners.
fn inside_rounded(x: u32, y: u32) -> bool {
    let cx = if x < RADIUS {
        RADIUS - x
    } else if x >= TILE_W - RADIUS {
        x + 1 + RADIUS - TILE_W
    } else {
        0
    };
    let cy = if y < RADIUS {
        RADIUS - y
    } else if y >= TILE_H - RADIUS {
        y + 1 + RADIUS - TILE_H
    } else {
        0
    };
    cx == 0 || cy == 0 || cx * cx + cy * cy <= RADIUS * RADIUS
}

/// 5 × 7 glyphs for "+" and the digits, one row per byte (low 5 bits, left = 0x10).
fn glyph(c: char) -> [u8; 7] {
    match c {
        '+' => [0x00, 0x04, 0x04, 0x1f, 0x04, 0x04, 0x00],
        '0' => [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
        '1' => [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
        '2' => [0x0e, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1f],
        '3' => [0x0e, 0x11, 0x01, 0x06, 0x01, 0x11, 0x0e],
        '4' => [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
        '5' => [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
        '6' => [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
        '7' => [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
        '8' => [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
        '9' => [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
        _ => [0; 7],
    }
}

/// White `text` centred on `tile`, in round strokes through a glyph's lit cells; 4 × 4 samples a
/// pixel smooth the edges.
fn draw_text(tile: &mut RgbImage, text: &str) {
    const SAMPLES: u32 = 4;
    let glyphs: Vec<[u8; 7]> = text.chars().map(glyph).collect();
    let cols = glyphs.len() as u32 * 6 - 1;
    let cell = (tile.width() * 3 / 5 / cols).clamp(4, 14) as f32;
    let (w, h) = (cols as f32 * cell, 7.0 * cell);
    let x0 = (tile.width() as f32 - w) / 2.0;
    let y0 = (tile.height() as f32 - h) / 2.0;
    let lit = |c: i32, r: i32| -> bool {
        if c < 0 || !(0..7).contains(&r) {
            return false;
        }
        let (g, col) = ((c / 6) as usize, c % 6);
        col < 5
            && glyphs
                .get(g)
                .is_some_and(|rows| rows[r as usize] & (0x10 >> col) != 0)
    };
    // Strokes: a disc on each lit cell, and a bar to each lit neighbour (right, below, and
    // diagonally below where no straight neighbour already joins them).
    const R: f32 = 0.55;
    let covered = |u: f32, v: f32| -> bool {
        let (c, r) = (u.floor() as i32, v.floor() as i32);
        (-1..=1).any(|dc| {
            (-1..=1).any(|dr| {
                let (cc, rr) = (c + dc, r + dr);
                if !lit(cc, rr) {
                    return false;
                }
                let (dx, dy) = (u - cc as f32 - 0.5, v - rr as f32 - 0.5);
                [(1, 0), (0, 1), (1, 1), (-1, 1)].iter().any(|&(sx, sy)| {
                    let joined = lit(cc + sx, rr + sy)
                        && (sx == 0 || sy == 0 || !(lit(cc + sx, rr) || lit(cc, rr + sy)));
                    // Distance from (dx, dy) to the segment towards the neighbour.
                    let (vx, vy) = (sx as f32, sy as f32);
                    let t = if joined {
                        ((dx * vx + dy * vy) / (vx * vx + vy * vy)).clamp(0.0, 1.0)
                    } else {
                        0.0
                    };
                    let (ex, ey) = (dx - t * vx, dy - t * vy);
                    ex * ex + ey * ey <= R * R
                })
            })
        })
    };
    for y in y0.floor() as u32..(y0 + h).ceil() as u32 {
        for x in x0.floor() as u32..(x0 + w).ceil() as u32 {
            if x >= tile.width() || y >= tile.height() {
                continue;
            }
            let mut hits = 0;
            for sy in 0..SAMPLES {
                for sx in 0..SAMPLES {
                    let px = x as f32 + (sx as f32 + 0.5) / SAMPLES as f32;
                    let py = y as f32 + (sy as f32 + 0.5) / SAMPLES as f32;
                    hits += u32::from(covered((px - x0) / cell, (py - y0) / cell));
                }
            }
            if hits > 0 {
                let a = hits as f32 / (SAMPLES * SAMPLES) as f32;
                let p = tile.get_pixel_mut(x, y);
                p.0 =
                    p.0.map(|c| (c as f32 + (255.0 - c as f32) * a).round() as u8);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_test_picture_is_the_logo_on_a_poster() {
        let jpeg = logo_poster().expect("a picture");
        let picture = image::load_from_memory(&jpeg).unwrap().to_rgb8();
        assert_eq!(
            (picture.width(), picture.height()),
            (TILE_W * 2, TILE_H * 2)
        );
        // The card colour at the corner.
        let near = |p: &Rgb<u8>, q: Rgb<u8>| p.0.iter().zip(q.0).all(|(a, b)| a.abs_diff(b) <= 3);
        assert!(near(picture.get_pixel(2, 2), CARD));
        // The centre is the logo's open triangle: look for the logo anywhere.
        assert!(picture.pixels().any(|p| !near(p, CARD)));
    }

    use super::*;

    fn plain(color: [u8; 3]) -> DynamicImage {
        DynamicImage::ImageRgb8(RgbImage::from_pixel(300, 450, Rgb(color)))
    }

    #[test]
    fn four_posters_make_a_row_with_rounded_corners_and_a_count() {
        let posters: Vec<_> = (0..4).map(|i| plain([200, 40 * i, 0])).collect();
        let card = compose(&posters, 2);
        assert_eq!(card.width(), PAD * 2 + 4 * TILE_W + 3 * GAP);
        assert_eq!(card.height(), PAD * 2 + TILE_H);
        // A tile's corner stays the card colour; its middle is the poster.
        assert_eq!(*card.get_pixel(PAD, PAD), CARD);
        assert_eq!(
            *card.get_pixel(PAD + TILE_W / 2, PAD + 20),
            Rgb([200, 0, 0])
        );
        // The last tile is dimmed, with white "+2" in its middle.
        let x = PAD + 3 * (TILE_W + GAP);
        assert_eq!(*card.get_pixel(x + 5, PAD + TILE_H - 40), Rgb([40, 24, 0]));
        let white = (0..TILE_W)
            .flat_map(|dx| (0..TILE_H).map(move |dy| (dx, dy)))
            .filter(|&(dx, dy)| *card.get_pixel(x + dx, PAD + dy) == Rgb([255, 255, 255]))
            .count();
        assert!(white > 500, "no +N drawn ({white} white pixels)");
    }

    #[test]
    fn without_more_nothing_is_dimmed() {
        let card = compose(&[plain([10, 200, 10]), plain([10, 200, 10])], 0);
        assert_eq!(
            *card.get_pixel(PAD + TILE_W + GAP + 120, PAD + 180),
            Rgb([10, 200, 10])
        );
    }
}
