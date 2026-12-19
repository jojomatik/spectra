<template>
  <form @submit.prevent="onLogin">
    <v-text-field v-model="username" label="Username" autocomplete="username" />
    <password-input-field v-model="password" label="Password" />
    <p v-if="error" class="error-message" role="alert">{{ error }}</p>
    <v-btn
      type="submit"
      :disabled="!username || !password || loading"
      block
      color="primary"
      >Sign in</v-btn
    >
  </form>
</template>

<script lang="ts" setup>
import PasswordInputField from "~/components/ui/PasswordInputField.vue";
import type { SessionUser } from "~/lib/auth";

const username = ref("");
const password = ref<string | null>("");
const error = ref("");
const loading = ref(false);
const emit = defineEmits<{ (e: "login"): void }>();
async function onLogin() {
  loading.value = true;
  error.value = "";
  try {
    const session = await $fetch<{ user: SessionUser }>("/api/auth/login", {
      method: "POST",
      body: { username: username.value, password: password.value },
    });
    useState<SessionUser | null>("session-user", () => null).value =
      session.user;
    password.value = "";
    emit("login");
  } catch {
    error.value = "Unable to sign in. Please check your credentials.";
  } finally {
    loading.value = false;
  }
}
</script>
