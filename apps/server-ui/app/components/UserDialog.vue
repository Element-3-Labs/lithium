<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { toast } from 'vue-sonner'

/** Add a person, or edit one (name, role, password reset). */
const props = defineProps<{ user?: Schemas['User'] }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ saved: [] }>()
const api = useApi()
const { user: me } = useSession()

const form = reactive({ display_name: '', username: '', password: '', role: 'user' as 'user' | 'admin' })
const error = ref('')
const saving = ref(false)
const isOwner = computed(() => props.user?.role === 'owner')
/** People from another server have no password here and always just watch. */
const isRemote = computed(() => props.user?.kind === 'remote')

watch(open, (isOpen) => {
  if (!isOpen) return
  Object.assign(form, { display_name: props.user?.display_name ?? '', username: props.user?.username ?? '', password: '', role: props.user?.role === 'admin' ? 'admin' : 'user' })
  error.value = ''
})

async function save() {
  saving.value = true
  error.value = ''
  try {
    if (props.user) {
      await unwrap(
        api.PATCH('/api/v1/users/{id}', {
          params: { path: { id: props.user.id } },
          body: {
            display_name: form.display_name,
            role: isOwner.value || isRemote.value ? undefined : form.role,
            password: form.password || undefined,
          },
        }),
      )
      toast.success(form.password ? 'Saved. They’ll need to sign in again with the new password.' : 'Saved.')
    } else {
      await unwrap(api.POST('/api/v1/users', { body: { ...form } }))
      toast.success(`${form.display_name} can now sign in as “${form.username}”.`)
    }
    emit('saved')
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
    <DialogContent class="p-8 sm:max-w-lg">
      <DialogHeader>
        <DialogTitle class="text-xl">{{ user ? `Edit ${user.display_name}` : 'Add a person' }}</DialogTitle>
        <DialogDescription>{{ isRemote ? `${user?.display_name} signs in on ${user?.home_name}. You can change the name shown here.` : user ? 'Change their name, what they can do, or their password.' : 'They’ll sign in with this username and password.' }}</DialogDescription>
      </DialogHeader>
      <form id="user-form" class="flex flex-col gap-5 py-2" @submit.prevent="save">
        <div class="flex flex-col gap-2">
          <Label for="user-name">Name</Label>
          <Input id="user-name" v-model="form.display_name" required maxlength="100" class="h-11" />
        </div>
        <div v-if="!user" class="flex flex-col gap-2">
          <Label for="user-username">Username</Label>
          <Input id="user-username" v-model="form.username" required pattern="[A-Za-z0-9._\-]{1,64}" title="Letters, digits, dots, dashes or underscores" autocomplete="off" class="h-11" />
        </div>
        <div v-if="!isRemote" class="flex flex-col gap-2">
          <Label for="user-password">{{ user ? 'New password (optional)' : 'Password' }}</Label>
          <Input id="user-password" v-model="form.password" type="password" :required="!user" minlength="8" autocomplete="new-password" class="h-11" />
        </div>
        <fieldset v-if="!isOwner && !isRemote && user?.id !== me?.id" class="flex flex-col gap-2">
          <legend class="mb-2 text-sm font-medium">What they can do</legend>
          <label class="flex cursor-pointer items-start gap-3 rounded-md border p-4" :class="{ 'border-primary': form.role === 'user' }">
            <input v-model="form.role" type="radio" value="user" class="mt-1 accent-[var(--primary)]" />
            <span><span class="font-medium">Watch</span><span class="block text-sm text-muted-foreground">Sees the libraries you share with them.</span></span>
          </label>
          <label class="flex cursor-pointer items-start gap-3 rounded-md border p-4" :class="{ 'border-primary': form.role === 'admin' }">
            <input v-model="form.role" type="radio" value="admin" class="mt-1 accent-[var(--primary)]" />
            <span><span class="font-medium">Manage</span><span class="block text-sm text-muted-foreground">Sees everything and can manage libraries and people.</span></span>
          </label>
        </fieldset>
      </form>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <DialogFooter>
        <Button variant="ghost" @click="open = false">Cancel</Button>
        <Button type="submit" form="user-form" :disabled="saving">{{ user ? 'Save' : 'Add person' }}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
