## Why

- **The default episode naming doesn't match the owner's layout.** It puts every episode loose in a season folder Lithium chooses, under a long name. The owner wants each show laid out as `{show}/{season}/E{episode} {episode_title}`.
- **The token buttons don't say what they insert.** Under the naming fields in Settings → Downloads, a paragraph of syntax explanations stands in for that, and the owner finds it noise.

## What Changes

- **New default episode template:** `{show}/{season}/E{episode} {episode_title}`, which gives `Breaking Bad/01/E02 Cat's in the Bag.mkv`. Servers that saved their own template keep it.
- **Token tooltips:** each token button shows an example value (e.g. `{season}` → "01", and `{season:1}` → "1"). The example appears on hover and on keyboard or D-pad focus.
- **No explanation paragraph** under the naming fields in Settings → Downloads.

## Capabilities

### New Capabilities

### Modified Capabilities
- `media-import`: the default episode naming.

## Impact

- `acquire/torrents.rs` (default).
- `components/TemplateField.vue` (tooltips).
- `pages/settings/downloads.vue`.
