<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { Check, Clapperboard, Film, Music, Tv } from '@lucide/vue'

/** A focusable artwork tile linking to an item, with progress and watched marks. */
const props = defineProps<{ item: Schemas['Item']; subtitle?: string }>()
const emit = defineEmits<{ feature: [item: Schemas['Item'] | null] }>()

const shape = computed(() =>
  ['artist', 'album', 'track'].includes(props.item.kind) ? 'aspect-square' : ['episode', 'video'].includes(props.item.kind) ? 'aspect-video' : 'aspect-[2/3]',
)
const fallback = computed(() => ({ movie: Film, show: Tv, season: Tv, episode: Tv, artist: Music, album: Music, track: Music, video: Clapperboard })[props.item.kind])
/** Resume progress 0–100, when a player reported the duration. */
const progress = computed(() => {
  const { position, duration, watched } = props.item
  return !watched && position > 0 && duration ? Math.min(100, (position / duration) * 100) : null
})
const { named, claim } = useHeroTile(() => props.item.id)
const caption = computed(
  () => props.subtitle ?? (props.item.year ? String(props.item.year) : props.item.child_count ? plural(props.item.child_count, props.item.kind === 'show' ? 'season' : 'item') : ''),
)
</script>

<template>
  <NuxtLink
    :to="`/items/${item.id}`"
    class="group flex flex-col gap-3 rounded-lg outline-none"
    @focus="emit('feature', item)"
    @mouseenter="emit('feature', item)"
    @blur="emit('feature', null)"
    @mouseleave="emit('feature', null)"
    @click="claim"
  >
    <div class="relative overflow-hidden rounded-lg bg-surface-raised shadow-[0_8px_24px_-12px_rgb(0_0_0/0.6)] transition-transform duration-200 group-hover:scale-[1.03] group-focus-visible:scale-[1.05] group-focus-visible:outline-3 group-focus-visible:outline-offset-3 group-focus-visible:outline-[var(--ring)] group-focus-visible:outline-solid" :class="shape" :style="named ? { viewTransitionName: 'poster' } : undefined">
      <img v-if="item.poster_url" :src="`${item.poster_url}&width=320`" :alt="item.title" class="size-full object-cover" loading="lazy" />
      <div v-else class="grid size-full place-items-center p-4 text-center text-sm text-muted-foreground">
        <span class="flex flex-col items-center gap-3"><component :is="fallback" class="size-8 opacity-60" />{{ item.title }}</span>
      </div>
      <span v-if="item.watched" class="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-black/70 text-white backdrop-blur-sm" aria-label="Watched">
        <Check class="size-4" />
      </span>
      <span v-else-if="item.unwatched_count" class="absolute top-2 right-2 rounded-full bg-black/70 px-2 py-0.5 text-xs font-semibold text-white backdrop-blur-sm" :aria-label="`${item.unwatched_count} unwatched`">
        {{ item.unwatched_count }}
      </span>
      <div v-if="progress !== null" class="absolute inset-x-0 bottom-0 h-1 bg-black/50" role="progressbar" :aria-valuenow="Math.round(progress)" aria-valuemin="0" aria-valuemax="100" aria-label="Watched so far">
        <div class="h-full bg-primary" :style="{ width: `${progress}%` }" />
      </div>
    </div>
    <div class="min-w-0 px-0.5">
      <p class="truncate font-medium">{{ item.title }}</p>
      <p v-if="caption" class="truncate text-sm text-muted-foreground">{{ caption }}</p>
    </div>
  </NuxtLink>
</template>
