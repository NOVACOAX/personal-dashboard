<script setup lang="ts">
import { buttonVariants } from '@/components/shadcn/button'
// Asks before a note or highlight is deleted, quoting the start of it. Delete is undone from the toast.
const props = defineProps<{ open: boolean; what: 'note' | 'highlight'; preview: string }>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()
function onOpen(v: boolean) { if (!v) emit('cancel') }
</script>

<template>
  <UiAlertDialog :open="props.open" @update:open="onOpen">
    <UiAlertDialogContent>
      <UiAlertDialogHeader>
        <UiAlertDialogTitle>Delete this {{ props.what }}?</UiAlertDialogTitle>
        <UiAlertDialogDescription as="div">
          <q class="confirm-preview">{{ props.preview }}</q>
          <p class="mt-2 mb-0">You can undo it from the message that follows.</p>
        </UiAlertDialogDescription>
      </UiAlertDialogHeader>
      <UiAlertDialogFooter>
        <UiAlertDialogCancel @click="emit('cancel')">Cancel</UiAlertDialogCancel>
        <UiAlertDialogAction :class="buttonVariants({ variant: 'destructive' })" @click="emit('confirm')">Delete</UiAlertDialogAction>
      </UiAlertDialogFooter>
    </UiAlertDialogContent>
  </UiAlertDialog>
</template>

<style scoped>
.confirm-preview { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-style: italic; color: var(--text); }
</style>
