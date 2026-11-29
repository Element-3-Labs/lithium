<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'

/** Actors as a scrolling row of portraits, then who directed, wrote or created it. */
const props = defineProps<{ credits: Schemas['CreditEntry'][] }>()
const actors = computed(() => props.credits.filter((c) => c.role === 'actor'))
const crew = computed(() =>
  (['creator', 'director', 'writer'] as const)
    .map((role) => ({
      label: { creator: 'Created by', director: 'Directed by', writer: 'Written by' }[role],
      people: props.credits.filter((c) => c.role === role),
    }))
    .filter((group) => group.people.length),
)
</script>

<template>
  <section v-if="credits.length" aria-labelledby="cast" class="flex flex-col gap-6">
    <h2 id="cast" class="text-2xl font-semibold tracking-tight">Cast &amp; crew</h2>
    <dl v-if="crew.length" class="flex flex-wrap gap-x-8 gap-y-2">
      <div v-for="group in crew" :key="group.label" class="flex gap-2">
        <dt class="text-muted-foreground">{{ group.label }}</dt>
        <dd>
          <template v-for="(person, i) in group.people" :key="person.person_id">
            <NuxtLink :to="`/people/${person.person_id}`" class="hover:underline">{{ person.name }}</NuxtLink><template v-if="i < group.people.length - 1">, </template>
          </template>
        </dd>
      </div>
    </dl>
    <ul v-if="actors.length" class="-mx-2 flex gap-4 overflow-x-auto px-2 pb-3">
      <li v-for="actor in actors" :key="`${actor.person_id}-${actor.character}`" class="w-32 flex-none">
        <NuxtLink :to="`/people/${actor.person_id}`" class="group flex flex-col items-center gap-3 rounded-lg p-2 text-center">
          <span class="relative grid size-24 place-items-center overflow-hidden rounded-full bg-surface-raised text-2xl font-semibold text-muted-foreground transition-transform group-hover:scale-105">
            <img v-if="actor.photo_url" :src="`${actor.photo_url}?width=160`" alt="" class="absolute inset-0 size-full object-cover" loading="lazy" />
            <template v-else>{{ initial(actor.name) }}</template>
          </span>
          <span class="flex flex-col">
            <span class="line-clamp-2 text-sm font-medium">{{ actor.name }}</span>
            <span v-if="actor.character" class="line-clamp-2 text-xs text-muted-foreground">{{ actor.character }}</span>
          </span>
        </NuxtLink>
      </li>
    </ul>
  </section>
</template>
