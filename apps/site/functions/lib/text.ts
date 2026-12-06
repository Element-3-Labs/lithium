// Control and format characters (incl. bidi overrides and zero-width) never reach a page or an email.
export const clean = (value: unknown): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim() : ''
