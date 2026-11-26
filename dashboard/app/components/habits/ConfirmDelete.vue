<script setup lang="ts">
import { buttonVariants } from '@/components/shadcn/button'
// Asks before an own habit or a plant is deleted.
const props = defineProps<{ open: boolean; title: string; text: string }>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()
function onOpen(v: boolean) { if (!v) emit('cancel') }
</script>

<template>
  <UiAlertDialog :open="props.open" @update:open="onOpen">
    <UiAlertDialogContent>
      <UiAlertDialogHeader>
        <UiAlertDialogTitle>{{ props.title }}</UiAlertDialogTitle>
        <UiAlertDialogDescription>{{ props.text }}</UiAlertDialogDescription>
      </UiAlertDialogHeader>
      <UiAlertDialogFooter>
        <UiAlertDialogCancel @click="emit('cancel')">Cancel</UiAlertDialogCancel>
        <UiAlertDialogAction :class="buttonVariants({ variant: 'destructive' })" @click="emit('confirm')">Delete</UiAlertDialogAction>
      </UiAlertDialogFooter>
    </UiAlertDialogContent>
  </UiAlertDialog>
</template>
