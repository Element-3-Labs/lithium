<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { Clapperboard, Ellipsis, Film, Music, Tv } from '@lucide/vue'

const props = defineProps<{ library: Schemas['Library'] }>()
const emit = defineEmits<{ edit: []; access: []; rescan: []; delete: [] }>()
const advanced = useAdvanced()

const icon = computed(() => ({ movies: Film, shows: Tv, music: Music, other: Clapperboard })[props.library.kind])
const square = computed(() => props.library.kind === 'music')
const count = computed(() => {
  const n = props.library.stats.item_count
  return { movies: plural(n, 'movie'), shows: plural(n, 'show'), music: plural(n, 'artist'), other: plural(n, 'video') }[props.library.kind]
})
</script>

<template>
  <article class="flex flex-col overflow-hidden rounded-xl bg-surface" :class="{ 'opacity-80': library.last_scan_error }">
    <NuxtLink :to="`/libraries/${library.id}`" class="block" :aria-label="`Browse ${library.name}`">
      <div class="flex h-40 gap-1.5 bg-background p-1.5" :class="{ grayscale: library.last_scan_error }">
        <img
          v-for="url in library.stats.artwork.slice(0, square ? 4 : 6)"
          :key="url"
          :src="`${url}&width=160`"
          alt=""
          class="h-full min-w-0 flex-1 rounded object-cover"
          loading="lazy"
        />
        <div v-if="!library.stats.artwork.length" class="grid flex-1 place-items-center rounded text-muted-foreground">
          <component :is="icon" class="size-10 opacity-50" />
        </div>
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
          <DropdownMenuContent align="end" class="w-48">
            <DropdownMenuItem @select="emit('edit')">Edit name and folders</DropdownMenuItem>
            <DropdownMenuItem @select="emit('access')">Who can see it</DropdownMenuItem>
            <DropdownMenuItem @select="emit('rescan')">Look for new files</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem class="text-danger focus:text-danger" @select="emit('delete')">Remove library</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <LibraryStatus :library="library" />
    </div>
  </article>
</template>
