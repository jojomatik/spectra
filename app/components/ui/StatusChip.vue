<template>
  <v-chip size="small" variant="flat" class="status" :class="status">
    {{ label ?? $t(`status.${status}`) }}
  </v-chip>
</template>

<script setup lang="ts">
type Status =
  | "added"
  | "approved"
  | "changed"
  | "pending"
  | "rejected"
  | "removed"
  | "unchanged";

defineProps<{
  status: Status;
  label?: string;
}>();
</script>
