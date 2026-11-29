<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { CircleAlert, CircleCheck, CircleX, Copy } from '@lucide/vue'
import { toast } from 'vue-sonner'

useHead({ title: 'Server · Lithium' })
const api = useApi()
const { serverName } = useSession()
const advanced = useAdvanced()
const settings = ref<Schemas['ServerSettings'] | null>(null)
const name = ref('')
const publicName = ref('')
const error = ref('')
const busy = ref(false)

const status = computed(() => {
  switch (settings.value?.public_name_status) {
    case 'verified':
      return { icon: CircleCheck, tone: 'text-success', text: 'Verified. This name points to this server.' }
    case 'mismatch':
      return { icon: CircleX, tone: 'text-danger', text: 'The record points to a different Lithium server. Replace its value with the one below.' }
    case 'missing':
      return { icon: CircleAlert, tone: 'text-warning', text: 'Not verified yet. Add this record where you manage the domain’s DNS. It can take up to an hour to show up.' }
    case 'unreachable':
      return { icon: CircleAlert, tone: 'text-warning', text: 'Lithium couldn’t reach DNS to check. It tries again every 6 hours, or check now.' }
    default:
      return null
  }
})

function apply(next: Schemas['ServerSettings']) {
  settings.value = next
  name.value = next.name
  publicName.value = next.public_name ?? ''
  serverName.value = next.name
}

onMounted(async () => apply(await unwrap(api.GET('/api/v1/settings/server'))))

async function save(body: Schemas['UpdateServerSettings'], done: string) {
  busy.value = true
  error.value = ''
  try {
    apply(await unwrap(api.PUT('/api/v1/settings/server', { body })))
    toast.success(done)
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}

async function verify() {
  busy.value = true
  try {
    apply(await unwrap(api.POST('/api/v1/settings/server/verify')))
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}

async function copy(text: string) {
  if (await copyText(text)) toast.success('Copied.')
  else toast('Select the text and press Ctrl+C (or ⌘C) to copy it.')
}
</script>

<template>
  <SettingsLayout title="Server" description="How this server is named for the people who use it and the apps that find it.">
    <form class="flex flex-col gap-3" @submit.prevent="save({ name }, 'Server renamed.')">
      <Label for="server-name">Server name</Label>
      <p class="text-sm text-muted-foreground">Shown in apps and on invites, like “Den” or “Our movies”.</p>
      <div class="flex gap-3">
        <Input id="server-name" v-model="name" required maxlength="100" class="h-11" />
        <Button type="submit" variant="secondary" class="h-11" :disabled="busy || name.trim() === settings?.name">Save</Button>
      </div>
    </form>

    <form class="mt-10 flex flex-col gap-3 border-t pt-10" @submit.prevent="save({ public_name: publicName }, publicName ? 'Public name saved.' : 'Public name removed.')">
      <Label for="public-name">Public name</Label>
      <p class="text-sm text-muted-foreground">A domain you own, so people can reach this server by name. Lithium proves it’s yours with one DNS record. No account anywhere.</p>
      <div class="flex gap-3">
        <Input id="public-name" v-model="publicName" placeholder="den.example.com" autocomplete="off" spellcheck="false" autocapitalize="off" class="h-11" />
        <Button type="submit" variant="secondary" class="h-11" :disabled="busy || publicName.trim() === (settings?.public_name ?? '')">Save</Button>
      </div>
    </form>

    <div v-if="settings?.public_name && status" class="mt-6 flex flex-col gap-5">
      <p class="flex items-start gap-3" role="status">
        <component :is="status.icon" class="mt-0.5 size-5 shrink-0" :class="status.tone" aria-hidden="true" />
        <span>{{ status.text }}</span>
      </p>
      <dl v-if="settings.public_name_status !== 'verified'" class="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 rounded-lg bg-surface-raised p-5 text-sm">
        <dt class="text-muted-foreground">Type</dt>
        <dd class="col-span-2 font-mono">TXT</dd>
        <dt class="text-muted-foreground">Name</dt>
        <dd class="font-mono break-all">{{ settings.dns_record_name }}</dd>
        <Button variant="ghost" size="icon" :aria-label="`Copy record name ${settings.dns_record_name}`" @click="copy(settings.dns_record_name ?? '')"><Copy /></Button>
        <dt class="text-muted-foreground">Value</dt>
        <dd class="font-mono break-all">{{ settings.dns_record_value }}</dd>
        <Button variant="ghost" size="icon" aria-label="Copy record value" @click="copy(settings.dns_record_value)"><Copy /></Button>
      </dl>
      <div class="flex flex-wrap items-center gap-3">
        <Button variant="secondary" :disabled="busy" @click="verify">Check again</Button>
        <span v-if="settings.public_name_checked_at" class="text-sm text-muted-foreground">Checked {{ timeAgo(settings.public_name_checked_at) }}</span>
      </div>
    </div>

    <div v-if="advanced && settings" class="mt-10 flex flex-col gap-2 border-t pt-10">
      <h3 class="font-semibold">Server key</h3>
      <p class="text-sm text-muted-foreground">Identifies this server to apps and other servers. It never changes; back up <code class="font-mono">identity.key</code> in the data folder to keep it.</p>
      <p class="font-mono text-sm break-all">{{ settings.public_key }}</p>
    </div>
    <p v-if="error" class="mt-4 text-sm text-danger" role="alert">{{ error }}</p>
  </SettingsLayout>
</template>
