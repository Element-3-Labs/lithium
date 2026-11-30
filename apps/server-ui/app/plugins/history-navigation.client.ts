/**
 * Tells pages whether the current navigation comes from the browser's back or forward buttons:
 * then the history entry already changed when the router's guards run, so its position differs
 * from the page we were on.
 */
export default defineNuxtPlugin(() => {
  const popping = useHistoryNavigation()
  const position = () => (window.history.state as { position?: number } | null)?.position
  let current = position()
  const router = useRouter()
  router.beforeEach(() => {
    popping.value = position() !== current
  })
  router.afterEach(() => {
    current = position()
  })
})
