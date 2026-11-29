<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'

/** Full-page artwork behind content, faded into the background colour. */
const props = defineProps<{ item: Schemas['Item'] | null }>()
const url = computed(() => {
  const source = props.item?.backdrop_url ?? props.item?.poster_url
  return source ? `${source}&width=1280` : null
})
</script>

<template>
  <div class="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
    <Transition
      enter-active-class="transition-opacity duration-200"
      leave-active-class="transition-opacity duration-200"
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
    >
      <img v-if="url" :key="url" :src="url" alt="" class="absolute top-0 right-0 h-[70vh] w-full object-cover opacity-30 lg:w-[70%]" />
    </Transition>
    <div class="absolute inset-0 bg-[linear-gradient(to_right,var(--background)_30%,transparent),linear-gradient(to_top,var(--background)_35%,transparent)]" />
  </div>
</template>
