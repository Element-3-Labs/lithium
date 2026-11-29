<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { toast } from 'vue-sonner'

/** Add a library, or edit one (name and folders). */
const props = defineProps<{ library?: Schemas['Library'] }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ saved: [library: Schemas['Library']] }>()
const api = useApi()

const kind = ref<Schemas['LibraryKind']>('movies')
const name = ref('Movies')
const folders = ref<string[]>([])
const error = ref('')
const saving = ref(false)

watch(open, (isOpen) => {
  if (!isOpen) return
  kind.value = props.library?.kind ?? 'movies'
  name.value = props.library?.name ?? 'Movies'
  folders.value = [...(props.library?.folders ?? [])]
  error.value = ''
})

async function save() {
  if (!folders.value.length) {
    error.value = 'Choose at least one folder.'
    return
  }
  saving.value = true
  error.value = ''
  try {
    const saved = props.library
      ? await unwrap(api.PATCH('/api/v1/libraries/{id}', { params: { path: { id: props.library.id } }, body: { name: name.value, folders: folders.value } }))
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
      </form>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <DialogFooter>
        <Button variant="ghost" @click="open = false">Cancel</Button>
        <Button type="submit" form="library-form" :disabled="saving">{{ library ? 'Save' : 'Add library' }}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
