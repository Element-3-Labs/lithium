<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { Clapperboard, Ellipsis, Film, Music, Tv } from '@lucide/vue'

const props = defineProps<{ library: Schemas['Library'] }>()
const emit = defineEmits<{ edit: []; access: []; rescan: []; organize: []; refresh: [mode: 'missing' | 'replace']; delete: [] }>()
const advanced = useAdvanced()

const icon = computed(() => ({ movies: Film, shows: Tv, music: Music, other: Clapperboard })[props.library.kind])
const square = computed(() => props.library.kind === 'music')
const firstPoster = computed(() => props.library.stats.samples.find((s) => s.poster_url)?.poster_url ?? null)
const count = computed(() => {
  const n = props.library.stats.item_count
  return { movies: plural(n, 'movie'), shows: plural(n, 'show'), music: plural(n, 'artist'), other: plural(n, 'video') }[props.library.kind]
})
</script>

<template>
  <article class="flex flex-col overflow-hidden rounded-xl bg-surface" :class="{ 'opacity-80': library.last_scan_error }">
    <NuxtLink :to="`/libraries/${library.id}`" class="block" :aria-label="`Browse ${library.name}`">
      <div class="relative h-44 overflow-hidden bg-surface-raised" :class="{ grayscale: library.last_scan_error }">
        <img
          v-if="firstPoster"
          :src="`${firstPoster}&width=320`"
          alt=""
          aria-hidden="true"
          class="absolute inset-0 size-full scale-110 object-cover opacity-35 blur-2xl"
        />
        <div v-if="library.stats.samples.length" class="relative flex h-full gap-2 p-3" :class="{ 'justify-center': library.stats.samples.length < 4 }">
          <template v-for="sample in library.stats.samples" :key="sample.id">
            <img
              v-if="sample.poster_url"
              :src="`${sample.poster_url}&width=160`"
              alt=""
              class="h-full flex-none rounded-md object-cover shadow-[0_8px_20px_-8px_rgb(0_0_0/0.6)]"
              :class="square ? 'aspect-square' : 'aspect-[2/3]'"
              loading="lazy"
            />
            <div
              v-else
              class="flex h-full flex-none flex-col items-center justify-center gap-2 rounded-md bg-background/70 p-2 text-center text-xs text-muted-foreground shadow-[0_8px_20px_-8px_rgb(0_0_0/0.6)]"
              :class="square ? 'aspect-square' : 'aspect-[2/3]'"
            >
              <component :is="icon" class="size-5 opacity-60" />
              <span class="line-clamp-3">{{ sample.title }}</span>
            </div>
          </template>
        </div>
        <div v-else class="flex h-full items-center justify-center gap-3 text-sm text-muted-foreground">
          <component :is="icon" class="size-5 opacity-60" /> Nothing found yet
        </div>
        <div class="pointer-events-none absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-surface-raised to-transparent" />
      </div>
    </NuxtLink>
    <div class="flex flex-1 flex-col gap-4 p-6">
      <div class="flex items-start gap-3">
        <div class="min-w-0 flex-1">
          <h2 class="flex items-center gap-2 text-lg font-semibold">
            <component :is="icon" class="size-5 text-muted-foreground" />
            <NuxtLink :to="`/libraries/${library.id}`" class="truncate hover:underline">{{ library.name }}</NuxtLink>
          </h2>
          <p class="mt-1 text-sm text-muted-foreground">
            {{ count }} · {{ formatBytes(library.stats.total_size) }}
          </p>
          <p v-if="advanced" class="mt-1 truncate text-xs text-muted-foreground">{{ library.folders.join(' · ') }}</p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <Button variant="ghost" size="icon" :aria-label="`Options for ${library.name}`"><Ellipsis /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="w-56">
            <DropdownMenuItem @select="emit('edit')">Edit name and folders</DropdownMenuItem>
            <DropdownMenuItem @select="emit('access')">Who can see it</DropdownMenuItem>
            <DropdownMenuItem @select="emit('rescan')">Look for new files</DropdownMenuItem>
            <DropdownMenuItem v-if="library.kind === 'movies' || library.kind === 'shows'" @select="emit('organize')">Organize files…</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel class="text-xs font-normal text-muted-foreground">Refresh info</DropdownMenuLabel>
            <DropdownMenuItem @select="emit('refresh', 'missing')">Fill in missing info</DropdownMenuItem>
            <DropdownMenuItem @select="emit('refresh', 'replace')">Replace all info</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem class="text-danger focus:text-danger" @select="emit('delete')">Remove library</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <LibraryStatus :library="library" />
    </div>
  </article>
</template>
