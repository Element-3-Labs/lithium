// Which e2e scripts a change needs (`pnpm test:related`). AREAS says which scripts walk each part of
// the code. A web file with no line here takes the lines of the files that import it, up to the pages;
// past MANY of them it's shared by the whole app, and the GUARDS walk that. A file the picker can't
// place (a new page, a new server module) runs every script: a gap here means more tests, never fewer.
// What the guards miss, the full run finds (lithium-e2e-periodic): add the missing line here then.
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'

const music = ['music', 'now-playing', 'now-playing-transitions', 'now-playing-gestures', 'now-playing-membrane', 'no-cover-player', 'spectrum-player', 'night-drive', 'waves-player', 'vinyl-player', 'queue', 'instant-music', 'one-at-a-time', 'remember', 'iphone-music', 'car', 'stopped-session', 'wake-pause', 'tray-player', 'minimized-video', 'volume-leveling', 'equalizer', 'equalizer-iphone', 'iphone-background', 'iphone-membrane', 'discord-presence', 'notifications']
/** Music full screen. What it shows (each animation, the queue) has lines of its own, by file: the rest waits for the full run before a release. */
const nowPlaying = ['now-playing', 'now-playing-gestures']
/** What the full player shows: a script each. */
const visualizers = ['now-playing', 'now-playing-membrane', 'no-cover-player', 'queue-cover', 'spectrum-player', 'night-drive', 'waves-player', 'vinyl-player']
const video = ['player', 'playback-stuck', 'playback-offline', 'player-waits', 'player-rotate', 'subtitles', 'subtitles-ahead', 'subtitle-timing', 'recap-translate', 'skip-intro', 'play-menu', 'title-actions', 'video-skip', 'video-crossfade', 'minimized-video', 'together', 'cast', 'wake-pause', 'languages', 'iphone-video-read-ahead', 'appletv-read-ahead', 'appletv-steady']
const playback = [...new Set([...music, ...video, 'smoke', 'offline', 'optimized-versions', 'streaming', 'radio'])]
/** The benchmarks: 26 minutes, one at a time, in real time. Only for the code that fetches, converts and buffers a stream; the rest of the player has playback-stuck and player-waits, and the full run. */
const benchmarks = ['playback-direct', 'playback-converted', 'playback-audio']
const streams = [...playback, ...benchmarks]
const title = ['title-actions', 'play-menu', 'player', 'media-info', 'edit-metadata', 'trailer', 'collections', 'scores', 'own-artwork', 'later', 'select-many', 'wanted-add', 'phone-actions', 'search-people', 'share-links', 'sonic', 'music', 'multiserver', 'discover', 'artist-requests', 'together', 'keyboard-focus', 'subtitle-timing', 'downloads', 'optimized-versions', 'parental-controls', 'recap-translate', 'description-language', 'linked-servers', 'back-history', 'appletv-parity']
/** What every title shows at its top: a film, a show, an artist and one not here yet, with the keyboard and on a phone. */
const titleHeader = ['title-actions', 'play-menu', 'music', 'discover', 'back-history', 'keyboard-focus', 'phone-actions', 'appletv-parity']
/** Those that play a title in a way of their own ("Play with…"). */
const playWays = ['play-menu', 'playback-stuck', 'player-waits', 'subtitles-ahead']
const library = ['library', 'streaming', 'select-many', 'memory', 'collections', 'scores', 'genres', 'move-library', 'import-media', 'organize', 'radio', 'shares', 'keyboard-focus', 'queue', 'search-filters', 'smoke', 'minimized-video']
const libraries = ['smoke', 'library-icons', 'library-indexers', 'linked-servers', 'streaming', 'shares', 'import-media', 'move-library', 'first-launch', 'plex-sync', 'server-app-jobs', 'radio', 'collections']
const downloads = ['downloads', 'downloads-fix', 'downloads-keys', 'downloads-organize', 'downloads-queue', 'download-plan', 'download-rules', 'torrent-client', 'torrent-drop', 'grab', 'remove-completed', 'release-to-library', 'wanted-episodes', 'indexer-sharing', 'streaming', 'smoke', 'assistant-admin', 'subtitles']
const wanted = ['wanted-add', 'wanted-episodes', 'grab', 'release-to-library', 'select-many', 'arr-import', 'requests', 'artist-requests', 'smoke', 'calendar']
const indexers = ['indexer-catalog', 'indexer-media', 'indexer-sharing', 'library-indexers', 'grab', 'release-to-library', 'wanted-episodes', 'streaming', 'smoke', 'server-settings']
const discover = ['discover', 'discover-server-key', 'because-you-watched', 'calendar', 'requests', 'artist-requests', 'hubs-profiles', 'search-filters', 'music', 'wanted-add', 'assistant-answers', 'no-tracking']
const matching = ['matches', 'matching', 'ai-matches', 'lossless-covers', 'own-artwork', 'edit-metadata', 'one-of-each', 'smoke', 'import-media', 'search-people', 'scores', 'recent-ui', 'description-language', 'discover-server-key', 'new-titles', 'collections', 'no-tracking']
const notify = ['notification-channels', 'new-titles', 'server-channels', 'whatsapp', 'notifications', 'download-rules']
const assistant = ['assistant', 'assistant-admin', 'assistant-answers', 'recap-translate', 'models', 'local-models', 'ai-matches', 'matching', 'voice']
const home = ['home', 'recent-ui', 'server-warnings', 'keyboard-focus', 'back-history', 'smoke', 'multiserver', 'hubs-profiles', 'sidebar', 'phone-shell', 'server-down', 'server-off', 'playlists', 'later', 'appletv-parity']
const connections = ['plex-sync', 'plex-import', 'plex-rescan', 'arr-import', 'music-imports', 'server-settings']
const sync = ['user-sync', 'watch-history', 'home', 'title-actions', 'later', 'multiserver', 'profiles', 'remember', 'history']
const people = ['users-roles', 'profiles', 'hubs-profiles', 'parental-controls', 'delete-account', 'activity-log', 'history', 'your-settings', 'smoke', 'first-launch', 'mcp-sign-in', 'sign-in-code', 'signout', 'downloads']
const agents = ['agents', 'mcp-sign-in', 'open-api', 'palette-catalog', 'remote']
const iphone = ['iphone-background', 'iphone-membrane', 'iphone-video-read-ahead']
const appletv = ['appletv', 'appletv-parity', 'appletv-read-ahead', 'appletv-steady']
const none = []
/** What a change to a shared part can break, on every page: setup and the libraries, the keyboard and the TV mode, a phone's width, every settings page, signing in. */
export const GUARDS = ['smoke', 'keyboard-focus', 'phone-shell', 'settings-nav', 'signout']
const account = [...GUARDS, 'profiles', 'multiserver', 'sign-in-code', 'server-off', 'server-down', 'user-sync']
const artwork = ['recent-ui', 'radio', 'now-playing', 'your-settings', 'smoke', 'player']
/** The scripts that measure a color of the page itself (not of an artwork). None measures corners. */
export const LOOKS = ['desktop-updates', 'splash']
/** Lines a shared file may reach before it counts as used everywhere. */
const MANY = 4

/** Path (`*`: anything, folders too) → the scripts that walk it. All the lines that match count, except for a server file with a line of its own: that one alone (its folder's is for the others). */
export const AREAS = {
  // Nothing an e2e script of the web UI would see.
  'docs/*': none, 'openspec/*': none, 'assets/*': none, 'integrations/*': none, 'packaging/*': none, 'docker/*': none, '.claude/*': none, '.impeccable/*': none, 'scripts/*': none, '.github/*': none, '.config/*': none,
  '*.md': none, 'LICENSE': none, 'NOTICE': none, '.gitignore': none, '.editorconfig': none, 'forklift.json': none,
  'apps/site/*': none, 'apps/desktop/*': none, 'apps/server-app/*': none, 'apps/tizen/*': none, 'apps/webos/*': none, 'apps/xbox/*': none, 'apps/raycast/*': none,
  'apps/android/*': ['android'], 'apps/ios/*': iphone, 'apps/appletv/*': appletv,
  'crates/lithium-server/tests/*': none, 'packages/*.test.ts': none, 'apps/web/*.test.ts': none, 'apps/web/tests/*.test.tsx': none, 'apps/web/.gitignore': none, 'apps/web/src/env.d.ts': none, 'apps/web/tests/e2e/coverage.ts': none, 'apps/web/tests/e2e/lib/durations.json': none,
  // Generated from the server, which chooses the scripts itself; lithium-ci checks they match it.
  'packages/api-client/openapi.json': none, 'packages/api-client/src/schema.d.ts': none,

  // Pages
  'apps/web/src/pages/about.tsx': ['about', 'desktop-updates', 'server-update', 'share', 'sponsor', 'feedback'],
  'apps/web/src/pages/calendar.tsx': ['calendar', 'phone-shell', 'sidebar', 'hubs-profiles'],
  'apps/web/src/pages/collections/*': ['collections', 'matching'],
  'apps/web/src/pages/connect-agent.tsx': ['mcp-sign-in'],
  'apps/web/src/pages/connect.tsx': ['sign-in-code', 'multiserver', 'profiles', 'server-off', 'user-sync', 'appmode', 'filemode', 'signout', 'phone-apps', 'local-network', 'home-address'],
  'apps/web/src/pages/discover*': discover,
  'apps/web/src/pages/home/*': home,
  'apps/web/src/pages/index.tsx': home,
  'apps/web/src/pages/items/*': ['back-history', 'palette', 'title-actions', 'share-links'],
  'apps/web/src/pages/join/*': ['users-roles'],
  'apps/web/src/pages/libraries/*': library,
  'apps/web/src/pages/music.tsx': ['hubs-profiles', 'now-playing', 'now-playing-gestures', 'phone-shell', 'phone-page-stack'],
  'apps/web/src/pages/offline.tsx': ['offline', 'playback-offline'],
  'apps/web/src/pages/people/*': ['search-people', 'share-links'],
  'apps/web/src/pages/playlists/*': ['playlists', 'later', 'plex-sync', 'phone-actions', 'sidebar', 'open-api', 'keyboard-focus', 'assistant', 'collections'],
  'apps/web/src/pages/profiles.tsx': ['hubs-profiles', 'profiles', 'first-launch', 'because-you-watched'],
  'apps/web/src/pages/requests.tsx': ['requests', 'artist-requests'],
  'apps/web/src/pages/search.tsx': ['search-people', 'search-filters', 'select-many', 'phone-page-stack', 'streaming', 'multiserver', 'agents', 'server-off', 'palette'],
  'apps/web/src/pages/setup.tsx': ['first-launch', 'setup-skip', 'smoke', 'languages', 'backups'],
  'apps/web/src/pages/title/*': [...title, 'streaming'],
  'apps/web/src/pages/tray.tsx': ['tray-player', 'splash'],
  'apps/web/src/pages/video.tsx': ['hubs-profiles', 'back-history', 'phone-shell'],
  'apps/web/src/pages/voice.tsx': ['voice'],
  'apps/web/src/pages/you.tsx': ['hubs-profiles', 'phone-shell', 'phone-settings'],
  'apps/web/src/pages/server/index.tsx': ['overview', 'phone-settings', 'settings-nav'],
  'apps/web/src/pages/server/[[]key]/index.tsx': ['overview', 'history', 'phone-settings', 'server-update', 'player-waits'],
  'apps/web/src/pages/server/[[]key]/requests.tsx': ['requests', 'artist-requests'],
  'apps/web/src/pages/server/[[]key]/libraries.tsx': libraries,
  'apps/web/src/pages/server/[[]key]/logs.tsx': ['logs', 'player-waits'],
  'apps/web/src/pages/server/[[]key]/downloads.tsx': downloads,
  'apps/web/src/pages/server/[[]key]/ai-matches.tsx': ['ai-matches', 'matching'],
  'apps/web/src/pages/server/[[]key]/matches.tsx': ['matches', 'matching', 'models'],
  'apps/web/src/pages/server/[[]key]/jobs.tsx': ['jobs', 'genres', 'volume-leveling', 'optimized-versions'],
  'apps/web/src/pages/server/[[]key]/users.tsx': people,
  'apps/web/src/pages/server/[[]key]/activity-log.tsx': ['activity-log'],
  'apps/web/src/pages/server/[[]key]/people/*': ['history'],
  'apps/web/src/pages/server/[[]key]/wanted/*': wanted,
  'apps/web/src/pages/server/[[]key]/settings/*': ['server-settings', 'settings-nav', 'phone-settings'],
  'apps/web/src/pages/server/[[]key]/settings/backups.tsx': ['backups'],
  'apps/web/src/pages/server/[[]key]/settings/server.tsx': ['usage-count', 'server-warnings', 'configuration', 'downloads', 'smoke'],
  'apps/web/src/pages/server/[[]key]/settings/email.tsx': ['server-channels'],
  'apps/web/src/pages/server/[[]key]/settings/shares.tsx': ['shares'],
  'apps/web/src/pages/server/[[]key]/settings/models.tsx': assistant,
  'apps/web/src/pages/server/[[]key]/settings/metadata.tsx': ['scores', 'discover-server-key', 'smoke'],
  'apps/web/src/pages/server/[[]key]/settings/subtitles.tsx': ['subtitles'],
  'apps/web/src/pages/server/[[]key]/settings/connections.tsx': connections,
  'apps/web/src/pages/server/[[]key]/settings/downloads.tsx': ['download-rules', 'torrent-client', 'organize', 'wanted-episodes', 'smoke'],
  'apps/web/src/pages/server/[[]key]/settings/notifications.tsx': ['server-channels', 'whatsapp'],
  'apps/web/src/pages/server/[[]key]/settings/linked.tsx': ['linked-servers'],
  'apps/web/src/pages/server/[[]key]/settings/quality.tsx': ['release-to-library'],
  'apps/web/src/pages/server/[[]key]/settings/indexers.tsx': indexers,
  'apps/web/src/pages/server/[[]key]/settings/optimized.tsx': ['optimized-versions'],
  'apps/web/src/pages/settings/*': ['settings-nav', 'phone-settings', 'your-settings'],
  'apps/web/src/pages/settings/servers.tsx': ['multiserver', 'server-off', 'sign-in-code', 'signout', 'user-sync', 'home-address', 'linked-servers', 'local-network'],
  'apps/web/src/pages/settings/languages.tsx': ['languages', 'description-language', 'subtitles', 'keyboard-focus'],
  'apps/web/src/pages/settings/music-apps.tsx': ['music-apps', 'scrobbling'],
  'apps/web/src/pages/settings/assistant.tsx': ['assistant'],
  'apps/web/src/pages/settings/account.tsx': ['delete-account', 'profiles'],
  'apps/web/src/pages/settings/agents.tsx': agents,
  'apps/web/src/pages/settings/devices.tsx': ['cast', 'agents', 'desktop-updates', 'phone-apps', 'remote'],
  'apps/web/src/pages/settings/watch-history.tsx': ['watch-history', 'plex-import'],
  'apps/web/src/pages/settings/notifications.tsx': notify,
  'apps/web/src/pages/settings/playback.tsx': ['equalizer', 'equalizer-iphone', 'video-crossfade', 'volume-leveling', 'queue', 'remember', 'recent-ui', 'discord-presence', 'tray-player', 'instant-music'],
  'apps/web/src/pages/settings/appearance.tsx': ['haptics', 'scores', 'sidebar', 'recent-ui', 'appletv-parity'],
  'apps/web/src/pages/settings/sidebar.tsx': ['sidebar'],
  'apps/web/src/pages/settings/profiles.tsx': ['profiles', 'hubs-profiles'],
  'apps/web/src/pages/settings/voice.tsx': ['voice', 'dictation'],
  'apps/web/src/server-app/*': ['server-app-jobs'], 'apps/web/server-app.html': ['server-app-jobs'],

  // Parts the layouts show on every page: the scripts that use them, not all.
  'apps/web/src/components/CommandPalette.tsx': ['palette', 'palette-catalog', 'voice', 'feedback', 'keyboard-focus', 'search-filters'],
  'apps/web/src/components/AgentControl.tsx': agents,
  'apps/web/src/components/assistant/*': assistant,
  'apps/web/src/components/CastBar.tsx': ['cast', 'cast-speaker'], 'apps/web/src/components/CastButton.tsx': ['cast', 'cast-speaker'], 'apps/web/src/components/CastReceiver.tsx': ['cast', 'remote'], 'apps/web/src/components/CastRow.tsx': ['cast', 'cast-speaker'],
  'apps/web/src/components/Remote*.tsx': ['remote', 'cast', 'cast-speaker', 'agents'],
  'apps/web/src/components/DownloadDetails.tsx': downloads, 'apps/web/src/components/DownloadStats.tsx': downloads, 'apps/web/src/components/DownloadLeftovers.tsx': downloads,
  'apps/web/src/components/FeedbackDialog.tsx': ['feedback'],
  'apps/web/src/components/ShareDialog.tsx': ['share'], 'apps/web/src/components/SponsorDialog.tsx': ['sponsor', 'share'], 'apps/web/src/components/Confetti.tsx': ['sponsor'],
  'apps/web/src/components/ShareLinkDialog.tsx': ['share-links'],
  'apps/web/src/components/ShortcutsDialog.tsx': ['shortcuts'],
  'apps/web/src/components/ItemMenu.tsx': [...title, ...library, 'queue', 'home', 'playlists', 'recent-ui', 'downloads', 'offline', 'share-links', 'edit-metadata', 'matching'],
  'apps/web/src/components/SelectionBar.tsx': ['select-many', 'move-library', 'collections'],
  'apps/web/src/components/JobsPill.tsx': ['jobs', 'genres', 'import-media'], 'apps/web/src/components/JobsView.tsx': ['jobs', 'server-app-jobs', 'overview'],
  'apps/web/src/components/import/*': ['import-media'],
  // The title page's parts: the scripts that use each, not all those that open a title. The page itself (pages/title) keeps them all.
  'apps/web/src/components/title/TitleHeader.tsx': titleHeader, 'apps/web/src/components/title/ActionRow.tsx': [...titleHeader, 'playlists'], 'apps/web/src/components/Description.tsx': ['title-actions', 'description-language', 'discover'],
  'apps/web/src/components/title/SeasonList.tsx': ['title-actions', 'discover', 'wanted-add', 'wanted-episodes', 'one-of-each', 'back-history', 'multiserver'], 'apps/web/src/components/title/AlbumGrid.tsx': ['music', 'artist-requests', 'sonic', 'discover'], 'apps/web/src/components/title/SoundsLike.tsx': ['sonic', 'music'],
  'apps/web/src/components/title/EditMetadataDialog.tsx': ['edit-metadata', 'own-artwork'], 'apps/web/src/components/title/MetadataFields.tsx': ['edit-metadata', 'import-media'],
  'apps/web/src/components/collections/AddToCollectionDialog.tsx': ['collections'], 'apps/web/src/components/collections/PartOf.tsx': ['collections'],
  'apps/web/src/components/DownloadButton.tsx': ['downloads', 'title-actions', 'linked-servers'], 'apps/web/src/components/StreamButton.tsx': ['streaming'],
  // No script opens "Keep a copy" yet: the one about its libraries.
  'apps/web/src/components/KeepCopyDialog.tsx': ['streaming'],
  'apps/web/src/components/MonitorSwitch.tsx': ['wanted-add', 'title-actions', 'artist-requests', 'arr-import'], 'apps/web/src/components/NextAiring.tsx': ['discover', 'calendar', 'wanted-episodes'],
  'apps/web/src/components/NotHere.tsx': ['discover', 'artist-requests', 'calendar', 'requests', 'wanted-add', 'streaming', 'trailer'],
  'apps/web/src/components/PlayWithDialog.tsx': playWays, 'apps/web/src/lib/playMenu.ts': [...playWays, 'title-actions', 'multiserver', 'linked-servers', 'trailer', 'optimized-versions'],
  'apps/web/src/components/TrailerPlayer.tsx': ['trailer', 'discover', 'no-tracking'],
  'apps/web/src/components/Nearby*.tsx': ['nearby-prompt', 'sign-in-code', 'linked-servers'],
  'apps/web/src/components/LocalNetworkExplanation.tsx': ['local-network'],
  'apps/web/src/components/TorrentDrop.tsx': ['torrent-drop', 'torrent-client'],
  'apps/web/src/components/VoicePill.tsx': ['voice', 'dictation'],
  'apps/web/src/components/Together*.tsx': ['together'],
  'apps/web/src/components/ServerWarnings.tsx': ['server-warnings', 'home'],
  'apps/web/src/components/ServerDown.tsx': ['server-down', 'server-off'],
  'apps/web/src/components/SystemNotifications.tsx': ['notifications', 'new-titles', 'desktop-updates'],
  'apps/web/src/components/PageStack.tsx': ['phone-page-stack', 'phone-shell', 'phone-settings', 'phone-actions', 'back-history', 'hubs-profiles', 'now-playing'],
  'apps/web/src/components/TabBar.tsx': ['phone-shell', 'hubs-profiles', 'phone-page-stack', 'haptics'],
  'apps/web/src/components/MediaPlayer.tsx': playback, 'apps/web/src/components/QueuePlayer.tsx': playback, 'apps/web/src/components/QueuePanel.tsx': music, 'apps/web/src/components/QueueEntry.tsx': ['queue', 'queue-cover', 'remote'],
  // The folder holds the video player's parts and the music's. The scrubber is in both: the scripts that use it or walk where it shows, one of them on a video.
  'apps/web/src/components/player/Scrubber.tsx': ['now-playing', 'now-playing-gestures', 'spectrum-player', 'queue', 'radio', 'remote', 'cast', 'tray-player', 'player'], 'apps/web/src/components/player/MusicBar.tsx': [...music, 'remote', 'cast-speaker', 'radio'],
  // What the full player shows, each in a folder of its own: only its own script. What they share: one that uses each part.
  'apps/web/src/visualizers/covers/*': ['now-playing', 'now-playing-membrane', 'now-playing-transitions'], 'apps/web/src/visualizers/caged-logo/*': ['no-cover-player'], 'apps/web/src/visualizers/queue/*': ['queue-cover'], 'apps/web/src/visualizers/spectrum/*': ['spectrum-player'],
  'apps/web/src/visualizers/night-drive/*': ['night-drive'], 'apps/web/src/visualizers/waves/*': ['waves-player'], 'apps/web/src/visualizers/vinyl/*': ['vinyl-player'],
  'apps/web/src/visualizers/sdk.ts': visualizers, 'apps/web/src/visualizers/builtin.ts': ['queue-cover', 'spectrum-player', 'night-drive'], 'apps/web/src/visualizers/registry.ts': visualizers, 'apps/web/src/visualizers/options.ts': ['now-playing-membrane', 'no-cover-player', 'spectrum-player'], 'apps/web/src/visualizers/README.md': none, 'apps/web/src/lib/playerLogo.tsx': ['no-cover-player', 'vinyl-player', 'server-settings'],
  'apps/web/src/lib/turntable.ts': ['vinyl-player'], 'apps/web/src/lib/platter*.ts': ['vinyl-player'], 'apps/web/src/hooks/useTrackGlide.ts': ['spectrum-player', 'now-playing'],
  'apps/web/src/components/player/NowPlaying.tsx': nowPlaying, 'apps/web/src/hooks/useHearing.ts': ['spectrum-player', 'waves-player'], 'apps/web/src/components/player/LyricsPanel.tsx': ['now-playing', 'now-playing-gestures', 'music'],
  'apps/web/src/components/player/Controls.tsx': [...video, 'trailer', 'remote'], 'apps/web/src/components/player/EpisodeList.tsx': video, 'apps/web/src/components/player/PauseOverlay.tsx': video, 'apps/web/src/components/player/PostPlay.tsx': video, 'apps/web/src/components/player/SettingsPanel.tsx': video, 'apps/web/src/components/player/Skip*.tsx': video, 'apps/web/src/components/player/StreamInfo.tsx': video, 'apps/web/src/components/player/UpNext.tsx': video, 'apps/web/src/components/player/useCountdown.ts': video, 'apps/web/src/components/player/types.ts': playback,
  'apps/web/src/components/settings/PlayerLogoSection.tsx': ['no-cover-player', 'server-settings'], 'apps/web/src/assets/no-cover/*': ['no-cover-player'],
  'apps/web/src/components/playlists/*': ['playlists', 'later', 'sidebar', 'home', 'select-many', 'phone-actions'],
  'apps/web/src/components/radio/*': ['radio', 'sonic'],
  'apps/web/src/components/settings/SidebarDialog.tsx': ['sidebar', 'settings-nav'],

  // What the player and the layouts are made of, one feature each.
  'apps/web/src/lib/fader.ts': ['video-crossfade', 'instant-music', 'queue'], 'apps/web/src/lib/crossfade.ts': ['video-crossfade', 'instant-music', 'queue'],
  'apps/web/src/lib/equalizer.ts': ['equalizer', 'equalizer-iphone', 'volume-leveling', 'now-playing-membrane', 'spectrum-player', 'music'],
  'apps/web/src/lib/songDrums.ts': ['no-cover-player', 'night-drive'], 'apps/web/src/lib/listenDrums.ts': ['no-cover-player', 'night-drive'], 'apps/web/src/lib/drumsWorker.ts': ['no-cover-player', 'night-drive'],
  'apps/web/src/lib/membrane.ts': ['now-playing-membrane', 'iphone-membrane', 'spectrum-player', 'waves-player', 'now-playing'],
  'apps/web/src/lib/coverAnimation.ts': ['no-cover-player', 'queue-cover', 'spectrum-player', 'night-drive', 'waves-player', 'vinyl-player', 'now-playing'],
  'apps/web/src/lib/readAhead.ts': ['playback-direct', 'playback-converted', 'playback-audio', 'playback-stuck', 'iphone-video-read-ahead'],
  'apps/web/src/lib/nativeAudio.ts': ['iphone-music', 'car', 'now-playing', 'iphone-background', 'iphone-membrane'],
  'apps/web/src/lib/audioPool.ts': [...playback, 'playback-audio'],
  'apps/web/src/lib/car.ts': ['car'],
  'apps/web/src/lib/discordPresence.ts': ['discord-presence'],
  'apps/web/src/lib/haptics.ts': ['haptics'],
  'apps/web/src/lib/sleepTimer.ts': ['player', 'now-playing', 'queue'],
  'apps/web/src/lib/wake.ts': ['wake-pause'],
  'apps/web/src/lib/together.ts': ['together'],
  'apps/web/src/lib/remember.ts': ['remember', 'wake-pause'],
  'apps/web/src/lib/offline/*': ['offline', 'playback-offline', 'downloads'],
  'apps/web/src/lib/userSync.ts': sync,
  'apps/web/src/lib/agentControl.ts': agents, 'apps/web/src/lib/commandPalette.ts': ['palette', 'palette-catalog', 'voice', 'dictation'],
  'apps/web/src/lib/spatialNav.ts': ['keyboard-focus', 'settings-nav', 'sidebar', 'now-playing', 'smoke', 'player', 'palette', 'recent-ui'],

  'apps/web/src/lib/playlists.ts': ['playlists', 'later', 'sidebar', 'home', 'select-many', 'now-playing', 'queue', 'music', 'palette', 'multiserver', 'user-sync', 'phone-actions'],
  'apps/web/src/lib/queue.ts': playback, 'apps/web/src/lib/nowPlaying.ts': playback, 'apps/web/src/lib/mediaSession.ts': playback,
  'apps/web/src/lib/moveTitles.ts': ['move-library', 'select-many'], 'apps/web/src/components/MoveDialog.tsx': ['move-library', 'select-many'],
  'apps/web/src/lib/mediaImport.ts': ['import-media', 'torrent-drop'], 'apps/web/src/lib/importFiles.ts': ['import-media', 'torrent-drop'], 'apps/web/src/lib/uploadFetch.ts': ['import-media'],
  'apps/web/src/lib/libraryIcons.ts': ['library-icons', 'sidebar', 'hubs-profiles'], 'apps/web/src/lib/sidebar.ts': ['sidebar', 'home', 'later', 'hubs-profiles', 'playlists'],
  'apps/web/src/lib/nearby.ts': ['nearby-prompt', 'sign-in-code', 'linked-servers'], 'apps/web/src/lib/localNetwork.ts': ['local-network', 'phone-apps', 'sign-in-code'],
  'apps/web/src/lib/cast*.ts': ['cast', 'cast-speaker', 'remote'], 'apps/web/src/lib/remote.ts': ['remote', 'cast', 'agents'], 'apps/web/src/lib/controlling.ts': ['remote', 'cast', 'agents'],
  'apps/web/src/lib/*oice.ts': ['voice', 'dictation', 'languages'], 'apps/web/src/lib/assistant.ts': assistant, 'apps/web/src/lib/aiConsent.ts': assistant,
  'apps/web/src/lib/feedback.ts': ['feedback'], 'apps/web/src/lib/sponsor.ts': ['sponsor', 'share'], 'apps/web/src/lib/shareLithium.ts': ['share'], 'apps/web/src/lib/shortcuts.ts': ['shortcuts', 'palette'],
  'apps/web/src/lib/notifications.ts': ['notifications', 'new-titles'], 'apps/web/src/lib/homeAddress.ts': ['home-address', 'phone-apps', 'multiserver'], 'apps/web/src/lib/requests.ts': ['requests', 'artist-requests', 'discover', 'calendar', 'hubs-profiles'],
  'apps/web/src/lib/discover/*': discover, 'apps/web/src/lib/desktop*': ['desktop-updates', 'nearby-prompt', 'tray-player', 'discord-presence'], 'apps/web/src/lib/playerKeys.ts': playback,
  'apps/web/src/components/MediaInfoDialog.tsx': ['media-info', 'title-actions'], 'apps/web/src/components/CopyToServerDialog.tsx': ['linked-servers', 'downloads', 'multiserver'],
  // On every page: these walk what it does, and any other script would only pass by it.
  'apps/web/src/components/AppNav.tsx': ['sidebar', 'library-icons', 'genres', 'hubs-profiles', 'multiserver', 'server-down', 'server-off', 'keyboard-focus', 'playlists', 'later', 'settings-nav', 'about', 'share', 'sponsor', 'feedback', 'requests', 'home', 'smoke', 'shortcuts', 'phone-shell', 'palette', 'splash'],
  'apps/web/src/components/SideNav.tsx': ['settings-nav', 'phone-settings', 'sidebar', 'server-settings', 'your-settings', 'keyboard-focus'],

  // Used everywhere: the guards, and the scripts about the thing itself.
  'apps/web/src/main.tsx': GUARDS, 'apps/web/src/router.tsx': [...GUARDS, 'back-history', 'phone-page-stack'], 'apps/web/src/styles.css': [...GUARDS, ...LOOKS], 'apps/web/src/layouts/*': [...GUARDS, 'back-history', 'phone-page-stack', 'now-playing', 'splash'],
  'apps/web/src/lib/image.tsx': [...GUARDS, 'thumbhash'],
  'apps/web/src/components/ui/*': GUARDS, 'apps/web/src/components/ui/sonner.tsx': ['notifications', 'desktop-updates', 'feedback'], 'apps/web/src/components/ServerLayout.tsx': ['overview', 'server-settings'],
  'apps/web/index.html': [...GUARDS, 'splash'], 'apps/web/public/*': ['splash', 'smoke'], 'apps/web/src/assets/*': ['splash', 'smoke'],
  'apps/web/package.json': GUARDS, 'apps/web/tsconfig.json': GUARDS, 'apps/web/vite.config.ts': GUARDS, 'apps/web/tsconfig.tsbuildinfo': none,
  'package.json': GUARDS, 'pnpm-lock.yaml': GUARDS, 'pnpm-workspace.yaml': GUARDS, 'patches/react-native-tvos.patch': appletv,
  'packages/*/package.json': GUARDS, 'packages/*/tsconfig.json': GUARDS, 'packages/tokens/src/*': [...GUARDS, ...artwork], 'packages/api-client/src/index.ts': GUARDS,
  'apps/web/src/lib/session.ts': account, 'apps/web/src/lib/sessionMap.ts': account, 'apps/web/src/lib/servers.ts': account, 'apps/web/src/lib/guard.ts': account, 'apps/web/src/lib/connection.ts': account, 'apps/web/src/lib/reachability.ts': account, 'apps/web/src/pages/login.tsx': account,
  'apps/web/src/lib/back.ts': ['back-history', 'phone-page-stack', 'keyboard-focus'], 'apps/web/src/lib/pageStack.ts': ['phone-page-stack', 'back-history'], 'apps/web/src/lib/focus*.ts': ['keyboard-focus', 'back-history'],
  'apps/web/src/lib/artworkColors.ts': artwork, 'apps/web/src/hooks/useArtworkTheme.ts': artwork, 'apps/web/src/hooks/useFocusArtwork.ts': artwork,
  'apps/web/src/lib/ratingPrefs.ts': ['scores', 'your-settings'], 'apps/web/src/lib/selection.ts': ['select-many', 'move-library', 'grab'], 'apps/web/src/lib/longPress.ts': ['phone-actions', 'select-many', 'haptics'],
  'apps/web/src/lib/watchState.ts': ['title-actions', 'user-sync', 'home', 'multiserver', 'history'], 'apps/web/src/lib/monitoring.ts': wanted, 'apps/web/src/lib/sources.ts': playback, 'apps/web/src/lib/stream.ts': playback, 'apps/web/src/lib/nativePlayer.ts': playback,
  'apps/web/src/components/title/TrackList.tsx': [...music, 'select-many', 'search-filters'], 'apps/web/src/hooks/useScrollMemory.ts': ['back-history', 'phone-page-stack', 'remember'],
  // How the scripts are run, by all of them. Which ones are picked changes nothing in what they do.
  'apps/web/tests/e2e/run.mjs': GUARDS, 'apps/web/tests/e2e/fixture.mjs': GUARDS, 'apps/web/tests/e2e/lib/parallel.mjs': GUARDS, 'apps/web/tests/e2e/lib/pages.mjs': GUARDS,
  'apps/web/tests/e2e/lib/areas.mjs': none, 'apps/web/tests/e2e/lib/select.mjs': none, 'apps/web/tests/e2e/lib/passed.mjs': none,

  // The code shared with the Apple TV. index.ts only lists the others: a name gone from it fails the typecheck.
  'packages/core/src/index.ts': none,
  'packages/core/src/thumbhash.ts': ['thumbhash', 'smoke', 'appletv-parity'], 'packages/core/src/car.ts': ['car'], 'packages/core/src/channels.ts': notify, 'packages/core/src/equalizer.ts': ['equalizer', 'equalizer-iphone', 'appletv'], 'packages/core/src/feedback.ts': ['feedback'],
  'packages/core/src/commands/*': ['palette', 'palette-catalog', 'agents', 'voice', 'mcp-sign-in'], 'packages/core/src/assistant.ts': assistant, 'packages/core/src/discover/*': [...discover, 'appletv-parity'],
  'packages/core/src/membrane.ts': ['now-playing-membrane', 'iphone-membrane'], 'packages/core/src/noCover.ts': ['no-cover-player', 'queue-cover', 'spectrum-player', 'night-drive', 'waves-player', 'vinyl-player'], 'packages/core/src/vinyl.ts': ['vinyl-player'], 'packages/core/src/trackGlide.ts': ['spectrum-player', 'now-playing'], 'packages/core/src/drive.ts': ['night-drive'], 'packages/core/src/spectrum.ts': ['spectrum-player', 'waves-player', 'iphone-membrane'], 'packages/core/src/waves.ts': ['waves-player'], 'packages/core/src/albumColor.ts': ['waves-player', 'vinyl-player'], 'packages/core/src/beat.ts': ['no-cover-player', 'night-drive'], 'packages/core/src/drums.ts': ['no-cover-player', 'night-drive'], 'packages/core/src/drumsNet.ts': ['no-cover-player'], 'packages/core/src/parental.ts': ['parental-controls', 'profiles'], 'packages/core/src/invite.ts': ['users-roles'],
  'packages/core/src/jumpBar.ts': ['library'], 'packages/core/src/librarySort.ts': ['library', 'scores'], 'packages/core/src/leveling.ts': ['volume-leveling'], 'packages/core/src/playlists.ts': ['playlists', 'later', 'appletv-parity'],
  'packages/core/src/searchFilters.ts': ['search-filters'], 'packages/core/src/searchSections.ts': ['search-people', 'search-filters'], 'packages/core/src/serverAbout.ts': ['overview', 'server-update'], 'packages/core/src/setup.ts': ['first-launch', 'setup-skip'],
  'packages/core/src/share.ts': ['share', 'share-links'], 'packages/core/src/sidebar.ts': ['sidebar', 'later'], 'packages/core/src/sonic.ts': ['sonic'], 'packages/core/src/sponsor.ts': ['sponsor', 'about'], 'packages/core/src/subtitleTiming.ts': ['subtitle-timing'],
  'packages/core/src/together.ts': ['together'], 'packages/core/src/tracking.ts': ['watch-history'], 'packages/core/src/voice*.ts': ['voice', 'languages'], 'packages/core/src/waits.ts': ['player-waits', 'appletv-steady'], 'packages/core/src/wanted.ts': wanted,
  'packages/core/src/playMenu.ts': ['play-menu', 'optimized-versions', 'multiserver'], 'packages/core/src/mediaInfo.ts': ['media-info'], 'packages/core/src/homeAddress.ts': ['home-address', 'phone-apps'], 'packages/core/src/homeSections.ts': home, 'packages/core/src/home.ts': home,
  'packages/core/src/player.ts': playback, 'packages/core/src/playback.ts': playback, 'packages/core/src/playerTime.ts': streams, 'packages/core/src/readAhead.ts': streams, 'packages/core/src/recovery.ts': streams, 'packages/core/src/stream.ts': playback, 'packages/core/src/queue.ts': playback, 'packages/core/src/tracks.ts': playback,

  'packages/core/src/address.ts': account, 'packages/core/src/api.ts': account, 'packages/core/src/format.ts': GUARDS, 'packages/core/src/settings.ts': GUARDS, 'packages/core/src/titles.ts': title, 'packages/core/src/titlePage.ts': title,
  'packages/core/src/avatar.ts': ['profiles', 'hubs-profiles'], 'packages/core/src/languages.ts': ['languages', 'description-language', 'subtitles'], 'packages/core/src/linkedCopies.ts': ['linked-servers', 'multiserver'],
  'packages/core/src/mediaLinks.ts': ['share-links', 'search-people'], 'packages/core/src/notifications.ts': notify, 'packages/core/src/syncResult.ts': connections,

  // The server
  'Cargo.toml': GUARDS, 'Cargo.lock': GUARDS, 'rust-toolchain.toml': GUARDS, '.cargo/*': GUARDS, 'crates/lithium-server/Cargo.toml': GUARDS, 'crates/lithium-server/build.rs': GUARDS,
  'crates/lithium-server/ffmpeg.sha256': streams, 'crates/lithium-server/llama.sha256': ['local-models'], 'crates/lithium-server/migrations/*': [...GUARDS, 'backups'],
  ...server({
    'lib.rs': GUARDS, 'main.rs': [...GUARDS, 'configuration'], 'db.rs': [...GUARDS, 'backups'], 'error.rs': GUARDS, 'events.rs': GUARDS, 'ui.rs': GUARDS, 'config.rs': [...GUARDS, 'configuration'], 'identity.rs': account, 'auth.rs': [...account, 'users-roles', 'agents'],
    'api/mod.rs': [...GUARDS, 'open-api'], 'api/session.rs': account, 'api/me.rs': [...account, 'your-settings'], 'api/health.rs': ['server-down', 'overview', 'multiserver'], 'api/system.rs': ['overview', 'server-update'], 'api/settings.rs': ['server-settings', 'settings-nav'], 'api/server_settings.rs': ['server-settings', 'settings-nav', 'usage-count'], 'acquire/mod.rs': [...wanted, ...downloads],
    'acquire/access.rs': [...indexers, 'agents'], 'acquire/artists.rs': ['artist-requests', 'wanted-add'], 'acquire/availability.rs': wanted, 'acquire/budget.rs': indexers, 'acquire/cardigann*': indexers, 'acquire/catalog.rs': indexers, 'acquire/confidence.rs': ['release-to-library', 'grab', 'wanted-episodes'],
    'acquire/decide.rs': ['release-to-library', 'grab', 'wanted-episodes', 'streaming'], 'acquire/import.rs': [...downloads, 'organize', 'plex-rescan', 'new-titles'], 'acquire/indexer.rs': indexers, 'acquire/monitor.rs': wanted, 'acquire/naming.rs': ['organize', 'release-to-library', 'import-media'],
    'acquire/ports.rs': ['torrent-client', 'streaming'], 'acquire/quality.rs': ['release-to-library', 'grab'], 'acquire/release.rs': [...wanted, 'streaming', 'one-of-each'], 'acquire/stream_cache.rs': ['streaming', 'torrent-client'], 'acquire/streaming.rs': ['streaming', 'torrent-client'], 'acquire/torrents.rs': downloads,
    'ai.rs': assistant, 'local_ai.rs': ['local-models', 'models'], 'analysis.rs': ['skip-intro', 'volume-leveling', 'sonic', 'subtitle-timing'], 'audit.rs': ['activity-log'], 'backup/*': ['backups'], 'connections/*': [...connections, 'playlists'],
    'dlna.rs': ['cast-speaker'], 'discovery.rs': ['sign-in-code', 'linked-servers', 'server-warnings'], 'jellyfin/*': ['music-apps'], 'subsonic/*': ['music-apps'], 'music_api/*': ['music-apps', 'scrobbling'],
    'library/*': [...library, ...matching, 'new-titles', 'shares', 'media-info', 'playlists'], 'library/genres.rs': ['genres', 'equalizer', 'library'], 'library/lyrics.rs': ['now-playing', 'music'], 'library/organize.rs': ['organize', 'release-to-library'], 'library/upload.rs': ['import-media'], 'library/pictures.rs': ['thumbhash', 'own-artwork', 'library', 'smoke'], 'library/move_title.rs': ['move-library'],
    'linked*': ['linked-servers', 'user-sync', 'downloads', 'overview', 'playlists'], 'logbuffer.rs': ['logs', 'player-waits'], 'logfiles.rs': ['logs', 'feedback', 'player-waits'], 'loudness.rs': ['volume-leveling'], 'markers.rs': ['skip-intro', 'player'],
    'mcp.rs': agents, 'oauth.rs': ['mcp-sign-in', 'agents'], 'metadata/*': [...matching, 'calendar', 'discover', 'artist-requests', 'wanted-add', 'scrobbling', 'search-filters', 'genres'], 'metadata/omdb.rs': ['scores'], 'metadata/ratings.rs': ['scores', 'your-settings', 'library'], 'metadata/translations.rs': ['description-language'],
    'notify/*': notify, 'optimized.rs': ['optimized-versions', 'play-menu'], 'parental.rs': ['parental-controls', 'profiles', 'title-actions', 'smoke'], 'playback/*': streams, 'playback/offline.rs': ['offline', 'playback-offline', 'downloads'], 'public_name.rs': ['server-warnings', 'configuration', 'smoke'], 'radio/*': ['radio', 'sonic'],
    'remote.rs': ['linked-servers', 'home-address', 'sign-in-code'], 'scrobble/*': ['scrobbling'], 'share/*': ['shares', 'smoke'], 'sonic.rs': ['sonic', 'radio'], 'subtitles/*': ['subtitles', 'subtitles-ahead', 'subtitle-timing', 'recap-translate', 'player'], 'sync.rs': sync, 'together.rs': ['together'], 'tracking/*': ['watch-history'], 'trailers.rs': ['trailer', 'discover'], 'usage.rs': ['usage-count', 'no-tracking'], 'zip.rs': ['downloads', 'backups', 'server-update'],
    'tools.rs': [...playback, 'configuration'], 'jobs.rs': ['jobs', 'genres', 'server-app-jobs', 'overview', 'volume-leveling', 'optimized-versions'],
    'api/activity.rs': ['overview', 'history'], 'api/activity_log.rs': ['activity-log'], 'api/apps.rs': ['cast', 'remote', 'agents', 'your-settings'], 'api/artwork.rs': ['edit-metadata', 'own-artwork', 'smoke', 'lossless-covers'], 'api/assistant*': assistant, 'api/avatars.rs': ['your-settings', 'users-roles'], 'api/backups.rs': ['backups', 'setup-skip'], 'api/calendar.rs': ['calendar'],
    'api/cast*': ['cast', 'cast-speaker', 'remote'], 'api/collections.rs': ['collections', 'matching'], 'api/connections.rs': connections, 'api/my_plex.rs': ['plex-import'], 'api/diagnostics.rs': ['feedback', 'player-waits'], 'api/downloads.rs': downloads, 'api/edits.rs': ['edit-metadata'], 'api/equalizer.rs': ['equalizer', 'equalizer-iphone'], 'api/federation.rs': ['linked-servers', 'user-sync'], 'api/linked*': ['linked-servers', 'user-sync', 'downloads'], 'api/links.rs': ['sign-in-code', 'share-links'],
    'api/files.rs': ['media-info', 'title-actions', 'downloads-organize'], 'api/filesystem.rs': ['smoke', 'first-launch', 'organize'], 'api/home.rs': home, 'api/hooks.rs': ['plex-rescan', 'server-settings', 'arr-import'], 'api/imports.rs': ['import-media'], 'api/indexers.rs': indexers, 'api/invites.rs': ['users-roles', 'first-launch'], 'api/libraries.rs': [...libraries, ...library], 'api/logs.rs': ['logs'], 'api/manager.rs': ['server-app-jobs'], 'api/matches.rs': matching, 'api/media_downloads.rs': ['downloads', 'offline', 'linked-servers'], 'api/models.rs': assistant,
    'api/monitoring.rs': wanted, 'api/wanted.rs': wanted, 'api/requests.rs': ['requests', 'artist-requests', 'discover', 'hubs-profiles'], 'api/musicbrainz.rs': ['artist-requests', 'search-filters', 'no-tracking', 'wanted-add'], 'api/tmdb.rs': discover, 'api/notifications.rs': notify, 'api/offline.rs': ['offline', 'playback-offline'], 'api/optimized.rs': ['optimized-versions'], 'api/organize.rs': ['organize'], 'api/people.rs': ['search-people', 'share-links'], 'api/playback.rs': playback, 'api/stream*.rs': streams,
    'api/player_logo.rs': ['no-cover-player'], 'api/playlists.rs': ['playlists', 'later', 'plex-sync', 'sidebar', 'agents', 'open-api', 'select-many', 'assistant', 'music-imports'], 'api/profiles.rs': ['profiles', 'hubs-profiles', 'first-launch'], 'api/quality_profiles.rs': ['release-to-library', 'server-settings'], 'api/radio.rs': ['radio'], 'api/scores.rs': ['scores'], 'api/scrobblers.rs': ['scrobbling'], 'api/search.rs': ['search-people', 'search-filters', 'palette', 'voice', 'agents', 'multiserver'], 'api/server_about.rs': ['overview', 'about'], 'api/server_update.rs': ['server-update'], 'api/shares.rs': ['shares'], 'api/sidebar.rs': ['sidebar'], 'api/sonic.rs': ['sonic', 'radio'], 'api/stats.rs': ['overview', 'history', 'home'], 'api/subsonic.rs': ['music-apps'],
    'api/subtitle*': ['subtitles', 'subtitle-timing', 'subtitles-ahead', 'recap-translate'], 'api/sync.rs': sync, 'api/together.rs': ['together'], 'api/items.rs': [...home, ...title, ...library, 'smoke', 'remember', 'agents', 'palette', 'user-sync', 'multiserver', 'offline', 'now-playing', 'instant-music', 'genres'], 'media.rs': [...playback, 'media-info', 'library', 'subtitles', 'lossless-covers', 'torrent-client'],
    'api/tokens.rs': [...agents, 'your-settings'], 'api/tracking.rs': ['watch-history'], 'api/trailers.rs': ['trailer'], 'api/users.rs': people, 'api/warnings.rs': ['server-warnings', 'home'],
  }),
}

/** The server's own files, under src/. */
function server(files) {
  return Object.fromEntries(Object.entries(files).map(([path, scripts]) => [`crates/lithium-server/src/${path}`, scripts]))
}

/** `*` is anything, folders too; `[[]` is a plain bracket (page names have some); the rest is as written. */
const patterns = new Map()
export function matches(pattern, path) {
  if (!patterns.has(pattern)) patterns.set(pattern, toRegExp(pattern))
  return patterns.get(pattern).test(path)
}
function toRegExp(pattern) {
  const source = pattern.replaceAll('[[]', '[').split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')
  return new RegExp(`^${source}$`)
}

/** The scripts of the lines that match `path`, or null when none does. */
export function areaOf(path, areas = AREAS) {
  const found = Object.entries(areas).filter(([pattern]) => matches(pattern, path))
  const own = path.startsWith('crates/') ? found.filter(([pattern]) => !pattern.includes('*')) : []
  const lines = own.length ? own : found
  return lines.length ? [...new Set(lines.flatMap(([, scripts]) => scripts))] : null
}

/** Who imports each file of apps/web/src, packages/core and the server: Map of file → files, as repo paths. */
export function importers(repo) {
  return new Map([...webImporters(repo), ...coreImporters(repo), ...serverImporters(repo)])
}

const code = (repo, dir, ending) => readdirSync(join(repo, dir), { recursive: true }).filter((f) => ending.test(f) && !/\.test\.tsx?$/.test(f) && !f.includes('node_modules')).map((f) => ({ path: join(dir, f), text: readFileSync(join(repo, dir, f), 'utf8') }))

/** Those of packages/core: by the names they export, since the apps import from its index. */
function coreImporters(repo) {
  const src = 'packages/core/src'
  const core = code(repo, src, /\.ts$/)
  const apps = [...code(repo, 'apps/web/src', /\.tsx?$/), ...code(repo, 'apps/appletv/src', /\.tsx?$/)].map(({ path, text }) => ({
    // The Apple TV app has one line for all of it.
    path: path.startsWith('apps/appletv/') ? 'apps/appletv/src' : path,
    names: new Set([...text.matchAll(/(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]@lithium\/core['"]/g)].flatMap(([, list]) => list.split(',').map((name) => name.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]))),
    files: new Set([...text.matchAll(/['"]@lithium\/core\/src\/([^'"]+)['"]/g)].map(([, file]) => `${src}/${file}.ts`)),
  }))
  return core.filter(({ path }) => path !== `${src}/index.ts`).map(({ path, text }) => {
    const names = [...text.matchAll(/^export\s+(?:declare\s+)?(?:async\s+)?(?:const|let|function\*?|class|type|interface|enum)\s+(\w+)/gm)].map(([, name]) => name)
    const inside = core.filter((file) => file.path !== `${src}/index.ts` && [...file.text.matchAll(/from\s*['"](\.[^'"]+)['"]/g)].some(([, to]) => `${normalize(join(dirname(file.path), to))}.ts` === path))
    return [path, [...new Set([...apps.filter((app) => app.files.has(path) || names.some((name) => app.names.has(name))), ...inside].map((file) => file.path))]]
  })
}

/** Those of the server's modules. Not lib.rs, main.rs and api/mod.rs, which name every module: one that only they name is a new feature, and can't be placed. */
function serverImporters(repo) {
  const src = 'crates/lithium-server/src'
  // Only the paths each file names (`use …;`, `a::b`): the rest is long to search for every module.
  const files = code(repo, src, /\.rs$/).map(({ path, text }) => ({ path, text: [...new Set(text.match(/\buse\s[^;]+;|\b\w+(?:::\w+)+/g))].join('\n') }))
  const hubs = ['lib.rs', 'main.rs', 'api/mod.rs'].map((file) => join(src, file))
  return files.filter(({ path }) => !hubs.includes(path)).map(({ path }) => {
    const module = path.slice(src.length + 1).replace(/(\/mod)?\.rs$/, '').split('/')
    const name = module.at(-1)
    const above = module.slice(0, -1)
    // `crate::a::name`, `use crate::a::{b, name}`, and `use crate::{a::name}`.
    const full = new RegExp(`\\b${['crate', ...above].join('::')}::(?:\\{[^;]*?\\b)?${name}\\b${above.length ? `|\\b${[...above, name].join('::')}\\b` : ''}`)
    const near = new RegExp(`\\bsuper::(?:\\{[^;]*?\\b)?${name}\\b`)
    const parent = join(src, ...above, 'mod.rs')
    const folder = join(src, ...above)
    const used = new RegExp(`\\b${name}::`)
    return [path, files.filter((file) => file.path !== path && !hubs.includes(file.path) && file.text.includes(name) && (full.test(file.text) || (dirname(file.path) === folder && near.test(file.text)) || (file.path === parent && used.test(file.text)))).map((file) => file.path)]
  })
}

function webImporters(repo) {
  const src = 'apps/web/src'
  const files = readdirSync(join(repo, src), { recursive: true }).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)).map((f) => join(src, f))
  const known = new Set(files)
  const by = new Map()
  for (const file of files) {
    const text = readFileSync(join(repo, file), 'utf8')
    for (const [, to] of text.matchAll(/(?:from|import)\s*\(?\s*['"]((?:@\/|\.)[^'"]+)['"]/g)) {
      const path = to.startsWith('@/') ? join(src, to.slice(2)) : normalize(join(dirname(file), to))
      const found = [path, `${path}.ts`, `${path}.tsx`, `${path}/index.ts`, `${path}/index.tsx`].find((p) => known.has(p))
      // Files that aren't code (styles, images) have importers too.
      const target = found ?? path
      by.set(target, [...(by.get(target) ?? []), file])
    }
  }
  return by
}

/**
 * What `changed` (repo paths) needs: `{ all: why }` for every script, or `{ scripts: Map of script → why }`.
 * `scripts`: every script there is; `uses(script)`: the helpers (`lib/x.mjs`) it imports, also through
 * others; `before(file)`, `now(file)`: its text at the two ends of the change.
 */
export function affected(changed, { scripts, uses, importedBy, before = () => null, now = () => null, areas = AREAS }) {
  const picked = new Map()
  const pick = (names, why) => {
    for (const name of names) if (!picked.has(name)) picked.set(name, why)
  }
  /** The lines a file with none of its own reaches, through the files that import it: Map of file → scripts. Null: it can't be placed. */
  const lines = (file, found = new Map(), seen = new Set()) => {
    const area = areaOf(file, areas)
    if (area) return found.set(file, area)
    if (seen.has(file)) return found
    seen.add(file)
    const parents = importedBy.get(file)
    // The router imports every page: a page without a line is a new one.
    if (!parents?.length || file.startsWith('apps/web/src/pages/')) return null
    return parents.every((parent) => lines(parent, found, seen)) ? found : null
  }
  const through = (file) => {
    const found = lines(file)
    return found && (found.size > MANY ? GUARDS : [...found.values()].flat())
  }
  for (const file of changed) {
    const own = /^apps\/web\/tests\/e2e\/([^/]+)\.mjs$/.exec(file)?.[1]
    const [was, is] = /^(Cargo\.(toml|lock)|apps\/web\/tests\/e2e\/run\.mjs|apps\/web\/src\/.+\.(tsx|css)|crates\/.+\.rs)$/.test(file) ? [before(file), now(file)] : []
    if (was && is && file.startsWith('Cargo.') && onlyVersion(was, is)) continue
    // What it declares is a file of its own, in the list too.
    if (was && is && file.endsWith('.rs') && onlyDeclares(was, is)) continue
    const looks = was && is && file.startsWith('apps/web/src/') && onlyLooks(was, is)
    if (looks) {
      pick(looks === 'colors' ? LOOKS : none, `${file}: only its ${looks}`)
      continue
    }
    const entry = was && is && own === 'run' && changedEntries(was, is)
    const helper = /^apps\/web\/tests\/e2e\/(lib\/[^/]+\.mjs)$/.exec(file)?.[1]
    if (own && scripts.includes(own)) pick([own], 'the script itself')
    else if (entry) pick(entry.filter((name) => scripts.includes(name)), 'its line in run.mjs')
    // A script that was deleted.
    else if (own && own !== 'run' && own !== 'fixture') continue
    // A file of the web app that was deleted or moved: what imported it had to change too, or the build fails, and is in the list.
    else if (file.startsWith('apps/web/src/') && !areaOf(file, areas) && now(file) === null && before(file) !== null) continue
    // One most scripts use has its line.
    else if (helper && !areaOf(file, areas) && scripts.some((name) => uses(name).includes(helper))) pick(scripts.filter((name) => uses(name).includes(helper)), helper)
    else {
      const names = through(file)
      if (!names) return { all: file }
      pick(names, file)
    }
  }
  return { scripts: new Map([...picked].sort(([a], [b]) => a.localeCompare(b))) }
}

/** Whether Cargo's or a package's file (its texts before and after) only has another version of Lithium: what a release changes. */
export function onlyVersion(before, after) {
  const a = before.split('\n')
  const b = after.split('\n')
  const changed = a.flatMap((line, i) => (line === b[i] ? [] : [i]))
  const version = /^version = "[^"]+"$/
  // In a lock file, the package above the version is one of ours; in Cargo.toml it's the workspace's.
  const ours = (i) => (a.includes('[[package]]') ? /^name = "lithium-/.test(a[i - 1]) : true)
  return a.length === b.length && changed.length === 1 && changed.every((i) => version.test(a[i]) && version.test(b[i]) && ours(i))
}

/** Whether only plain `mod x;` lines were added or taken away in a Rust file. One under an attribute (`#[cfg(…)]`) is a real change. */
export function onlyDeclares(before, after) {
  const rest = (text) => {
    const lines = text.split('\n')
    return lines.filter((line, i) => !(/^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+\w+;$/.test(line) && !/^\s*#\[/.test(lines[i - 1] ?? ''))).join('\n')
  }
  return before !== after && rest(before) === rest(after)
}

const CORNERS = /\brounded(?:-(?:[trblse]{1,2}|tl|tr|bl|br))?-(?:none|xs|sm|md|lg|xl|[234]xl|full|\[[\d.]+(?:px|rem)\])(?![\w/-])|(?<=\b(?:border-radius|--radius(?:-\w+)?):)[^;{}]+(?=;)/g
// Not transparency, which hides, nor the colors that mean something (destructive, warning…).
const COLORS = /(?<=[\s"'`:](?:bg|text|border|ring|fill|stroke|from|via|to|outline|accent|caret|decoration)-)(?:background|foreground|surface(?:-raised)?|card|popover|primary|secondary|muted|accent|border|input|ring)(?:-foreground)?(?![\w-])|(?<=--(?!info|warning|danger|success|destructive)[\w-]+:\s*)#(?:[\da-f]{3}|[\da-f]{6})(?=;)/gi

/** What alone changed between two texts: the value of 'corners', or of 'colors' (and maybe corners); null when anything else did. A class added or taken away is something else. */
export function onlyLooks(before, after) {
  const corners = (text) => text.replace(CORNERS, '◜')
  const colors = (text) => corners(text).replace(COLORS, '◉')
  if (before === after) return null
  return corners(before) === corners(after) ? 'corners' : colors(before) === colors(after) ? 'colors' : null
}

/** run.mjs's own lines for each script (its entry of SCRIPTS), and the rest. */
function entries(text) {
  const start = text.indexOf('\nconst SCRIPTS = {\n')
  const end = text.indexOf('\n}\n', start)
  if (start < 0 || end < 0) return null
  const found = new Map()
  let name = null
  let above = ''
  for (const line of text.slice(start, end).split('\n').slice(2)) {
    const key = /^ {2}'?([\w-]+)'?:/.exec(line)?.[1]
    if (key) {
      name = key
      found.set(name, above + line)
      above = ''
    } else if (/^ {2}\/\//.test(line)) above += `${line}\n`
    else if (name) found.set(name, `${found.get(name)}\n${line}`)
  }
  return { found, rest: text.slice(0, start) + text.slice(end) }
}

/** The scripts whose entry in run.mjs changed, when nothing else in it did; null otherwise. */
export function changedEntries(before, after) {
  const [a, b] = [entries(before), entries(after)]
  if (!a || !b || a.rest !== b.rest) return null
  return [...new Set([...a.found.keys(), ...b.found.keys()])].filter((name) => a.found.get(name) !== b.found.get(name))
}
