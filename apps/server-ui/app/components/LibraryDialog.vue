<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { toast } from 'vue-sonner'

/** Add a library, or edit one (name, folders, artwork and info). */
const props = defineProps<{ library?: Schemas['Library'] }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ saved: [library: Schemas['Library']] }>()
const api = useApi()

const kind = ref<Schemas['LibraryKind']>('movies')
const name = ref('Movies')
const folders = ref<string[]>([])
const storage = ref<Schemas['ArtworkStorage']>('cache')
const quality = ref<number | null>(85)
const writeNfo = ref(false)
const qualityProfile = ref<number | null>(null)
const renameImports = ref(false)
const replaceUpgrades = ref(false)
/** This library's own naming, instead of the server's (Settings → Downloads). */
const ownNaming = ref(false)
const template = ref('')
const serverTemplate = ref('')
const templateKind = computed(() => (kind.value === 'movies' ? 'movie' : 'show'))
const qualityProfiles = ref<Schemas['QualityProfile'][]>([])
const error = ref('')
const saving = ref(false)
/** Writing into the owner's folders needs a yes first. */
const confirming = ref(false)
const confirmBox = ref<HTMLElement | null>(null)
watch(confirming, async (shown) => {
  if (!shown) return
  await nextTick()
  confirmBox.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  confirmBox.value?.querySelector('button')?.focus()
})
const addsFiles = computed(
  () => !!props.library && ((storage.value === 'media' && props.library.artwork_storage !== 'media') || (writeNfo.value && !props.library.write_nfo)),
)
const removesFiles = computed(() => !!props.library && replaceUpgrades.value && !props.library.replace_upgrades)
const downloads = computed(() => kind.value === 'movies' || kind.value === 'shows')

// Immediate: the edit dialog is mounted already open.
watch(open, (isOpen) => {
  if (!isOpen) return
  kind.value = props.library?.kind ?? 'movies'
  name.value = props.library?.name ?? 'Movies'
  folders.value = [...(props.library?.folders ?? [])]
  storage.value = props.library?.artwork_storage ?? 'cache'
  quality.value = props.library ? (props.library.artwork_quality ?? null) : 85
  writeNfo.value = props.library?.write_nfo ?? false
  qualityProfile.value = props.library?.quality_profile_id ?? null
  renameImports.value = props.library?.rename_imports ?? false
  replaceUpgrades.value = props.library?.replace_upgrades ?? false
  const own = kind.value === 'movies' ? props.library?.movie_template : props.library?.episode_template
  ownNaming.value = !!own
  template.value = own ?? ''
  if (props.library) {
    unwrap(api.GET('/api/v1/quality-profiles')).then((p) => (qualityProfiles.value = p))
    unwrap(api.GET('/api/v1/settings/downloads')).then((s) => {
      serverTemplate.value = kind.value === 'movies' ? s.movie_template : s.episode_template
      if (!template.value) template.value = serverTemplate.value
    })
  }
  error.value = ''
  confirming.value = false
}, { immediate: true })

async function save() {
  if (!folders.value.length) {
    error.value = 'Choose at least one folder.'
    return
  }
  if ((addsFiles.value || removesFiles.value) && !confirming.value) {
    confirming.value = true
    return
  }
  confirming.value = false
  saving.value = true
  error.value = ''
  try {
    const saved = props.library
      ? await unwrap(
          api.PATCH('/api/v1/libraries/{id}', {
            params: { path: { id: props.library.id } },
            body: {
              name: name.value,
              folders: folders.value,
              artwork_storage: storage.value,
              artwork_quality: quality.value,
              write_nfo: writeNfo.value,
              quality_profile_id: qualityProfile.value ?? undefined,
              rename_imports: renameImports.value,
              replace_upgrades: replaceUpgrades.value,
              ...(downloads.value ? { [`${templateKind.value === 'movie' ? 'movie' : 'episode'}_template`]: ownNaming.value ? template.value : null } : {}),
            },
          }),
        )
      : await unwrap(api.POST('/api/v1/libraries', { body: { name: name.value, kind: kind.value, folders: folders.value } }))
    toast.success(props.library ? 'Library saved.' : `${saved.name} added. Lithium is looking through it now.`)
    emit('saved', saved)
    open.value = false
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-h-[90dvh] overflow-y-auto p-8 sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle class="text-xl">{{ library ? `Edit ${library.name}` : 'Add a library' }}</DialogTitle>
        <DialogDescription>
          {{ library ? 'Change its name or the folders it reads.' : 'Pick what kind of media it holds and the folder it lives in.' }}
        </DialogDescription>
      </DialogHeader>
      <form id="library-form" class="py-2" @submit.prevent="save">
        <LibraryFields v-model:kind="kind" v-model:name="name" v-model:folders="folders" :kind-locked="!!library" />
        <fieldset v-if="library && downloads" class="mt-6 flex flex-col gap-4 border-t pt-6">
          <legend class="sr-only">Downloads</legend>
          <h3 class="font-semibold" aria-hidden="true">Downloads</h3>
          <div v-if="qualityProfiles.length" class="flex flex-col gap-2">
            <Label for="library-quality">Quality profile for new downloads</Label>
            <select id="library-quality" v-model="qualityProfile" class="h-11 rounded-md border bg-transparent px-3 text-base md:text-sm">
              <option v-for="p in qualityProfiles" :key="p.id" :value="p.id">{{ p.name }}</option>
            </select>
          </div>
          <label class="flex cursor-pointer items-start gap-3">
            <input v-model="renameImports" type="checkbox" class="mt-1 size-4 accent-[var(--primary)]" />
            <span>Rename downloaded files<span class="block text-sm text-muted-foreground">Gives new downloads clean names and folders, like “Breaking Bad/Season 01/Breaking Bad - S01E02 - Cat’s in the Bag”. Files already here keep their names.</span></span>
          </label>
          <div v-if="renameImports" class="ml-7 flex flex-col gap-3">
            <label class="flex cursor-pointer items-center gap-3 text-sm">
              <input v-model="ownNaming" type="checkbox" class="size-4 accent-[var(--primary)]" /> Name this library its own way
            </label>
            <TemplateField v-if="ownNaming" id="library-template" v-model="template" :label="kind === 'movies' ? 'Movies' : 'Episodes'" :kind="templateKind" />
            <p v-else class="text-sm text-muted-foreground">
              Uses the server’s naming<template v-if="serverTemplate">: <span class="font-mono">{{ serverTemplate }}</span></template>.
              <NuxtLink to="/settings/downloads" class="underline underline-offset-4">Change it</NuxtLink>
            </p>
          </div>
          <label class="flex cursor-pointer items-start gap-3">
            <input v-model="replaceUpgrades" type="checkbox" class="mt-1 size-4 accent-[var(--primary)]" />
            <span>Remove the older version after an upgrade<span class="block text-sm text-muted-foreground">Only versions Lithium downloaded itself, and only if nobody changed them. Your own files are always kept.</span></span>
          </label>
        </fieldset>
        <ArtworkFields v-if="library" v-model:storage="storage" v-model:quality="quality" v-model:write-nfo="writeNfo" class="mt-6" />
      </form>
      <div v-if="confirming" ref="confirmBox" class="flex flex-col gap-3 rounded-lg border border-warning/60 bg-surface-raised p-5" role="alert">
        <p class="font-medium">{{ addsFiles ? 'Lithium will add files to these folders.' : 'Lithium will remove older versions it downloaded.' }}</p>
        <p class="text-sm text-muted-foreground">
          <template v-if="addsFiles">{{ [storage === 'media' ? 'Artwork such as poster.jpg and fanart.jpg' : '', writeNfo ? '.nfo files' : ''].filter(Boolean).join(' and ') }}, only where none exists. </template>
          <template v-if="removesFiles">When a better version of a movie or episode arrives, the older one Lithium downloaded is deleted. </template>
          Lithium never changes or removes files it didn’t add, or files you edited.
        </p>
        <div class="flex gap-2">
          <Button type="submit" form="library-form">{{ addsFiles ? 'Yes, add files' : 'Yes, remove older versions' }}</Button>
          <Button variant="ghost" @click="confirming = false">Not now</Button>
        </div>
      </div>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <DialogFooter>
        <Button variant="ghost" @click="open = false">Cancel</Button>
        <Button type="submit" form="library-form" :disabled="saving">{{ library ? 'Save' : 'Add library' }}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
