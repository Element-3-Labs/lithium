<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'

useHead({ title: 'Home · Lithium' })
const api = useApi()
const { libraries, loaded } = useLibraries()
const { featured, feature } = useFocusArtwork()
const continueItems = ref<Schemas['Item'][]>([])
const shelves = ref<Record<number, Schemas['Item'][]>>({})

async function loadShelves(list: Schemas['Library'][]) {
  const missing = list.filter((library) => !shelves.value[library.id])
  const pages = await Promise.all(
    missing.map((library) => unwrap(api.GET('/api/v1/libraries/{id}/items', { params: { path: { id: library.id }, query: { limit: 18 } } }))),
  )
  shelves.value = { ...shelves.value, ...Object.fromEntries(missing.map((library, i) => [library.id, pages[i]!.items])) }
}
watch(libraries, loadShelves)

const loadContinue = async () => (continueItems.value = await unwrap(api.GET('/api/v1/me/continue')))
await settleWithin(Promise.all([loadContinue(), loadShelves(libraries.value)]))
</script>

<template>
  <div class="flex flex-col gap-14">
    <FocusBackdrop :item="featured" />
    <SetupBanner />

    <section v-if="continueItems.length" aria-labelledby="continue">
      <h2 id="continue" class="mb-6 text-2xl font-semibold tracking-tight">Continue watching</h2>
      <div class="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-8">
        <PosterTile v-for="item in continueItems.slice(0, 12)" :key="item.id" :item="item" @feature="feature" />
      </div>
    </section>

    <section v-for="library in libraries" :key="library.id" :aria-labelledby="`shelf-${library.id}`">
      <div class="mb-6 flex items-baseline justify-between gap-4">
        <h2 :id="`shelf-${library.id}`" class="text-2xl font-semibold tracking-tight">{{ library.name }}</h2>
        <NuxtLink :to="`/libraries/${library.id}`" class="text-sm text-muted-foreground hover:text-foreground">See all {{ library.stats.item_count.toLocaleString('en-US') }}</NuxtLink>
      </div>
      <div v-if="shelves[library.id]?.length" class="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-8">
        <PosterTile v-for="item in shelves[library.id]" :key="item.id" :item="item" @feature="feature" />
      </div>
      <p v-else-if="shelves[library.id]" class="text-muted-foreground">Nothing here yet. Lithium adds items as it finds them.</p>
      <div v-else class="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-6"><Skeleton v-for="n in 6" :key="n" class="aspect-[2/3] rounded-lg" /></div>
    </section>

    <div v-if="loaded && !libraries.length" class="rounded-xl bg-surface p-10">
      <h2 class="text-xl font-semibold">Nothing to watch yet</h2>
      <p class="mt-2 max-w-prose text-muted-foreground">Libraries you can see appear here. Ask the owner of this server to share one with you.</p>
    </div>
  </div>
</template>
