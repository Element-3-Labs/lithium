<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { refDebounced } from '@vueuse/core'
import { Search } from '@lucide/vue'

const route = useRoute()
const api = useApi()
const id = computed(() => Number(route.params.id))
const library = ref<Schemas['Library'] | null>(null)
const items = ref<Schemas['Item'][]>([])
const total = ref(0)
const query = ref('')
const debounced = refDebounced(query, 250)
const loading = ref(true)
const notFound = ref(false)
const { featured, feature } = useFocusArtwork()
const PAGE = 120

useHead({ title: () => `${library.value?.name ?? 'Library'} · Lithium` })

async function load(append = false) {
  loading.value = true
  try {
    const page = await unwrap(
      api.GET('/api/v1/libraries/{id}/items', {
        params: { path: { id: id.value }, query: { q: debounced.value || undefined, limit: PAGE, offset: append ? items.value.length : 0 } },
      }),
    )
    items.value = append ? [...items.value, ...page.items] : page.items
    total.value = page.total
  } finally {
    loading.value = false
  }
}

watch(
  id,
  async () => {
    notFound.value = false
    try {
      library.value = await unwrap(api.GET('/api/v1/libraries/{id}', { params: { path: { id: id.value } } }))
      await load()
    } catch (e) {
      if ((e as ApiError).status === 404) notFound.value = true
      else throw e
    }
  },
  { immediate: true },
)
watch(debounced, () => load())
useEvents((event) => {
  if (event.type === 'metadata.updated' && event.data.library_id === id.value && !query.value) load()
})
</script>

<template>
  <div v-if="notFound" class="rounded-xl bg-surface p-10">
    <h1 class="text-xl font-semibold">This library isn’t available</h1>
    <p class="mt-2 text-muted-foreground">It may have been removed, or it isn’t shared with you.</p>
  </div>
  <div v-else class="flex flex-col gap-10">
    <FocusBackdrop :item="featured" />
    <header class="flex flex-wrap items-end justify-between gap-6">
      <div>
        <h1 class="text-3xl font-semibold tracking-tight">{{ library?.name }}</h1>
        <p class="mt-2 text-muted-foreground">{{ total.toLocaleString('en-US') }} {{ query ? 'found' : 'items' }}</p>
      </div>
      <label class="relative w-full max-w-sm">
        <span class="sr-only">Search {{ library?.name }}</span>
        <Search class="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input v-model="query" type="search" :placeholder="`Search ${library?.name ?? ''}`" class="h-11 pl-10" />
      </label>
    </header>

    <div class="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-10">
      <PosterTile v-for="item in items" :key="item.id" :item="item" @feature="feature" />
      <template v-if="loading && !items.length"><Skeleton v-for="n in 12" :key="n" class="aspect-[2/3] rounded-lg" /></template>
    </div>
    <p v-if="!loading && !items.length" class="text-muted-foreground">
      {{ query ? `Nothing in ${library?.name} matches “${query}”.` : 'Nothing here yet. Lithium adds items as it finds them.' }}
    </p>
    <Button v-if="items.length < total" variant="outline" size="lg" class="self-center" :disabled="loading" @click="load(true)">Show more</Button>
  </div>
</template>
