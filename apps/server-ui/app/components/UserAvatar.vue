<script setup lang="ts">
/** A person's photo, or their initial on a colour of their own. Decorative: the name is always shown nearby. */
const props = withDefaults(
  defineProps<{ name: string; seed: string | number; url?: string | null; size?: 'sm' | 'md' | 'lg' | 'xl' }>(),
  { url: null, size: 'md' },
)
const sizes = { sm: 'size-8 text-sm', md: 'size-11 text-lg', lg: 'size-20 text-3xl', xl: 'size-32 text-5xl' }
const failed = ref(false)
watch(() => props.url, () => (failed.value = false))
</script>

<template>
  <span class="relative grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold text-white select-none" :class="sizes[size]" :style="{ background: avatarColor(seed) }" aria-hidden="true">
    <img v-if="url && !failed" :src="url" alt="" class="absolute inset-0 size-full object-cover" loading="lazy" @error="failed = true" />
    <template v-else>{{ initial(name) }}</template>
  </span>
</template>
