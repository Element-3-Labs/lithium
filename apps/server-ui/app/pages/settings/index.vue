<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { toast } from 'vue-sonner'

useHead({ title: 'Settings · Lithium' })
const api = useApi()
const { user } = useSession()
const isLocal = computed(() => user.value?.kind !== 'remote')
const profile = reactive({ display_name: '', email: '' })
const languages = reactive({ audio_language: '', subtitle_mode: 'forced' as Schemas['SubtitleMode'], subtitle_language: '' })
const passwords = reactive({ current_password: '', new_password: '' })
const pin = reactive({ pin: '', password: '', open: false })
const errors = reactive({ profile: '', password: '', pin: '' })
const languageChoices = PREFERRED_LANGUAGES.map((code) => ({ code, name: languageName(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name))

watchEffect(() => {
  if (!user.value) return
  Object.assign(profile, { display_name: user.value.display_name, email: user.value.email ?? '' })
  Object.assign(languages, {
    audio_language: user.value.audio_language ?? '',
    subtitle_mode: user.value.subtitle_mode,
    subtitle_language: user.value.subtitle_language ?? '',
  })
})

async function reload() {
  user.value = await unwrap(api.GET('/api/v1/me'))
}

async function saveProfile() {
  errors.profile = ''
  try {
    user.value = await unwrap(api.PATCH('/api/v1/me', { body: { display_name: profile.display_name, email: isLocal.value ? profile.email : undefined } }))
    toast.success('Saved.')
  } catch (e) {
    errors.profile = (e as Error).message
  }
}

async function saveLanguages() {
  user.value = await unwrap(api.PATCH('/api/v1/me', { body: { ...languages } }))
  toast.success('Language preferences saved. They apply the next time you play something.')
}

async function changePassword() {
  errors.password = ''
  try {
    await unwrap(api.PUT('/api/v1/me/password', { body: passwords }))
    Object.assign(passwords, { current_password: '', new_password: '' })
    toast.success('Password changed. Your other devices were signed out.')
  } catch (e) {
    errors.password = (e as ApiError).status === 403 ? 'Your current password isn’t right.' : (e as Error).message
  }
}

async function savePin(remove = false) {
  errors.pin = ''
  try {
    if (remove) await unwrap(api.DELETE('/api/v1/me/pin', { body: { password: pin.password } }))
    else await unwrap(api.PUT('/api/v1/me/pin', { body: { pin: pin.pin, password: pin.password } }))
    Object.assign(pin, { pin: '', password: '', open: false })
    await reload()
    toast.success(remove ? 'PIN removed. You’re no longer on the profile switcher.' : 'PIN saved. You can now switch to your profile on shared screens.')
  } catch (e) {
    errors.pin = (e as ApiError).status === 403 ? 'Your password isn’t right.' : (e as Error).message
  }
}
</script>

<template>
  <SettingsLayout title="Your account" description="How you appear to others, how things play for you, and how you sign in.">
    <section aria-labelledby="photo-heading" class="flex flex-col gap-4">
      <h3 id="photo-heading" class="font-semibold">Photo</h3>
      <AvatarPicker v-if="user" :name="user.display_name" :seed="user.uid" :url="user.avatar_url" endpoint="/api/v1/me/avatar" @changed="reload" />
    </section>

    <form class="mt-10 flex flex-col gap-5 border-t pt-10" @submit.prevent="saveProfile">
      <div class="flex flex-col gap-2">
        <Label for="account-name">Name</Label>
        <Input id="account-name" v-model="profile.display_name" required maxlength="100" class="h-11" />
      </div>
      <div v-if="isLocal" class="flex flex-col gap-2">
        <Label for="account-email">Email <span class="font-normal text-muted-foreground">(optional)</span></Label>
        <Input id="account-email" v-model="profile.email" type="email" maxlength="254" autocomplete="email" class="h-11" />
        <p class="text-sm text-muted-foreground">Only you and the people who manage this server can see it.</p>
      </div>
      <p v-if="errors.profile" class="text-sm text-danger" role="alert">{{ errors.profile }}</p>
      <Button type="submit" variant="secondary" class="self-start">Save</Button>
    </form>

    <form class="mt-10 flex flex-col gap-5 border-t pt-10" @submit.prevent="saveLanguages">
      <h3 class="font-semibold">Languages</h3>
      <div class="flex flex-col gap-2">
        <Label for="audio-language">Audio</Label>
        <select id="audio-language" v-model="languages.audio_language" class="h-11 rounded-md border bg-transparent px-3 text-base md:text-sm">
          <option value="">Same as the file</option>
          <option v-for="l in languageChoices" :key="l.code" :value="l.code">{{ l.name }}</option>
        </select>
        <p class="text-sm text-muted-foreground">Plays this language when a file has it.</p>
      </div>
      <fieldset class="flex flex-col gap-2">
        <legend class="mb-2 text-sm font-medium">Subtitles</legend>
        <label v-for="mode in [{ value: 'off', label: 'Off' }, { value: 'forced', label: 'Only for foreign dialogue and signs' }, { value: 'always', label: 'Always' }]" :key="mode.value" class="flex cursor-pointer items-center gap-3 py-1">
          <input v-model="languages.subtitle_mode" type="radio" :value="mode.value" class="accent-[var(--primary)]" />{{ mode.label }}
        </label>
      </fieldset>
      <div v-if="languages.subtitle_mode === 'always'" class="flex flex-col gap-2">
        <Label for="subtitle-language">Subtitle language</Label>
        <select id="subtitle-language" v-model="languages.subtitle_language" required class="h-11 rounded-md border bg-transparent px-3 text-base md:text-sm">
          <option value="" disabled>Choose a language</option>
          <option v-for="l in languageChoices" :key="l.code" :value="l.code">{{ l.name }}</option>
        </select>
      </div>
      <Button type="submit" variant="secondary" class="self-start">Save languages</Button>
    </form>

    <section v-if="isLocal" aria-labelledby="pin-heading" class="mt-10 flex flex-col gap-4 border-t pt-10">
      <h3 id="pin-heading" class="font-semibold">Profile PIN</h3>
      <p class="text-muted-foreground">
        <template v-if="user?.has_pin">Your PIN is on. Your profile appears on the profile switcher of shared screens, like the living-room TV.</template>
        <template v-else>Set a PIN to switch to your profile on shared screens, like the living-room TV, without typing your password.</template>
      </p>
      <form v-if="pin.open" class="flex flex-col gap-5" @submit.prevent="savePin()">
        <div class="flex flex-col gap-2">
          <Label for="pin-new">{{ user?.has_pin ? 'New PIN' : 'PIN' }}</Label>
          <Input id="pin-new" v-model="pin.pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" title="4 to 8 digits" required autocomplete="off" class="h-11 w-48" />
          <p class="text-sm text-muted-foreground">4 to 8 digits.</p>
        </div>
        <div class="flex flex-col gap-2">
          <Label for="pin-password">Your password</Label>
          <Input id="pin-password" v-model="pin.password" type="password" required autocomplete="current-password" class="h-11" />
        </div>
        <p v-if="errors.pin" class="text-sm text-danger" role="alert">{{ errors.pin }}</p>
        <div class="flex flex-wrap gap-2">
          <Button type="submit">Save PIN</Button>
          <Button v-if="user?.has_pin" type="button" variant="ghost" class="text-danger hover:text-danger" :disabled="!pin.password" @click="savePin(true)">Remove PIN</Button>
          <Button type="button" variant="ghost" @click="Object.assign(pin, { open: false, pin: '', password: '' })">Cancel</Button>
        </div>
      </form>
      <Button v-else variant="secondary" class="self-start" @click="pin.open = true">{{ user?.has_pin ? 'Change or remove PIN' : 'Set a PIN' }}</Button>
    </section>

    <form v-if="isLocal" class="mt-10 flex flex-col gap-5 border-t pt-10" @submit.prevent="changePassword">
      <h3 class="font-semibold">Change password</h3>
      <div class="flex flex-col gap-2"><Label for="current-password">Current password</Label><Input id="current-password" v-model="passwords.current_password" type="password" required autocomplete="current-password" class="h-11" /></div>
      <div class="flex flex-col gap-2"><Label for="new-password">New password</Label><Input id="new-password" v-model="passwords.new_password" type="password" required minlength="8" autocomplete="new-password" class="h-11" /></div>
      <p v-if="errors.password" class="text-sm text-danger" role="alert">{{ errors.password }}</p>
      <Button type="submit" class="self-start">Change password</Button>
    </form>
  </SettingsLayout>
</template>
