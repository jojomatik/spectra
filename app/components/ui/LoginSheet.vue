<template>
  <form @submit.prevent="onLogin">
    <v-text-field
      v-model="username"
      :label="$t('ui.username')"
      autocomplete="username"
    />
    <password-input-field v-model="password" :label="$t('ui.password')" />
    <p v-if="error" class="error-message" role="alert">{{ error }}</p>
    <v-btn
      type="submit"
      :disabled="!username || !password || loading"
      block
      color="primary"
      >{{ $t("ui.signIn") }}</v-btn
    >
  </form>
</template>

<script lang="ts" setup>
import PasswordInputField from "~/components/ui/PasswordInputField.vue";
import type { SessionUser } from "~/lib/auth";
const { t } = useI18n();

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
    emit("login");
  } catch {
    error.value = t("ui.loginErrorShort");
  } finally {
    password.value = "";
    loading.value = false;
  }
}
</script>
