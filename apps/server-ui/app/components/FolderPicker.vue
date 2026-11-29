<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { ChevronRight, CornerLeftUp, Folder } from '@lucide/vue'

/** Browses server folders; emits the chosen folder path. */
const emit = defineEmits<{ choose: [path: string] }>()
const api = useApi()
const listing = ref<Schemas['Listing'] | null>(null)
const error = ref('')
const loading = ref(false)
const advanced = useAdvanced()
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
onMounted(() => open())
</script>

<template>
  <div class="rounded-lg border bg-background">
    <div class="flex items-center gap-2 border-b px-4 py-3">
      <Button v-if="listing?.parent" variant="ghost" size="icon-sm" aria-label="Up one folder" @click="open(listing.parent)">
        <CornerLeftUp />
      </Button>
      <span class="min-w-0 flex-1 truncate text-sm text-muted-foreground" :title="listing?.path" :data-folder-path="listing?.path">{{ location }}</span>
      <Button v-if="listing" size="sm" @click="emit('choose', listing.path)">Use this folder</Button>
    </div>
    <p v-if="error" class="px-4 py-4 text-sm text-danger" role="alert">{{ error }}</p>
    <ul class="max-h-72 overflow-y-auto py-1" :aria-busy="loading">
      <li v-for="dir in listing?.directories" :key="dir.path">
        <button
          type="button"
          class="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-raised focus-visible:bg-surface-raised"
          @click="open(dir.path)"
        >
          <Folder class="size-4 text-muted-foreground" />
          <span class="flex-1 truncate">{{ dir.name }}</span>
          <ChevronRight class="size-4 text-muted-foreground" />
        </button>
      </li>
      <li v-if="listing && !listing.directories.length" class="px-4 py-6 text-center text-sm text-muted-foreground">
        No folders inside. Use this folder, or go up.
      </li>
    </ul>
  </div>
</template>
