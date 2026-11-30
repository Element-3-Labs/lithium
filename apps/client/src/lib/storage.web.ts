/** Small persistent values (web and desktop): local storage of the app's own origin. */
export const storage = {
  get: async (key: string) => {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  },
  set: async (key: string, value: string) => {
    try {
      localStorage.setItem(key, value)
    } catch {
      // Private mode: the session lasts until the app closes.
    }
  },
  remove: async (key: string) => {
    try {
      localStorage.removeItem(key)
    } catch {
      // Nothing stored.
    }
  },
}
