/** Remote and keyboard handling outside native TV platforms (none needed on TV). */
export function installKeys(_back: () => void): () => void {
  return () => {}
}
