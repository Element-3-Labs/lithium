/** The player's last progress save: a title page waits for it before reloading, so it shows Resume. */
export const saving: { current: Promise<unknown> } = { current: Promise.resolve() }
