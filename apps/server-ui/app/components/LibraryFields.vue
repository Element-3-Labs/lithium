<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { Clapperboard, Film, Music, Tv, X } from '@lucide/vue'

/** Kind, name and folders of a library. Kind is fixed once the library exists. */
const kind = defineModel<Schemas['LibraryKind']>('kind', { required: true })
const name = defineModel<string>('name', { required: true })
const folders = defineModel<string[]>('folders', { required: true })
defineProps<{ kindLocked?: boolean }>()

const kinds = [
  { value: 'movies', label: 'Movies', icon: Film },
  { value: 'shows', label: 'TV shows', icon: Tv },
  { value: 'music', label: 'Music', icon: Music },
  { value: 'other', label: 'Other videos', icon: Clapperboard },
] as const
const defaultNames: Record<string, string> = { movies: 'Movies', shows: 'TV Shows', music: 'Music', other: 'Home Videos' }
const picking = ref(folders.value.length === 0)
const advanced = useAdvanced()
/** "TV · in media" instead of a full server path (the path stays in the tooltip and Advanced view). */
function folderLabel(path: string) {
  const parts = path.split(/[\\/]/).filter(Boolean)
  const name = parts.at(-1) ?? path
  return parts.length > 1 ? `${name} · in ${parts.at(-2)}` : name
}

function chooseKind(value: Schemas['LibraryKind']) {
  if (!name.value || Object.values(defaultNames).includes(name.value)) name.value = defaultNames[value]!
  kind.value = value
}
function addFolder(path: string) {
  if (!folders.value.includes(path)) folders.value = [...folders.value, path]
  picking.value = false
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <fieldset v-if="!kindLocked" class="flex flex-col gap-3">
      <legend class="mb-3 text-sm font-medium">What's in it?</legend>
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <button
          v-for="option in kinds"
          :key="option.value"
          type="button"
          class="flex flex-col items-center gap-2 rounded-lg border px-3 py-4 text-sm transition-colors hover:bg-surface-raised"
          :class="kind === option.value ? 'border-primary bg-surface-raised text-foreground' : 'text-muted-foreground'"
          :aria-pressed="kind === option.value"
          @click="chooseKind(option.value)"
        >
          <component :is="option.icon" class="size-6" :class="{ 'text-primary': kind === option.value }" />
          {{ option.label }}
        </button>
      </div>
    </fieldset>

    <div class="flex flex-col gap-2">
      <Label for="library-name">Name</Label>
      <Input id="library-name" v-model="name" required maxlength="100" class="h-11" />
    </div>

    <div class="flex flex-col gap-3">
      <Label>Folders</Label>
      <ul v-if="folders.length" class="flex flex-col gap-2">
        <li v-for="folder in folders" :key="folder" class="flex items-center gap-3 rounded-md bg-background px-4 py-2.5 text-sm">
          <span class="flex-1 truncate" :title="folder">{{ advanced ? folder : folderLabel(folder) }}</span>
          <Button variant="ghost" size="icon-sm" :aria-label="`Remove ${folder}`" @click="folders = folders.filter((f) => f !== folder)"><X /></Button>
        </li>
      </ul>
      <FolderPicker v-if="picking" @choose="addFolder" />
      <Button v-else variant="outline" class="self-start" @click="picking = true">Add another folder</Button>
    </div>
  </div>
</template>
