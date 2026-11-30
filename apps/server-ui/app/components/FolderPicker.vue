<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { ChevronRight, CornerLeftUp, Folder } from '@lucide/vue'

/** Browses server folders; emits the chosen folder path. Any folder can be chosen without opening it. */
const props = defineProps<{ start?: string }>()
const emit = defineEmits<{ choose: [path: string] }>()
const api = useApi()
const advanced = useAdvanced()
const listing = ref<Schemas['Listing'] | null>(null)
const error = ref('')
const loading = ref(false)

const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path
/** Where you are, without the full server path unless Advanced is on: "media / tv". */
const location = computed(() => {
  const path = listing.value?.path
  if (!path) return '…'
  if (advanced.value) return path
  return path.split(/[\\/]/).filter(Boolean).slice(-2).join(' / ') || path
})

async function open(path?: string) {
  loading.value = true
  error.value = ''
  try {
    listing.value = await unwrap(api.GET('/api/v1/filesystem', { params: { query: { path } } }))
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    loading.value = false
  }
}
onMounted(async () => {
  await open(props.start || undefined)
  // The starting folder may not exist yet (it's created on save): start from home instead.
  if (props.start && !listing.value) await open()
})
</script>

<template>
  <div class="flex min-w-0 flex-col overflow-hidden rounded-lg border bg-background">
    <div class="flex min-w-0 items-center gap-2 border-b px-3 py-2">
      <Button v-if="listing?.parent" variant="ghost" size="icon-sm" aria-label="Up one folder" @click="open(listing.parent)">
        <CornerLeftUp />
      </Button>
      <span class="min-w-0 flex-1 truncate px-1 text-sm text-muted-foreground" :title="listing?.path" :data-folder-path="listing?.path">{{ location }}</span>
    </div>

    <p v-if="error" class="px-4 py-4 text-sm text-danger" role="alert">{{ error }}</p>
    <ul class="max-h-72 overflow-y-auto py-1" :aria-busy="loading">
      <li v-for="dir in listing?.directories" :key="dir.path" class="group flex min-w-0 items-center gap-1 pr-2 hover:bg-surface-raised">
        <button type="button" class="flex min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-left" :aria-label="dir.name" @click="open(dir.path)">
          <Folder class="size-4 shrink-0 text-muted-foreground" />
          <span class="truncate">{{ dir.name }}</span>
          <ChevronRight class="ml-auto size-4 shrink-0 text-muted-foreground" />
        </button>
        <Button variant="secondary" size="sm" :aria-label="`Choose ${dir.name}`" @click="emit('choose', dir.path)">Choose</Button>
      </li>
      <li v-if="listing && !listing.directories.length" class="px-4 py-6 text-center text-sm text-muted-foreground">No folders inside.</li>
    </ul>

    <div v-if="listing" class="flex min-w-0 items-center gap-3 border-t px-3 py-2">
      <span class="min-w-0 flex-1 truncate px-1 text-sm text-muted-foreground">Or use the folder you’re in</span>
      <Button size="sm" aria-label="Use this folder" class="max-w-[60%]" @click="emit('choose', listing.path)">
        <span class="truncate">Use “{{ folderName(listing.path) }}”</span>
      </Button>
    </div>
  </div>
</template>
