<template>
  <v-app>
    <NuxtPage />
  </v-app>
</template>

<script setup lang="ts">
useHead({
  titleTemplate: (title) => (title ? `${title} · Spectra` : "Spectra"),
});
</script>

<style lang="scss">
@use "assets/style/main";
</style>
