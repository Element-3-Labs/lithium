/** The desktop shell's commands; TVs have no desktop shell. */
export const isDesktop = false

export async function startServer(): Promise<string> {
  throw new Error('Only the desktop app can run the server.')
}

export async function openServerUi(_url: string): Promise<void> {}
