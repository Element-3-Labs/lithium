<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'

const route = useRoute()
const api = useApi()
const person = ref<Schemas['Person'] | null>(null)
const notFound = ref(false)
useHead({ title: () => `${person.value?.name ?? 'Person'} · Lithium` })

const roleLabel = (role: Schemas['PersonRole']) =>
  role.role === 'actor' ? (role.character ? `as ${role.character}` : 'Actor') : { director: 'Director', writer: 'Writer', creator: 'Creator' }[role.role]
const groups = computed(() => {
  const credits = person.value?.credits ?? []
  return [
    { title: 'Movies', credits: credits.filter((c) => c.item.kind === 'movie') },
    { title: 'Shows', credits: credits.filter((c) => c.item.kind === 'show') },
  ].filter((g) => g.credits.length)
})

watch(
  () => route.params.id,
  async (id) => {
    notFound.value = false
    try {
      person.value = await unwrap(api.GET('/api/v1/people/{id}', { params: { path: { id: Number(id) } } }))
    } catch (e) {
      if ((e as ApiError).status === 404) notFound.value = true
      else throw e
    }
  },
  { immediate: true },
)
</script>

<template>
  <div v-if="notFound" class="rounded-xl bg-surface p-10">
    <h1 class="text-xl font-semibold">Nobody to show here</h1>
    <p class="mt-2 text-muted-foreground">This person isn’t in anything you can watch on this server.</p>
  </div>

  <article v-else-if="person" class="flex flex-col gap-12">
    <header class="flex flex-wrap items-center gap-8">
      <span class="relative grid size-40 flex-none place-items-center overflow-hidden rounded-full bg-surface-raised text-5xl font-semibold text-muted-foreground shadow-[0_24px_48px_-16px_rgb(0_0_0/0.7)]">
        <img v-if="person.photo_url" :src="`${person.photo_url}?width=320`" :alt="person.name" class="absolute inset-0 size-full object-cover" />
        <template v-else>{{ initial(person.name) }}</template>
      </span>
      <div>
        <h1 class="text-4xl font-semibold tracking-tight md:text-5xl">{{ person.name }}</h1>
        <p class="mt-3 text-muted-foreground">In {{ plural(person.credits.length, 'title') }} on this server</p>
      </div>
    </header>

    <section v-for="group in groups" :key="group.title" :aria-labelledby="`group-${group.title}`">
      <h2 :id="`group-${group.title}`" class="mb-6 text-2xl font-semibold tracking-tight">{{ group.title }}</h2>
      <div class="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-10">
        <div v-for="credit in group.credits" :key="credit.item.id" class="flex flex-col gap-1">
          <PosterTile :item="credit.item" />
          <p class="truncate text-sm text-muted-foreground">{{ credit.roles.map(roleLabel).join(' · ') }}</p>
        </div>
      </div>
    </section>
  </article>

  <div v-else class="flex items-center gap-8" aria-busy="true">
    <Skeleton class="size-40 rounded-full" />
    <Skeleton class="h-12 w-72" />
  </div>
</template>
