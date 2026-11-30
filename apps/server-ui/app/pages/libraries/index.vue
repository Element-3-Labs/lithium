<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { ChevronDown, Plus, RefreshCw } from '@lucide/vue'
import { toast } from 'vue-sonner'

useHead({ title: 'Libraries · Lithium' })
const api = useApi()
const route = useRoute()
const { libraries, loaded, refresh } = useLibraries()

const adding = ref(route.query.add === '1')
const editing = ref<Schemas['Library'] | null>(null)
const sharing = ref<Schemas['Library'] | null>(null)
const removing = ref<Schemas['Library'] | null>(null)
const editOpen = computed({ get: () => !!editing.value, set: (v) => !v && (editing.value = null) })
const organizing = ref<Schemas['Library'] | null>(null)
const organizeOpen = computed({ get: () => !!organizing.value, set: (v) => !v && (organizing.value = null) })
const shareOpen = computed({ get: () => !!sharing.value, set: (v) => !v && (sharing.value = null) })
const removeWritten = ref(false)
const removeOpen = computed({ get: () => !!removing.value, set: (v) => !v && (removing.value = null) })

async function rescan(library: Schemas['Library']) {
  await unwrap(api.POST('/api/v1/libraries/{id}/scan', { params: { path: { id: library.id } } }))
  library.scanning = true
  toast(`Looking for new files in ${library.name}.`)
}

/** Refreshes metadata of one library, or of all when `library` is null. */
async function refreshInfo(library: Schemas['Library'] | null, mode: 'missing' | 'replace') {
  try {
    const query = { params: { query: { mode } } }
    const { items } = library
      ? await unwrap(api.POST('/api/v1/libraries/{id}/metadata/refresh', { params: { path: { id: library.id }, query: { mode } } }))
      : await unwrap(api.POST('/api/v1/metadata/refresh', query))
    const where = library ? library.name : 'all libraries'
    toast(items ? `Refreshing info for ${plural(items, 'item')} in ${where}.` : `Nothing is missing in ${where}.`)
    await refresh()
  } catch (e) {
    toast.error((e as Error).message)
  }
}

async function remove() {
  const library = removing.value
  if (!library) return
  try {
    await unwrap(api.DELETE('/api/v1/libraries/{id}', { params: { path: { id: library.id }, query: { remove_written_files: removeWritten.value } } }))
    removeWritten.value = false
    toast.success(`${library.name} removed. Your files are untouched.`)
    await refresh()
  } catch (e) {
    toast.error((e as Error).message)
  }
}
</script>

<template>
  <div class="flex flex-col gap-10">
    <SetupBanner />
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-3xl font-semibold tracking-tight">Libraries</h1>
        <p class="mt-2 text-muted-foreground">The folders Lithium watches, and how each one is doing.</p>
      </div>
      <div class="flex flex-wrap gap-3">
        <DropdownMenu v-if="libraries.length">
          <DropdownMenuTrigger as-child>
            <Button size="lg" variant="secondary"><RefreshCw /> Refresh all info <ChevronDown /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="w-64">
            <DropdownMenuItem class="flex-col items-start" @select="refreshInfo(null, 'missing')">
              Fill in missing info<span class="text-xs text-muted-foreground">Quick: only what’s absent</span>
            </DropdownMenuItem>
            <DropdownMenuItem class="flex-col items-start" @select="refreshInfo(null, 'replace')">
              Replace all info<span class="text-xs text-muted-foreground">Downloads everything again</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button size="lg" @click="adding = true"><Plus /> Add library</Button>
      </div>
    </header>

    <div v-if="!loaded" class="grid gap-6 md:grid-cols-2 2xl:grid-cols-3">
      <Skeleton v-for="n in 2" :key="n" class="h-80 rounded-xl" />
    </div>
    <div v-else-if="libraries.length" class="grid gap-6 md:grid-cols-2 2xl:grid-cols-3">
      <LibraryCard
        v-for="library in libraries"
        :key="library.id"
        :library="library"
        @edit="editing = library"
        @access="sharing = library"
        @rescan="rescan(library)"
        @organize="organizing = library"
        @refresh="(mode) => refreshInfo(library, mode)"
        @delete="removing = library"
      />
    </div>
    <div v-else class="flex flex-col items-start gap-4 rounded-xl bg-surface p-10">
      <h2 class="text-xl font-semibold">No libraries yet</h2>
      <p class="max-w-prose text-muted-foreground">A library is a folder of movies, shows, music or videos. Lithium watches it and picks up new files on its own.</p>
      <Button size="lg" @click="adding = true"><Plus /> Add your first library</Button>
    </div>

    <LibraryDialog v-model:open="adding" @saved="refresh" />
    <LibraryDialog v-if="editing" v-model:open="editOpen" :library="editing" @saved="refresh" />
    <OrganizeDialog v-if="organizing" v-model:open="organizeOpen" :library="organizing" />
    <AccessDialog v-if="sharing" v-model:open="shareOpen" :library="sharing" />
    <AlertDialog v-model:open="removeOpen">
      <AlertDialogContent class="p-8">
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {{ removing?.name }}?</AlertDialogTitle>
          <AlertDialogDescription>
            Lithium stops showing this library and forgets its watch history. Your files on disk are not touched.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <label v-if="removing && (removing.artwork_storage === 'media' || removing.write_nfo)" class="flex cursor-pointer items-start gap-3 text-sm">
          <input v-model="removeWritten" type="checkbox" class="mt-0.5 size-4 accent-[var(--primary)]" />
          <span>Also remove the artwork and .nfo files Lithium added to its folders <span class="text-muted-foreground">(files you changed are kept)</span></span>
        </label>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction class="bg-danger text-destructive-foreground hover:bg-danger/90" @click="remove">Remove library</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
