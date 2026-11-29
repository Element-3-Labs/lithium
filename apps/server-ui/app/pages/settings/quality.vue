<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { Plus } from '@lucide/vue'
import { toast } from 'vue-sonner'

useHead({ title: 'Quality profiles · Lithium' })
const api = useApi()
const profiles = ref<Schemas['QualityProfile'][]>([])
const ladder = ref<Schemas['QualityLevel'][]>([])
const editing = ref<Schemas['QualityProfile'] | 'new' | null>(null)
const error = ref('')
const form = reactive({
  name: '',
  qualities: [] as string[],
  cutoff: '',
  languages: [] as string[],
  min_mb_per_hour: null as number | null,
  max_mb_per_hour: null as number | null,
  min_seeders: 1,
  preferred: '',
  rejected: '',
})
const languageChoices = PREFERRED_LANGUAGES.map((code) => ({ code, name: languageName(code) ?? code }))
const label = (id: string) => ladder.value.find((q) => q.id === id)?.label ?? id

async function load() {
  ;[profiles.value, ladder.value] = await Promise.all([unwrap(api.GET('/api/v1/quality-profiles')), unwrap(api.GET('/api/v1/qualities'))])
}
onMounted(load)

function edit(profile: Schemas['QualityProfile'] | 'new') {
  const p = profile === 'new' ? null : profile
  Object.assign(form, {
    name: p?.name ?? '',
    qualities: [...(p?.qualities ?? ['webdl-1080p', 'bluray-1080p'])],
    cutoff: p?.cutoff ?? 'bluray-1080p',
    languages: [...(p?.languages ?? [])],
    min_mb_per_hour: p?.min_mb_per_hour ?? null,
    max_mb_per_hour: p?.max_mb_per_hour ?? null,
    min_seeders: p?.min_seeders ?? 1,
    preferred: (p?.preferred ?? []).map((t) => `${t.term} = ${t.score}`).join('\n'),
    rejected: (p?.rejected ?? []).join(', '),
  })
  error.value = ''
  editing.value = profile
}

async function save() {
  error.value = ''
  const body = {
    ...form,
    preferred: form.preferred
      .split('\n')
      .map((line) => line.split('='))
      .filter(([term]) => term?.trim())
      .map(([term, score]) => ({ term: term!.trim(), score: Number(score ?? 10) || 10 })),
    rejected: form.rejected.split(',').map((t) => t.trim()).filter(Boolean),
  }
  try {
    if (editing.value === 'new') await unwrap(api.POST('/api/v1/quality-profiles', { body }))
    else if (editing.value) await unwrap(api.PUT('/api/v1/quality-profiles/{id}', { params: { path: { id: editing.value.id } }, body }))
    editing.value = null
    toast.success('Profile saved.')
    await load()
  } catch (e) {
    error.value = (e as Error).message
  }
}

async function remove(profile: Schemas['QualityProfile']) {
  try {
    await unwrap(api.DELETE('/api/v1/quality-profiles/{id}', { params: { path: { id: profile.id } } }))
    toast.success(`${profile.name} removed.`)
    await load()
  } catch (e) {
    toast.error((e as Error).message)
  }
}

watch(
  () => [...form.qualities],
  (allowed) => {
    if (allowed.length && !allowed.includes(form.cutoff)) form.cutoff = allowed.at(-1)!
  },
)
const allowedInOrder = computed(() => ladder.value.filter((q) => form.qualities.includes(q.id)))
</script>

<template>
  <SettingsLayout title="Quality profiles" description="What Lithium grabs: which qualities, which languages, how big, and when a file is good enough to stop upgrading.">
    <ul class="flex flex-col gap-2">
      <li v-for="profile in profiles" :key="profile.id" class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-background px-5 py-4">
        <div class="min-w-0 flex-1">
          <p class="font-medium">{{ profile.name }}</p>
          <p class="text-sm text-muted-foreground">
            {{ profile.qualities.map(label).join(', ') }} · stops at {{ label(profile.cutoff) }}<template v-if="profile.languages.length"> · {{ profile.languages.map((l) => languageName(l)).join(', ') }}</template>
          </p>
          <p v-if="profile.used_by" class="text-sm text-muted-foreground">Used by {{ plural(profile.used_by, 'library', 'libraries') }}</p>
        </div>
        <Button variant="secondary" size="sm" @click="edit(profile)">Edit</Button>
        <Button v-if="!profile.used_by" variant="ghost" size="sm" class="text-danger hover:text-danger" @click="remove(profile)">Remove</Button>
      </li>
    </ul>
    <Button v-if="!editing" variant="secondary" class="mt-6" @click="edit('new')"><Plus /> New profile</Button>

    <form v-if="editing" class="mt-8 flex flex-col gap-6 border-t pt-8" @submit.prevent="save">
      <h3 class="font-semibold">{{ editing === 'new' ? 'New profile' : `Edit ${editing.name}` }}</h3>
      <div class="flex flex-col gap-2">
        <Label for="profile-name">Name</Label>
        <Input id="profile-name" v-model="form.name" required maxlength="60" class="h-11" />
      </div>
      <fieldset class="flex flex-col gap-1">
        <legend class="mb-2 text-sm font-medium">Allowed qualities <span class="font-normal text-muted-foreground">(lowest first)</span></legend>
        <label v-for="q in ladder" :key="q.id" class="flex cursor-pointer items-center gap-3 rounded-md px-1 py-1.5">
          <input v-model="form.qualities" type="checkbox" :value="q.id" class="size-4 accent-[var(--primary)]" />{{ q.label }}
        </label>
      </fieldset>
      <div class="flex flex-col gap-2">
        <Label for="profile-cutoff">Stop upgrading at</Label>
        <select id="profile-cutoff" v-model="form.cutoff" class="h-11 rounded-md border bg-transparent px-3 text-base md:text-sm">
          <option v-for="q in allowedInOrder" :key="q.id" :value="q.id">{{ q.label }}</option>
        </select>
      </div>
      <fieldset class="flex flex-col gap-2">
        <legend class="mb-2 text-sm font-medium">Audio languages <span class="font-normal text-muted-foreground">(none checked accepts any; MULTi releases always count)</span></legend>
        <div class="flex flex-wrap gap-x-5 gap-y-1">
          <label v-for="l in languageChoices" :key="l.code" class="flex cursor-pointer items-center gap-2 py-1 text-sm">
            <input v-model="form.languages" type="checkbox" :value="l.code" class="size-4 accent-[var(--primary)]" />{{ l.name }}
          </label>
        </div>
      </fieldset>
      <div class="flex flex-wrap gap-4">
        <div class="flex flex-col gap-2">
          <Label for="profile-min">Smallest (MB per hour)</Label>
          <Input id="profile-min" :model-value="form.min_mb_per_hour ?? ''" type="number" min="0" class="h-11 w-44" @update:model-value="(v) => (form.min_mb_per_hour = v === '' ? null : Number(v))" />
        </div>
        <div class="flex flex-col gap-2">
          <Label for="profile-max">Largest (MB per hour)</Label>
          <Input id="profile-max" :model-value="form.max_mb_per_hour ?? ''" type="number" min="0" class="h-11 w-44" @update:model-value="(v) => (form.max_mb_per_hour = v === '' ? null : Number(v))" />
        </div>
        <div class="flex flex-col gap-2">
          <Label for="profile-seeders">Fewest seeders</Label>
          <Input id="profile-seeders" v-model.number="form.min_seeders" type="number" min="0" class="h-11 w-32" />
        </div>
      </div>
      <div class="flex flex-col gap-2">
        <Label for="profile-preferred">Preferred words <span class="font-normal text-muted-foreground">(one per line, “word = points”)</span></Label>
        <textarea id="profile-preferred" v-model="form.preferred" rows="3" placeholder="Atmos = 30&#10;HDR10+ = 20" class="rounded-md border bg-transparent px-3 py-2 text-base md:text-sm" />
      </div>
      <div class="flex flex-col gap-2">
        <Label for="profile-rejected">Rejected words <span class="font-normal text-muted-foreground">(comma separated)</span></Label>
        <Input id="profile-rejected" v-model="form.rejected" placeholder="HC, Hardcoded" class="h-11" />
      </div>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <div class="flex gap-2">
        <Button type="submit">Save profile</Button>
        <Button type="button" variant="ghost" @click="editing = null">Cancel</Button>
      </div>
    </form>
  </SettingsLayout>
</template>
