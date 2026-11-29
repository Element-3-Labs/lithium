<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { CircleAlert, CircleCheck, Plus } from '@lucide/vue'
import { toast } from 'vue-sonner'

useHead({ title: 'Indexers · Lithium' })
const api = useApi()
const indexers = ref<Schemas['Indexer'][]>([])
const loaded = ref(false)
const adding = ref(false)
const form = reactive({ name: '', kind: 'torznab' as Schemas['IndexerKind'], url: '', api_key: '' })
const error = ref('')
const query = ref('')
const results = ref<Schemas['FoundRelease'][] | null>(null)
const profiles = ref<Schemas['QualityProfile'][]>([])
const profile = ref<number | null>(null)
const searching = ref(false)

async function load() {
  indexers.value = await unwrap(api.GET('/api/v1/indexers'))
  loaded.value = true
}
onMounted(async () => {
  await load()
  profiles.value = await unwrap(api.GET('/api/v1/quality-profiles'))
})

async function add() {
  error.value = ''
  try {
    const created = await unwrap(api.POST('/api/v1/indexers', { body: { ...form, api_key: form.api_key || undefined } }))
    Object.assign(form, { name: '', url: '', api_key: '' })
    adding.value = false
    toast[created.last_error ? 'warning' : 'success'](created.last_error ? `Added, but it doesn’t answer yet: ${created.last_error}` : `${created.name} works.`)
    await load()
  } catch (e) {
    error.value = (e as Error).message
  }
}

async function test(indexer: Schemas['Indexer']) {
  const result = await unwrap(api.POST('/api/v1/indexers/{id}/test', { params: { path: { id: indexer.id } } }))
  toast[result.ok ? 'success' : 'error'](result.ok ? `${indexer.name} works.` : `${indexer.name}: ${result.error}`)
  await load()
}

async function toggle(indexer: Schemas['Indexer'], enabled: boolean) {
  await unwrap(api.PATCH('/api/v1/indexers/{id}', { params: { path: { id: indexer.id } }, body: { enabled } }))
  await load()
}

async function remove(indexer: Schemas['Indexer']) {
  await unwrap(api.DELETE('/api/v1/indexers/{id}', { params: { path: { id: indexer.id } } }))
  toast.success(`${indexer.name} removed.`)
  await load()
}

async function grab(r: Schemas['FoundRelease']) {
  if (!r.download) return
  try {
    await unwrap(api.POST('/api/v1/downloads', { body: { link: r.download, protocol: r.protocol, release_title: r.title, indexer_id: r.indexer_id, size: r.size ?? undefined } }))
    toast.success('Added to Downloads.')
  } catch (e) {
    toast.error((e as Error).message)
  }
}

async function search() {
  searching.value = true
  try {
    results.value = await unwrap(api.GET('/api/v1/releases/search', { params: { query: { q: query.value, profile: profile.value ?? undefined } } }))
  } catch (e) {
    toast.error((e as Error).message)
  } finally {
    searching.value = false
  }
}

const searchTypes = (indexer: Schemas['Indexer']) =>
  [indexer.caps.movie?.length ? 'movies' : '', indexer.caps.tv?.length ? 'TV' : '', indexer.caps.search?.length ? 'text' : ''].filter(Boolean).join(', ')
</script>

<template>
  <SettingsLayout title="Indexers" description="Where Lithium looks for releases. Add the Torznab or Newznab feeds you use, for example from Prowlarr or Jackett. Lithium comes with none.">
    <div v-if="!loaded" class="flex flex-col gap-3"><Skeleton v-for="n in 2" :key="n" class="h-16 rounded-lg" /></div>
    <ul v-else-if="indexers.length" class="flex flex-col gap-2">
      <li v-for="indexer in indexers" :key="indexer.id" class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-background px-5 py-4">
        <component :is="indexer.last_error ? CircleAlert : CircleCheck" class="size-5 shrink-0" :class="indexer.last_error ? 'text-danger' : 'text-success'" aria-hidden="true" />
        <div class="min-w-0 flex-1">
          <p class="font-medium">{{ indexer.name }} <span class="text-sm font-normal text-muted-foreground">· {{ indexer.kind === 'torznab' ? 'Torrents' : 'Usenet' }}</span></p>
          <p class="truncate text-sm" :class="indexer.last_error ? 'text-danger' : 'text-muted-foreground'">
            {{ indexer.last_error ?? (searchTypes(indexer) ? `Searches ${searchTypes(indexer)}` : 'Not checked yet') }}
          </p>
        </div>
        <Switch :model-value="indexer.enabled" :aria-label="`Use ${indexer.name}`" @update:model-value="(v: boolean) => toggle(indexer, v)" />
        <Button variant="secondary" size="sm" @click="test(indexer)">Test</Button>
        <Button variant="ghost" size="sm" class="text-danger hover:text-danger" @click="remove(indexer)">Remove</Button>
      </li>
    </ul>
    <p v-else class="text-muted-foreground">No indexers yet.</p>

    <form v-if="adding" class="mt-8 flex flex-col gap-5 border-t pt-8" @submit.prevent="add">
      <h3 class="font-semibold">Add an indexer</h3>
      <div class="flex flex-col gap-2">
        <Label for="indexer-name">Name</Label>
        <Input id="indexer-name" v-model="form.name" required maxlength="100" class="h-11" />
      </div>
      <fieldset class="flex gap-2">
        <legend class="mb-2 text-sm font-medium">Type</legend>
        <label v-for="k in [{ v: 'torznab', l: 'Torznab (torrents)' }, { v: 'newznab', l: 'Newznab (Usenet)' }]" :key="k.v" class="cursor-pointer rounded-full border px-4 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-surface-raised has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-ring">
          <input v-model="form.kind" type="radio" :value="k.v" class="sr-only" />{{ k.l }}
        </label>
      </fieldset>
      <div class="flex flex-col gap-2">
        <Label for="indexer-url">Feed URL</Label>
        <Input id="indexer-url" v-model="form.url" type="url" required placeholder="http://localhost:9696/1/api" spellcheck="false" class="h-11" />
      </div>
      <div class="flex flex-col gap-2">
        <Label for="indexer-key">API key</Label>
        <Input id="indexer-key" v-model="form.api_key" autocomplete="off" spellcheck="false" class="h-11" />
      </div>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <div class="flex gap-2">
        <Button type="submit">Add and test</Button>
        <Button type="button" variant="ghost" @click="adding = false">Cancel</Button>
      </div>
    </form>
    <Button v-else variant="secondary" class="mt-6" @click="adding = true"><Plus /> Add an indexer</Button>

    <form v-if="indexers.length" class="mt-10 flex flex-col gap-4 border-t pt-8" @submit.prevent="search">
      <Label for="release-search">Try a search</Label>
      <div class="flex gap-3">
        <Input id="release-search" v-model="query" required placeholder="The Matrix 1999" class="h-11" />
        <select v-model="profile" aria-label="Judge with a quality profile" class="h-11 rounded-md border bg-transparent px-3 text-base md:text-sm">
          <option :value="null">No profile</option>
          <option v-for="p in profiles" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
        <Button type="submit" variant="secondary" class="h-11" :disabled="searching">Search</Button>
      </div>
      <p v-if="results && !results.length" class="text-muted-foreground">Nothing found.</p>
      <ul v-else-if="results" class="flex flex-col gap-1 text-sm">
        <li v-for="r in results.slice(0, 50)" :key="r.guid" class="flex flex-wrap gap-x-3 rounded-md px-3 py-2 odd:bg-background">
          <span class="min-w-0 flex-1 break-all">{{ r.title }}</span>
          <span class="text-muted-foreground tabular-nums">{{ r.size ? formatBytes(r.size) : '' }}</span>
          <span v-if="r.seeders != null" class="text-muted-foreground tabular-nums">{{ r.seeders }} seeders</span>
          <span class="text-muted-foreground">{{ r.indexer }}</span>
          <Button v-if="r.download && r.protocol === 'torrent'" type="button" variant="secondary" size="sm" @click="grab(r)">Grab</Button>
          <span v-if="r.decision" class="w-full text-xs" :class="r.decision.accepted ? 'text-success' : 'text-muted-foreground'">
            {{ r.decision.accepted ? `Accepted · ${r.decision.quality}` : r.decision.rejections.join(' · ') }}
          </span>
        </li>
      </ul>
    </form>
  </SettingsLayout>
</template>
