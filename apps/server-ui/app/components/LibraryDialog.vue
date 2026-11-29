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
  if (props.library) unwrap(api.GET('/api/v1/quality-profiles')).then((p) => (qualityProfiles.value = p))
  error.value = ''
  confirming.value = false
}, { immediate: true })

async function save() {
  if (!folders.value.length) {
    error.value = 'Choose at least one folder.'
    return
  }
  if (addsFiles.value && !confirming.value) {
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
 <div v-if="library && qualityProfiles.length" class="mt-6 flex flex-col gap-2 border-t pt-6">
          <Label for="library-quality">Quality profile for new downloads</Label>
          <select id="library-quality" v-model="qualityProfile" class="h-11 rounded-md border bg-transparent px-3 text-base md:text-sm">
            <option v-for="p in qualityProfiles" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>
        <ArtworkFields v-if="library" v-model:storage="storage" v-model:quality="quality" v-model:write-nfo="writeNfo" class="mt-6" />
      </form>
      <div v-if="confirming" ref="confirmBox" class="flex flex-col gap-3 rounded-lg border border-warning/60 bg-surface-raised p-5" role="alert">
        <p class="font-medium">Lithium will add files to these folders.</p>
        <p class="text-sm text-muted-foreground">
          {{ [storage === 'media' ? 'Artwork such as poster.jpg and fanart.jpg' : '', writeNfo ? '.nfo files' : ''].filter(Boolean).join(' and ') }}, only where none exists.
          Lithium never changes or removes files it didn’t add, or files you edited.
        </p>
        <div class="flex gap-2">
          <Button type="submit" form="library-form">Yes, add files</Button>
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
