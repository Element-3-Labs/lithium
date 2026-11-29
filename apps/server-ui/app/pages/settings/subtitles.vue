<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { toast } from 'vue-sonner'

useHead({ title: 'Subtitles · Lithium' })
const api = useApi()
const settings = ref<Schemas['SubtitleSettings'] | null>(null)
const key = ref('')
const account = reactive({ username: '', password: '' })
const languages = ref<string[]>([])
const error = ref('')
const languageChoices = PREFERRED_LANGUAGES.map((code) => ({ code, name: languageName(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name))

onMounted(async () => {
  settings.value = await unwrap(api.GET('/api/v1/settings/subtitles'))
  account.username = settings.value.username ?? ''
  languages.value = [...settings.value.languages]
})

async function save(body: Schemas['UpdateSubtitleSettings'], message = 'Saved.') {
  error.value = ''
  try {
    settings.value = await unwrap(api.PUT('/api/v1/settings/subtitles', { body }))
    key.value = ''
    account.password = ''
    toast.success(message)
  } catch (e) {
    error.value = (e as Error).message
  }
}
</script>

<template>
  <SettingsLayout title="Subtitles" description="Find subtitles on OpenSubtitles from the player, and get them automatically for new downloads.">
    <form class="flex flex-col gap-4" @submit.prevent="save({ api_key: key.trim() })">
      <h3 class="font-semibold">OpenSubtitles</h3>
      <p class="text-muted-foreground">
        <template v-if="settings?.api_key_set">A key is saved. Paste a new one to replace it.</template>
        <template v-else>Searching needs a free API key. <a href="https://www.opensubtitles.com/en/consumers" target="_blank" rel="noopener" class="text-primary underline underline-offset-4">Create one on OpenSubtitles</a>, then paste it here.</template>
      </p>
      <div class="flex gap-3">
        <Input v-model="key" aria-label="OpenSubtitles API key" :placeholder="settings?.api_key_set ? 'Saved key (hidden)' : 'Paste your key'" autocomplete="off" spellcheck="false" class="h-11" />
        <Button type="submit" class="h-11" :disabled="!key.trim()">Save key</Button>
      </div>
      <Button v-if="settings?.api_key_set" type="button" variant="ghost" class="self-start text-danger hover:text-danger" @click="save({ api_key: '' })">Remove key</Button>
    </form>

    <form class="mt-10 flex flex-col gap-4 border-t pt-10" @submit.prevent="save({ username: account.username.trim(), password: account.password || undefined })">
      <h3 class="font-semibold">Account <span class="font-normal text-muted-foreground">(optional)</span></h3>
      <p class="text-sm text-muted-foreground">Without an account, OpenSubtitles allows a few downloads a day. Your account raises that limit. The password stays on this server and is never shown again.</p>
      <div class="flex flex-wrap gap-3">
        <Input v-model="account.username" aria-label="OpenSubtitles username" placeholder="Username" autocomplete="off" class="h-11 min-w-0 flex-1" />
        <Input v-model="account.password" type="password" aria-label="OpenSubtitles password" :placeholder="settings?.password_set ? 'Saved password (hidden)' : 'Password'" autocomplete="new-password" class="h-11 min-w-0 flex-1" />
        <Button type="submit" variant="secondary" class="h-11">Save account</Button>
      </div>
      <Button v-if="settings?.username" type="button" variant="ghost" class="self-start text-danger hover:text-danger" @click="save({ username: '' }, 'Account removed.')">Remove account</Button>
    </form>

    <form class="mt-10 flex flex-col gap-4 border-t pt-10" @submit.prevent="save({ languages }, 'Saved. New downloads get these subtitles when they’re missing.')">
      <h3 class="font-semibold">Get automatically</h3>
      <p class="text-sm text-muted-foreground">When a movie or episode arrives, Lithium downloads subtitles in these languages if the file doesn't have them. Only subtitles made for that exact file or title are taken.</p>
      <fieldset class="flex flex-wrap gap-2">
        <legend class="sr-only">Languages</legend>
        <label v-for="l in languageChoices" :key="l.code" class="cursor-pointer rounded-full border px-4 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-surface-raised has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-ring">
          <input v-model="languages" type="checkbox" :value="l.code" class="sr-only" />{{ l.name }}
        </label>
      </fieldset>
      <p v-if="!settings?.api_key_set && languages.length" class="text-sm text-warning">This needs the API key above.</p>
      <Button type="submit" variant="secondary" class="self-start">Save languages</Button>
    </form>
    <p v-if="error" class="mt-4 text-sm text-danger" role="alert">{{ error }}</p>
  </SettingsLayout>
</template>
