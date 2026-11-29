/** The signed-in user's "Advanced" preference (stored on the server): reveals paths, ids and expert settings. */
export function useAdvanced() {
  const { user, updatePreferences } = useSession()
  return computed({
    get: () => user.value?.advanced ?? false,
    set: (advanced: boolean) => void updatePreferences({ advanced }),
  })
}
