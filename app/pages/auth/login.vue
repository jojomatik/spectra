<template>
  <div class="login-page">
    <div class="login-brand brand">
      <span class="brand-mark">✳</span> spectra<span style="color: #8468e8"
        >.</span
      >
    </div>
    <div class="login-card panel">
      <div class="login-icon">✳</div>
      <h1>Welcome back</h1>
      <p class="subtitle">Sign in to your visual testing workspace.</p>
      <form class="login-form" @submit.prevent="submit">
        <div v-if="error" class="error-message" role="alert">{{ error }}</div>
        <div class="field">
          <label class="form-label" for="username">Username</label
          ><input
            id="username"
            v-model="username"
            class="text-input"
            autocomplete="username"
            required
            placeholder="Enter your username"
          />
        </div>
        <div class="field">
          <label class="form-label" for="password">Password</label
          ><input
            id="password"
            v-model="password"
            class="text-input"
            type="password"
            autocomplete="current-password"
            required
            placeholder="Enter your password"
          />
        </div>
        <button class="button-primary login-submit" :disabled="loading">
          {{ loading ? "Signing in..." : "Sign in" }} <span>→</span>
        </button>
      </form>
    </div>
    <p class="login-footer">A clearer view of every change.</p>
  </div>
</template>

<script setup lang="ts">
import type { SessionUser } from "~/lib/auth";
useHead({ title: "Sign in" });
const username = ref("");
const password = ref("");
const error = ref("");
const loading = ref(false);
const localePath = useLocalePath();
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
    error.value =
      "Unable to sign in. Please check your credentials and try again.";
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
  max-width: 430px;
  padding: 40px;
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
@media (max-width: 500px) {
  .login-card {
    padding: 28px;
  }
}
</style>
