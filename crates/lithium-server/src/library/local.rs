//! Artwork and NFO files kept next to the media (Kodi/Jellyfin names). Read-only: nothing
//! here ever writes to a library folder.

use std::path::{Path, PathBuf};

use crate::library::ItemKind;

pub const IMAGE_EXTENSIONS: [&str; 4] = ["jpg", "jpeg", "png", "webp"];

/// A non-media file next to the media.
#[derive(Debug, Clone, PartialEq)]
pub struct SideFile {
    /// Lowercase file name, for case-insensitive lookups.
    pub name: String,
    pub path: PathBuf,
    /// Modified time (unix seconds).
    pub mtime: i64,
}

/// What an item has next to it; `mtime` is the newest of the chosen files.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct LocalFiles {
    pub poster: Option<PathBuf>,
    pub backdrop: Option<PathBuf>,
    pub nfo: Option<PathBuf>,
    pub mtime: i64,
}

/// Whether `path` is artwork, an NFO file or a trailer.
pub fn is_sidecar(path: &Path) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| {
        let e = e.to_ascii_lowercase();
        e == "nfo" || IMAGE_EXTENSIONS.contains(&e.as_str())
    }) || super::parse::is_trailer(path)
}

/// Where an item sits, as seen by [`find`].
pub struct Place<'a> {
    /// Files in the item's own folder (the movie's, show's, season's, album's or artist's folder,
    /// or the episode's or video's folder).
    pub here: &'a [SideFile],
    /// Files in the show folder, for season posters named `seasonNN-poster`.
    pub show: &'a [SideFile],
    /// The media file name without extension (movies, episodes, videos).
    pub stem: &'a str,
    /// The item has the folder to itself (one movie per folder; a season in its own folder).
    pub own_folder: bool,
    pub season: Option<i64>,
}

fn image<'a>(files: &'a [SideFile], bases: &[String]) -> Option<&'a SideFile> {
    bases.iter().find_map(|base| {
        IMAGE_EXTENSIONS
            .iter()
            .find_map(|ext| files.iter().find(|f| f.name == format!("{base}.{ext}")))
    })
}

fn nfo<'a>(files: &'a [SideFile], bases: &[String]) -> Option<&'a SideFile> {
    bases
        .iter()
        .find_map(|base| files.iter().find(|f| f.name == format!("{base}.nfo")))
}

fn names(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| (*s).to_owned()).collect()
}

/// Picks the poster, backdrop and NFO of an item by Kodi/Jellyfin naming rules.
pub fn find(kind: ItemKind, place: &Place) -> LocalFiles {
    let stem = place.stem.to_lowercase();
    let with = |suffix: &str| format!("{stem}-{suffix}");
    let own = place.own_folder;
    let (poster, backdrop, nfo) = match kind {
        ItemKind::Movie => {
            let mut posters = vec![with("poster")];
            let mut backdrops = vec![with("fanart")];
            let mut nfos = vec![stem.clone()];
            if own {
                posters.extend(names(&["poster", "folder", "cover", "movie"]));
                backdrops.extend(names(&["fanart", "backdrop", "background"]));
                nfos.push("movie".into());
            } else {
                posters.push(stem.clone());
            }
            (
                image(place.here, &posters),
                image(place.here, &backdrops),
                nfo(place.here, &nfos),
            )
        }
        ItemKind::Show => (
            image(place.here, &names(&["poster", "folder"])),
            image(place.here, &names(&["fanart", "backdrop"])),
            nfo(place.here, &names(&["tvshow"])),
        ),
        ItemKind::Season => {
            let named = match place.season {
                Some(0) => vec![
                    "season-specials-poster".to_owned(),
                    "season00-poster".to_owned(),
                ],
                Some(n) => vec![format!("season{n:02}-poster"), format!("season{n}-poster")],
                None => Vec::new(),
            };
            let poster = image(place.show, &named).or_else(|| {
                own.then(|| image(place.here, &names(&["poster", "folder"])))
                    .flatten()
            });
            (poster, None, None)
        }
        ItemKind::Episode => (
            image(place.here, &[with("thumb"), stem.clone()]),
            None,
            nfo(place.here, std::slice::from_ref(&stem)),
        ),
        ItemKind::Album => (
            image(place.here, &names(&["cover", "folder", "front", "album"])),
            None,
            nfo(place.here, &names(&["album"])),
        ),
        ItemKind::Artist => (
            image(place.here, &names(&["artist", "folder", "poster"])),
            image(place.here, &names(&["fanart", "backdrop"])),
            nfo(place.here, &names(&["artist"])),
        ),
        ItemKind::Video => (
            image(place.here, &[with("poster"), with("thumb"), stem.clone()]),
            image(place.here, &[with("fanart")]),
            nfo(place.here, std::slice::from_ref(&stem)),
        ),
        ItemKind::Track | ItemKind::Station | ItemKind::Mix => (None, None, None),
    };
    LocalFiles {
        mtime: [poster, backdrop, nfo]
            .iter()
            .flatten()
            .map(|f| f.mtime)
            .max()
            .unwrap_or(0),
        poster: poster.map(|f| f.path.clone()),
        backdrop: backdrop.map(|f| f.path.clone()),
        nfo: nfo.map(|f| f.path.clone()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn files(names: &[&str]) -> Vec<SideFile> {
        names
            .iter()
            .enumerate()
            .map(|(i, n)| SideFile {
                name: n.to_lowercase(),
                path: PathBuf::from(format!("/m/{n}")),
                mtime: i as i64 + 1,
            })
            .collect()
    }

    fn place<'a>(
        here: &'a [SideFile],
        show: &'a [SideFile],
        stem: &'a str,
        own: bool,
        season: Option<i64>,
    ) -> Place<'a> {
        Place {
            here,
            show,
            stem,
            own_folder: own,
            season,
        }
    }

    fn name(path: &Option<PathBuf>) -> Option<String> {
        path.as_ref()
            .map(|p| p.file_name().unwrap().to_string_lossy().into_owned())
    }

    #[test]
    fn movie_in_its_own_folder() {
        let here = files(&[
            "Poster.JPG",
            "fanart.jpg",
            "clearlogo.png",
            "Apollo 13 (1995) 1080p.nfo",
        ]);
        let found = find(
            ItemKind::Movie,
            &place(&here, &[], "Apollo 13 (1995) 1080p", true, None),
        );
        assert_eq!(name(&found.poster).as_deref(), Some("Poster.JPG"));
        assert_eq!(name(&found.backdrop).as_deref(), Some("fanart.jpg"));
        assert_eq!(
            name(&found.nfo).as_deref(),
            Some("Apollo 13 (1995) 1080p.nfo")
        );
        assert_eq!(found.mtime, 4);
        // The movie's own names win over folder-wide ones.
        let here = files(&["poster.jpg", "up-poster.png", "movie.nfo"]);
        let found = find(ItemKind::Movie, &place(&here, &[], "Up", true, None));
        assert_eq!(name(&found.poster).as_deref(), Some("up-poster.png"));
        assert_eq!(name(&found.nfo).as_deref(), Some("movie.nfo"));
    }

    #[test]
    fn movies_sharing_a_folder_only_use_their_own_names() {
        let here = files(&[
            "poster.jpg",
            "fanart.jpg",
            "movie.nfo",
            "Heat.jpg",
            "Heat.nfo",
        ]);
        let found = find(ItemKind::Movie, &place(&here, &[], "Heat", false, None));
        assert_eq!(name(&found.poster).as_deref(), Some("Heat.jpg"));
        assert_eq!(found.backdrop, None);
        assert_eq!(name(&found.nfo).as_deref(), Some("Heat.nfo"));
        let other = find(ItemKind::Movie, &place(&here, &[], "Ronin", false, None));
        assert_eq!(other, LocalFiles::default());
    }

    #[test]
    fn shows_seasons_and_episodes() {
        let show = files(&[
            "folder.jpg",
            "backdrop.png",
            "tvshow.nfo",
            "season02-poster.jpg",
            "season-specials-poster.jpg",
        ]);
        let found = find(ItemKind::Show, &place(&show, &show, "", true, None));
        assert_eq!(
            (name(&found.poster), name(&found.backdrop), name(&found.nfo)),
            (
                Some("folder.jpg".into()),
                Some("backdrop.png".into()),
                Some("tvshow.nfo".into())
            )
        );

        let season_dir = files(&["poster.jpg"]);
        let s2 = find(
            ItemKind::Season,
            &place(&season_dir, &show, "", true, Some(2)),
        );
        assert_eq!(name(&s2.poster).as_deref(), Some("season02-poster.jpg"));
        let s1 = find(
            ItemKind::Season,
            &place(&season_dir, &show, "", true, Some(1)),
        );
        assert_eq!(name(&s1.poster).as_deref(), Some("poster.jpg"));
        let specials = find(ItemKind::Season, &place(&[], &show, "", false, Some(0)));
        assert_eq!(
            name(&specials.poster).as_deref(),
            Some("season-specials-poster.jpg")
        );
        // Episodes right in the show folder: the show's poster is not the season's.
        let flat = find(ItemKind::Season, &place(&show, &show, "", false, Some(1)));
        assert_eq!(flat.poster, None);

        let eps = files(&["Show - S01E01-thumb.jpg", "Show - S01E01.nfo"]);
        let ep = find(
            ItemKind::Episode,
            &place(&eps, &show, "Show - S01E01", true, None),
        );
        assert_eq!(
            (name(&ep.poster), name(&ep.nfo)),
            (
                Some("Show - S01E01-thumb.jpg".into()),
                Some("Show - S01E01.nfo".into())
            )
        );
    }

    #[test]
    fn albums_and_artists() {
        let album = files(&["Front.jpeg", "booklet.jpg"]);
        assert_eq!(
            name(&find(ItemKind::Album, &place(&album, &[], "", true, None)).poster).as_deref(),
            Some("Front.jpeg")
        );
        let artist = files(&["artist.jpg", "fanart.jpg", "artist.nfo"]);
        let found = find(ItemKind::Artist, &place(&artist, &[], "", true, None));
        assert_eq!(
            (name(&found.poster), name(&found.backdrop), name(&found.nfo)),
            (
                Some("artist.jpg".into()),
                Some("fanart.jpg".into()),
                Some("artist.nfo".into())
            )
        );
    }

    #[test]
    fn sidecars() {
        assert!(is_sidecar(Path::new("/a/poster.JPG")));
        assert!(is_sidecar(Path::new("/a/movie.nfo")));
        assert!(!is_sidecar(Path::new("/a/movie.mkv")));
        assert!(!is_sidecar(Path::new("/a/notes.txt")));
    }
}
