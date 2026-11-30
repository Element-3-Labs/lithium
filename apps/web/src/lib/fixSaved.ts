import type { Schemas } from '@lithium/api-client'

/** Says where a fixed or confirmed match was kept: next to the media, or on this server only. */
export function fixSaved(detail: Pick<Schemas['ItemDetail'], 'match_saved_to'>): string {
  return detail.match_saved_to
    ? `Saved in ${detail.match_saved_to}, so it stays even if the library is added again.`
    : 'The folder can’t be written, so it’s kept on this server only.'
}
