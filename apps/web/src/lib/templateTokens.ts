/**
 * The token being typed at `caret`: the text after the last `{` not closed yet, and where that `{`
 * is. Null when the caret isn't inside one.
 */
export function tokenAt(value: string, caret: number): { start: number; query: string } | null {
  const before = value.slice(0, caret)
  const start = before.lastIndexOf('{')
  if (start < 0 || before.slice(start).includes('}')) return null
  const query = before.slice(start + 1)
  return /^[\w.:]*$/.test(query) ? { start, query } : null
}

/** The tokens that fit what's typed: those starting with it first, then those containing it. */
export function matchingTokens(tokens: string[], query: string): string[] {
  const q = query.toLowerCase().replace(/:.*$/, '')
  return [...tokens.filter((t) => t.startsWith(q)), ...tokens.filter((t) => !t.startsWith(q) && t.includes(q))]
}
