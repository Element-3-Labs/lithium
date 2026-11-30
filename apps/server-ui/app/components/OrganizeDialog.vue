<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { ArrowRight } from '@lucide/vue'
import { toast } from 'vue-sonner'

/**
 * Moves a library's files into its naming: a preview first (nothing changes), then the owner
 * applies it, and can undo it (with its own preview).
 */
const props = defineProps<{ library: Schemas['Library'] }>()
const open = defineModel<boolean>('open', { required: true })
const api = useApi()

const run = ref<Schemas['OrganizeRun'] | null>(null)
const lastApplied = ref<Schemas['OrganizeRun'] | null>(null)
const busy = ref(false)
const confirming = ref(false)
const error = ref('')
type Filter = 'move' | 'skipped' | 'in_place' | 'done' | 'failed'
const filter = ref<Filter>('move')
const SHOWN = 300

watch(
  open,
  async (isOpen) => {
    if (!isOpen) return
    run.value = null
    confirming.value = false
    error.value = ''
    const runs = await unwrap(api.GET('/api/v1/libraries/{id}/organize', { params: { path: { id: props.library.id } } }))
    lastApplied.value = runs.find((r) => r.state === 'done' && r.counts.done > 0) ?? null
    const running = runs.find((r) => r.state === 'applying')
    if (running) await follow(running.id)
  },
  { immediate: true },
)

const applying = computed(() => run.value?.state === 'applying')
const finished = computed(() => run.value?.state === 'done' || run.value?.state === 'failed')
const isUndo = computed(() => run.value?.undo_of != null)
const filters = computed(() => {
  const c = run.value?.counts
  if (!c) return []
  return (
    finished.value
      ? [
          { id: 'done', label: isUndo.value ? 'Put back' : 'Moved', n: c.done },
          { id: 'skipped', label: 'Skipped', n: c.skipped },
          { id: 'failed', label: 'Failed', n: c.failed },
        ]
      : [
          { id: 'move', label: isUndo.value ? 'To put back' : 'To move', n: c.moves },
          { id: 'skipped', label: 'Skipped', n: c.skipped },
          { id: 'in_place', label: 'Already in place', n: c.in_place },
        ]
  ).filter((f) => f.n > 0 || f.id === 'move' || f.id === 'done') as { id: Filter; label: string; n: number }[]
})
const shown = computed(() => (run.value?.entries ?? []).filter((e) => e.status === filter.value))
/** Entries grouped by movie or show, in order. */
const groups = computed(() => {
  const by = new Map<string, Schemas['OrganizeEntry'][]>()
  for (const e of shown.value.slice(0, SHOWN)) by.set(e.group, [...(by.get(e.group) ?? []), e])
  return [...by.entries()]
})

async function preview() {
  busy.value = true
  error.value = ''
  try {
    run.value = await unwrap(api.POST('/api/v1/libraries/{id}/organize', { params: { path: { id: props.library.id } } }))
    filter.value = 'move'
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}

async function apply() {
  if (!run.value) return
  confirming.value = false
  busy.value = true
  try {
    await unwrap(api.POST('/api/v1/organize/{run}/apply', { params: { path: { run: run.value.id } } }))
    await follow(run.value.id)
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}

/** Polls a run until it's applied. */
async function follow(id: number) {
  for (;;) {
    run.value = await unwrap(api.GET('/api/v1/organize/{run}', { params: { path: { run: id } } }))
    if (run.value.state !== 'applying' || !open.value) break
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  if (run.value?.state === 'done') {
    filter.value = 'done'
    if (run.value.counts.done > 0 && !run.value.undo_of) lastApplied.value = run.value
    toast.success(isUndo.value ? `Put back ${plural(run.value.counts.done, 'file')}.` : `Moved ${plural(run.value.counts.done, 'file')}.`)
  }
}

async function undo(target: Schemas['OrganizeRun']) {
  busy.value = true
  error.value = ''
  try {
    run.value = await unwrap(api.POST('/api/v1/organize/{run}/undo', { params: { path: { run: target.id } } }))
    filter.value = 'move'
    lastApplied.value = null
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}

const statusTone: Record<string, string> = { skipped: 'text-warning', failed: 'text-danger', done: 'text-success' }
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="flex max-h-[90dvh] flex-col gap-5 p-8 sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle class="text-xl">{{ isUndo ? `Put back files in ${library.name}` : `Organize ${library.name}` }}</DialogTitle>
        <DialogDescription>
          <template v-if="!run">Moves and renames the files in this library’s folders to match its naming, with their subtitles and artwork. Nothing changes until you apply it, and you can undo it.</template>
          <template v-else-if="applying">Moving files… Scans wait until it’s done.</template>
          <template v-else-if="finished">{{ run.state === 'failed' ? `Stopped: ${run.error}` : 'Done. Lithium’s records followed the files, so watched state and progress are kept.' }}</template>
          <template v-else>Preview: nothing has changed yet.</template>
        </DialogDescription>
      </DialogHeader>

      <div v-if="!run" class="flex flex-col gap-4">
        <p class="text-sm text-muted-foreground">
          Files go where {{ library.rename_imports ? 'this library’s naming' : 'the naming' }} puts them<template v-if="library.episode_template || library.movie_template">: <span class="font-mono">{{ library.kind === 'movies' ? library.movie_template : library.episode_template }}</span></template>.
          Lithium skips files it hasn’t identified, files whose new name is taken, and layouts it wouldn’t recognize.
        </p>
        <p v-if="lastApplied" class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          Last organized {{ timeAgo(lastApplied.applied_at ?? lastApplied.created_at) }}: {{ plural(lastApplied.counts.done, 'file') }} moved.
          <Button variant="link" size="sm" class="h-auto px-0" :disabled="busy" @click="undo(lastApplied)">Undo…</Button>
        </p>
      </div>

      <template v-else>
        <div class="flex flex-wrap gap-2" role="tablist" aria-label="Show">
          <button
            v-for="f in filters"
            :key="f.id"
            type="button"
            role="tab"
            :aria-selected="filter === f.id"
            class="rounded-full border px-4 py-1.5 text-sm transition-colors aria-selected:border-primary aria-selected:bg-surface-raised"
            @click="filter = f.id"
          >
            {{ f.label }} <span class="text-muted-foreground tabular-nums">{{ f.n.toLocaleString('en-US') }}</span>
          </button>
        </div>
        <div class="-mx-2 min-h-0 flex-1 overflow-y-auto px-2" :aria-busy="applying">
          <p v-if="!shown.length" class="py-6 text-sm text-muted-foreground">
            {{ filter === 'move' ? 'Everything is already where the naming puts it.' : 'None.' }}
          </p>
          <section v-for="[group, entries] in groups" :key="group" class="mb-4">
            <h3 class="mb-1 text-sm font-semibold">{{ group }}</h3>
            <ul class="flex flex-col">
              <li v-for="e in entries" :key="e.from" class="flex flex-col gap-0.5 border-b py-2 text-sm last:border-0">
                <span class="font-mono text-xs break-all text-muted-foreground">{{ e.from }}</span>
                <span v-if="e.to !== e.from" class="flex items-start gap-1.5 font-mono text-xs break-all"><ArrowRight class="mt-0.5 size-3 shrink-0" aria-label="to" />{{ e.to }}</span>
                <span v-if="e.reason" class="text-xs" :class="statusTone[e.status]">{{ e.reason }}</span>
              </li>
            </ul>
          </section>
          <p v-if="shown.length > SHOWN" class="py-2 text-sm text-muted-foreground">And {{ (shown.length - SHOWN).toLocaleString('en-US') }} more.</p>
        </div>
      </template>

      <div v-if="confirming && run" class="flex flex-col gap-3 rounded-lg border border-warning/60 bg-surface-raised p-5" role="alert">
        <p class="font-medium">{{ isUndo ? `Put back ${plural(run.counts.moves, 'file')}?` : `Move and rename ${plural(run.counts.moves, 'file')} in ${library.name}?` }}</p>
        <p class="text-sm text-muted-foreground">Each file is checked again first: one that changed since this preview, or whose new name is taken, stays where it is. Nothing is overwritten or copied.</p>
        <div class="flex gap-2">
          <Button :disabled="busy" @click="apply">{{ isUndo ? 'Yes, put them back' : 'Yes, move them' }}</Button>
          <Button variant="ghost" @click="confirming = false">Not now</Button>
        </div>
      </div>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>

      <DialogFooter>
        <template v-if="!run">
          <Button variant="ghost" @click="open = false">Close</Button>
          <Button :disabled="busy" @click="preview">{{ busy ? 'Looking…' : 'Preview changes' }}</Button>
        </template>
        <template v-else-if="finished">
          <Button v-if="run.state === 'done' && run.counts.done > 0 && !isUndo" variant="secondary" :disabled="busy" @click="undo(run)">Undo…</Button>
          <Button @click="open = false">Close</Button>
        </template>
        <template v-else-if="!applying">
          <Button variant="ghost" @click="open = false">Cancel</Button>
          <Button :disabled="busy || !run.counts.moves || confirming" @click="confirming = true">
            {{ isUndo ? `Put back ${plural(run.counts.moves, 'file')}` : `Apply ${plural(run.counts.moves, 'change')}` }}
          </Button>
        </template>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
