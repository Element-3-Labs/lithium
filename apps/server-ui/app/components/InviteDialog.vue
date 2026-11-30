<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { Check, Copy } from '@lucide/vue'
import { toast } from 'vue-sonner'

/** Creates an invite link: what the person can do, which libraries, how long the link works. */
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ created: [] }>()
const api = useApi()
const { libraries, loaded, refresh } = useLibraries()

const form = reactive({ role: 'user' as 'user' | 'admin', library_ids: [] as number[], expires_in_days: 7, note: '' })
const link = ref('')
/** For a friend with their own Lithium server; empty for admin invites. */
const friendLink = ref('')
const friendCopied = ref(false)
const expiresAt = ref('')
const error = ref('')
const saving = ref(false)
const copied = ref(false)
const linkInput = ref<{ $el: HTMLInputElement } | null>(null)
const durations = [
  { days: 1, label: '1 day' },
  { days: 7, label: '1 week' },
  { days: 30, label: '30 days' },
]

// Immediate: the dialog can be mounted already open.
watch(open, async (isOpen) => {
  if (!isOpen) return
  if (!loaded.value) await refresh()
  Object.assign(form, { role: 'user', library_ids: libraries.value.map((l) => l.id), expires_in_days: 7, note: '' })
  link.value = ''
  friendLink.value = ''
  error.value = ''
  copied.value = false
  friendCopied.value = false
}, { immediate: true })

async function create() {
  saving.value = true
  error.value = ''
  try {
    const invite: Schemas['Invite'] = await unwrap(
      api.POST('/api/v1/invites', {
        body: { ...form, library_ids: form.role === 'admin' ? [] : form.library_ids, note: form.note.trim() || undefined },
      }),
    )
    link.value = inviteLink(window.location.origin, invite.code ?? '')
    friendLink.value = form.role === 'user' ? (invite.friend_link ?? '') : ''
    expiresAt.value = invite.expires_at
    emit('created')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    saving.value = false
  }
}

async function copyFriend(event: Event) {
  const input = (event.currentTarget as HTMLElement).parentElement?.querySelector('input') ?? undefined
  friendCopied.value = await copyText(friendLink.value, input)
  if (!friendCopied.value) toast('Link selected. Press Ctrl+C (or ⌘C) to copy it.')
}

async function copy() {
  copied.value = await copyText(link.value, linkInput.value?.$el)
  if (!copied.value) toast('Link selected. Press Ctrl+C (or ⌘C) to copy it.')
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="p-8 sm:max-w-lg">
      <DialogHeader>
        <DialogTitle class="text-xl">{{ link ? 'Send this link' : 'Invite someone' }}</DialogTitle>
        <DialogDescription>
          <template v-if="link">Whoever opens it picks their own username and password. It works once, and {{ expiresIn(expiresAt).toLowerCase() }}.</template>
          <template v-else>You get a link to send them. They choose their own username and password.</template>
        </DialogDescription>
      </DialogHeader>

      <div v-if="link" class="flex flex-col gap-3 py-2">
        <Label for="invite-link">Invite link</Label>
        <div class="flex gap-3">
          <Input id="invite-link" ref="linkInput" :model-value="link" readonly class="h-11 font-mono text-sm" @focus="($event.target as HTMLInputElement).select()" />
          <Button class="h-11" @click="copy"><component :is="copied ? Check : Copy" /> {{ copied ? 'Copied' : 'Copy' }}</Button>
        </div>
        <p class="text-sm text-muted-foreground">For people at home: it opens this server’s address in a browser.</p>
        <template v-if="friendLink">
          <Label for="friend-link" class="mt-4">Or, for a friend with their own Lithium server</Label>
          <div class="flex gap-3">
            <Input id="friend-link" :model-value="friendLink" readonly class="h-11 font-mono text-sm" @focus="($event.target as HTMLInputElement).select()" />
            <Button variant="secondary" class="h-11" @click="copyFriend"><component :is="friendCopied ? Check : Copy" /> {{ friendCopied ? 'Copied' : 'Copy' }}</Button>
          </div>
          <p class="text-sm text-muted-foreground">They paste it in Settings → Shared with me on their own server, and keep their own account. Either link works once.</p>
        </template>
      </div>

      <form v-else id="invite-form" class="flex flex-col gap-6 py-2" @submit.prevent="create">
        <div class="flex flex-col gap-2">
          <Label for="invite-note">Who is it for? <span class="font-normal text-muted-foreground">(optional)</span></Label>
          <Input id="invite-note" v-model="form.note" maxlength="100" placeholder="Sam" autocomplete="off" class="h-11" />
        </div>
        <fieldset class="flex flex-col gap-2">
          <legend class="mb-2 text-sm font-medium">What they can do</legend>
          <label class="flex cursor-pointer items-start gap-3 rounded-md border p-4" :class="{ 'border-primary': form.role === 'user' }">
            <input v-model="form.role" type="radio" value="user" class="mt-1 accent-[var(--primary)]" />
            <span><span class="font-medium">Watch</span><span class="block text-sm text-muted-foreground">Sees the libraries you pick below.</span></span>
          </label>
          <label class="flex cursor-pointer items-start gap-3 rounded-md border p-4" :class="{ 'border-primary': form.role === 'admin' }">
            <input v-model="form.role" type="radio" value="admin" class="mt-1 accent-[var(--primary)]" />
            <span><span class="font-medium">Manage</span><span class="block text-sm text-muted-foreground">Sees everything and can manage libraries and people.</span></span>
          </label>
        </fieldset>
        <fieldset v-if="form.role === 'user'" class="flex flex-col gap-1">
          <legend class="mb-2 text-sm font-medium">Libraries they’ll see</legend>
          <p v-if="!libraries.length" class="text-sm text-muted-foreground">You have no libraries yet. You can share them later from each library’s menu.</p>
          <label v-for="library in libraries" :key="library.id" class="flex cursor-pointer items-center gap-3 rounded-md px-1 py-2">
            <input v-model="form.library_ids" type="checkbox" :value="library.id" class="size-4 accent-[var(--primary)]" />
            {{ library.name }}
          </label>
        </fieldset>
        <fieldset class="flex flex-col gap-2">
          <legend class="mb-2 text-sm font-medium">Link works for</legend>
          <div class="flex flex-wrap gap-2">
            <label v-for="d in durations" :key="d.days" class="cursor-pointer rounded-full border px-4 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-surface-raised has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-ring">
              <input v-model="form.expires_in_days" type="radio" :value="d.days" class="sr-only" />{{ d.label }}
            </label>
          </div>
        </fieldset>
      </form>

      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <DialogFooter>
        <template v-if="link"><Button @click="open = false">Done</Button></template>
        <template v-else>
          <Button variant="ghost" @click="open = false">Cancel</Button>
          <Button type="submit" form="invite-form" :disabled="saving">Create link</Button>
        </template>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
