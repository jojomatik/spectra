<template>
  <div class="login-page">
    <div class="login-brand brand">
      <span class="brand-mark">✳</span> spectra<span style="color: #8468e8"
        >.</span
      >
    </div>
    <CCard max-width="430px" class="login-card panel">
      <div class="login-icon">✳</div>
      <h1>{{ $t("ui.welcome") }}</h1>
      <p class="subtitle">{{ $t("ui.loginDesc") }}</p>
      <form class="login-form" @submit.prevent="submit">
        <v-alert
          v-if="error"
          type="error"
          variant="tonal"
          class="error-message"
          role="alert"
          >{{ error }}</v-alert
        >
        <div class="field">
          <label class="form-label" for="username">{{
            $t("ui.username")
          }}</label><v-text-field
            id="username"
            v-model="username"
            variant="outlined"
            density="compact"
            hide-details
            autocomplete="username"
            required
            :placeholder="$t('ui.usernamePlaceholder')"
          />
        </div>
        <div class="field">
          <label class="form-label" for="password">{{
            $t("ui.password")
          }}</label><v-text-field
            id="password"
            v-model="password"
            variant="outlined"
            density="compact"
            hide-details
            type="password"
            autocomplete="current-password"
            required
            :placeholder="$t('ui.passwordPlaceholder')"
          />
        </div>
        <v-btn
          variant="text"
          type="submit"
          class="button-primary login-submit"
          :disabled="loading"
        >
          {{ loading ? $t("ui.signingIn") : $t("ui.signIn") }} <span>→</span>
        </v-btn>
      </form>
    </CCard>
    <p class="login-footer">{{ $t("ui.loginFooter") }}</p>
    <v-btn
      variant="text"
      size="small"
      :to="switchLocalePath(locale === 'en' ? 'de' : 'en')"
      :aria-label="$t('change')"
    >
      {{ locale === "en" ? "Deutsch" : "English" }}
    </v-btn>
  </div>
</template>

<script setup lang="ts">
import type { SessionUser } from "~/lib/auth";
const { t, locale } = useI18n();
useHead({ title: () => t("ui.signIn") });
const username = ref("");
const password = ref("");
const error = ref("");
const loading = ref(false);
const localePath = useLocalePath();
const switchLocalePath = useSwitchLocalePath();
async function submit() {
  loading.value = true;
  error.value = "";
  try {
    const session = await $fetch<{ user: SessionUser }>("/api/auth/login", {
      method: "POST",
      body: { username: username.value, password: password.value },
    });
    useState<SessionUser | null>("session-user", () => null).value =
      session.user;
    await navigateTo(localePath("/"));
  } catch {
    error.value = t("ui.loginError");
  } finally {
    password.value = "";
    loading.value = false;
  }
}
</script>

<style scoped>
.login-page {
  min-height: 100vh;
  background: #f7f8fc;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  padding: 30px;
}
.login-brand {
  margin-bottom: 34px;
}
.login-card {
  width: 100%;
}
.login-icon {
  width: 42px;
  height: 42px;
  display: grid;
  place-items: center;
  border-radius: 12px;
  background: #f0edff;
  color: #7658df;
  font-size: 24px;
  margin-bottom: 24px;
}
.login-form {
  margin-top: 30px;
}
.login-submit {
  width: 100%;
  margin-top: 5px;
  padding: 12px;
}
.login-footer {
  margin-top: 26px;
  font-size: 12px;
  color: #a5a5b5;
}
</style>
