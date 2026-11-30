/** `./pages/items/[id].tsx` → `/items/:id`; `index` files map to their folder (Nuxt's naming). */
export function routePath(file: string): string {
  const path = file
    .replace(/^\.\/pages/, '')
    .replace(/\.tsx$/, '')
    .replace(/\/index$/, '')
    .replace(/\[([^\]]+)\]/g, ':$1')
  return path || '/'
}
