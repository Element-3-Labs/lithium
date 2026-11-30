<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { CircleAlert, CircleCheck, Plus } from '@lucide/vue'
import { toast } from 'vue-sonner'

useHead({ title: 'Indexers · Lithium' })
const api = useApi()
const indexers = ref<Schemas['Indexer'][]>([])
const loaded = ref(false)
const advanced = useAdvanced()
const adding = ref(false)
/** The indexer being edited; null while adding. */
const editing = ref<Schemas['Indexer'] | null>(null)
const blank = () => ({ name: '', kind: 'torznab' as Schemas['IndexerKind'], url: '', api_key: '', username: '', password: '', cookie: '', seed_ratio: '' as number | '', seed_hours: '' as number | '' })
const form = reactive(blank())
const error = ref('')
const solverUrl = ref('')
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
  solverUrl.value = (await unwrap(api.GET('/api/v1/settings/indexers'))).solver_url ?? ''
})

function startAdding() {
  Object.assign(form, blank())
  editing.value = null
  error.value = ''
  adding.value = true
}

function startEditing(indexer: Schemas['Indexer']) {
  Object.assign(form, blank(), {
    name: indexer.name,
    kind: indexer.kind,
    url: indexer.url,
    username: indexer.username ?? '',
    seed_ratio: indexer.seed_ratio ?? '',
    seed_hours: indexer.seed_minutes == null ? '' : Math.round(indexer.seed_minutes / 60),
  })
  editing.value = indexer
  error.value = ''
  adding.value = true
}

async function save() {
  error.value = ''
  const optional = (value: string) => value || undefined
  const seeding = {
    seed_ratio: form.seed_ratio === '' ? null : Number(form.seed_ratio),
    seed_minutes: form.seed_hours === '' ? null : Math.round(Number(form.seed_hours) * 60),
  }
  try {
    const saved = editing.value
      ? await unwrap(
          api.PATCH('/api/v1/indexers/{id}', {
            params: { path: { id: editing.value.id } },
            body: { name: form.name, kind: form.kind, url: form.url, api_key: optional(form.api_key), username: form.username, password: optional(form.password), cookie: optional(form.cookie), ...seeding },
          }),
        )
      : await unwrap(
          api.POST('/api/v1/indexers', {
            body: { name: form.name, kind: form.kind, url: form.url, api_key: optional(form.api_key), username: optional(form.username), password: optional(form.password), cookie: optional(form.cookie), ...seeding },
          }),
        )
    adding.value = false
    toast[saved.last_error ? 'warning' : 'success'](saved.last_error ? `Saved, but it doesn’t answer yet: ${saved.last_error}` : `${saved.name} works.`)
    await load()
  } catch (e) {
    error.value = (e as Error).message
  }
}

/** Removes a saved password or cookie from the indexer being edited. */
async function forget(field: 'password' | 'cookie') {
  if (!editing.value) return
  editing.value = await unwrap(api.PATCH('/api/v1/indexers/{id}', { params: { path: { id: editing.value.id } }, body: { [field]: '' } }))
  toast.success(field === 'password' ? 'Password removed.' : 'Cookie removed.')
  await load()
}

async function saveSolver() {
  try {
    const saved = await unwrap(api.PUT('/api/v1/settings/indexers', { body: { solver_url: solverUrl.value.trim() || null } }))
    solverUrl.value = saved.solver_url ?? ''
    toast.success(saved.solver_url ? 'Challenge solver saved.' : 'Challenge solver turned off.')
  } catch (e) {
    toast.error((e as Error).message)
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

/** The release being grabbed, while its library is chosen. */
const grabbing = ref<Schemas['FoundRelease'] | null>(null)
const grabbingOpen = computed({ get: () => !!grabbing.value, set: (v) => !v && (grabbing.value = null) })

async function grab(destination: Schemas['Destination'] | null) {
  const r = grabbing.value
  grabbing.value = null
  if (!r?.download) return
  try {
    const added = await unwrap(
      api.POST('/api/v1/downloads', {
        body: {
          link: r.download,
          protocol: r.protocol,
          release_title: r.title,
          indexer_id: r.indexer_id,
          size: r.size ?? undefined,
          guid: r.guid,
          ...(destination ? { library_id: destination.library_id, title: destination.title, season: destination.season, episodes: destination.episodes } : {}),
        },
      }),
    )
    toast.success(added.library_name ? `Downloading. It goes to ${added.library_name} when it finishes.` : 'Added to Downloads.')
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
        <Button variant="ghost" size="sm" :aria-label="`Edit ${indexer.name}`" @click="startEditing(indexer)">Edit</Button>
        <Button variant="ghost" size="sm" class="text-danger hover:text-danger" @click="remove(indexer)">Remove</Button>
      </li>
    </ul>
    <p v-else class="text-muted-foreground">No indexers yet.</p>

    <form v-if="adding" class="mt-8 flex flex-col gap-5 border-t pt-8" @submit.prevent="save">
      <h3 class="font-semibold">{{ editing ? `Edit ${editing.name}` : 'Add an indexer' }}</h3>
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
        <Input id="indexer-key" v-model="form.api_key" autocomplete="off" spellcheck="false" class="h-11" :placeholder="editing?.api_key_set ? 'Saved. Type a new key to replace it.' : ''" />
      </div>
      <fieldset v-if="advanced" class="flex flex-col gap-5 rounded-lg border p-5">
        <legend class="px-1 text-sm font-medium">Private tracker</legend>
        <p class="text-sm text-muted-foreground">
          Only for feeds that need more than an API key. Sites with a sign-in page or picture captchas are best added through Prowlarr or Jackett, which handle the sign-in; add their feed here.
        </p>
        <div class="grid gap-4 sm:grid-cols-2">
          <div class="flex flex-col gap-2">
            <Label for="indexer-user">Username</Label>
            <Input id="indexer-user" v-model="form.username" autocomplete="off" spellcheck="false" class="h-11" />
          </div>
          <div class="flex flex-col gap-2">
            <Label for="indexer-password">Password</Label>
            <div class="flex gap-2">
              <Input id="indexer-password" v-model="form.password" type="password" autocomplete="new-password" class="h-11 min-w-0 flex-1" :placeholder="editing?.password_set ? 'Saved' : ''" />
              <Button v-if="editing?.password_set" type="button" variant="ghost" class="h-11" @click="forget('password')">Remove</Button>
            </div>
          </div>
        </div>
        <p class="-mt-2 text-sm text-muted-foreground">Sent as HTTP sign-in (Basic auth), for example to a Jackett behind a password.</p>
        <div class="flex flex-col gap-2">
          <Label for="indexer-cookie">Cookie</Label>
          <div class="flex gap-2">
            <Input id="indexer-cookie" v-model="form.cookie" autocomplete="off" spellcheck="false" class="h-11 min-w-0 flex-1 font-mono text-sm" :placeholder="editing?.cookie_set ? 'Saved' : 'uid=…; pass=…'" />
            <Button v-if="editing?.cookie_set" type="button" variant="ghost" class="h-11" @click="forget('cookie')">Remove</Button>
          </div>
          <p class="text-sm text-muted-foreground">Sent only to this site, never to other sites its results link to.</p>
        </div>
        <div class="flex flex-col gap-3">
          <p class="text-sm font-medium">Keep sharing downloads from this site until</p>
          <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
            <label class="flex items-center gap-2">shared <Input v-model="form.seed_ratio" type="number" min="0" max="100" step="0.1" placeholder="—" class="h-10 w-24" aria-label="Minimum share ratio" /> times its size</label>
            <label class="flex items-center gap-2">and for <Input v-model="form.seed_hours" type="number" min="0" max="8760" placeholder="—" class="h-10 w-24" aria-label="Minimum seeding hours" /> hours</label>
          </div>
          <p class="text-sm text-muted-foreground">Both are needed before sharing stops. Leave empty to use the Downloads settings.</p>
        </div>
      </fieldset>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <div class="flex gap-2">
        <Button type="submit">{{ editing ? 'Save and test' : 'Add and test' }}</Button>
        <Button type="button" variant="ghost" @click="adding = false">Cancel</Button>
      </div>
    </form>
    <Button v-else variant="secondary" class="mt-6" @click="startAdding"><Plus /> Add an indexer</Button>

    <form v-if="advanced" class="mt-10 flex flex-col gap-3 border-t pt-8" @submit.prevent="saveSolver">
      <Label for="solver-url">Challenge solver</Label>
      <div class="flex gap-3">
        <Input id="solver-url" v-model="solverUrl" type="url" placeholder="http://localhost:8191" spellcheck="false" class="h-11" />
        <Button type="submit" variant="secondary" class="h-11">Save</Button>
      </div>
      <p class="text-sm text-muted-foreground">
        A FlareSolverr-compatible service you run. When a site shows a “checking your browser” page, Lithium asks it to get through, then reuses the result for 30 minutes. It sees the addresses Lithium visits, API keys included. Leave empty to turn it off.
      </p>
    </form>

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
          <Button v-if="r.download && r.protocol === 'torrent'" type="button" variant="secondary" size="sm" @click="grabbing = r">Grab</Button>
          <span v-if="r.decision" class="w-full text-xs" :class="r.decision.accepted ? 'text-success' : 'text-muted-foreground'">
            {{ r.decision.accepted ? `Accepted · ${r.decision.quality}` : r.decision.rejections.join(' · ') }}
          </span>
        </li>
      </ul>
    </form>
    <DownloadDestinationDialog v-model:open="grabbingOpen" :name="grabbing?.title ?? ''" skip-label="Download without adding" confirm-label="Download" @choose="grab" />
  </SettingsLayout>
</template>
