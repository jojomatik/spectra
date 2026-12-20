<template>
  <div class="shell">
    <aside class="sidebar">
      <NuxtLink :to="localePath('/')" class="brand">
        <span class="brand-mark">✳</span> spectra<span style="color: #8468e8"
          >.</span
        >
      </NuxtLink>
      <div class="workspace-label">{{ $t("ui.workspace") }}</div>
      <v-btn variant="text" :to="localePath('/')" class="nav-link">
        <span class="nav-icon">▦</span> {{ $t("ui.overview") }}
      </v-btn>
      <v-btn variant="text" :to="localePath('/projects')" class="nav-link">
        <span class="nav-icon">◫</span> {{ $t("ui.projects") }}
      </v-btn>
      <v-btn variant="text" :to="localePath('/settings')" class="nav-link">
        <span class="nav-icon">⚙</span> {{ $t("ui.settings") }}
      </v-btn>
      <v-btn
        v-if="user?.role === 'admin' && viewerStatus?.enabled === true"
        variant="text"
        :to="localePath('/admin/database')"
        class="nav-link"
      >
        <span class="nav-icon">▤</span> {{ $t("database.title") }}
      </v-btn>
      <div class="sidebar-bottom">
        <div class="user-row">
          <span class="avatar">{{ user?.username?.charAt(0) || "U" }}</span>
          <div>
            {{ user?.username }}
            <div class="muted small">
              {{ user?.role === "admin" ? $t("ui.admin") : $t("ui.member") }}
            </div>
          </div>
        </div>
        <v-btn
          variant="text"
          class="nav-link"
          style="margin-top: 12px; width: 100%"
          @click="signOut"
        >
          <span class="nav-icon">↪</span> {{ $t("ui.signOut") }}
        </v-btn>
      </div>
    </aside>
    <main class="main-area">
      <div class="topbar">
        <div>
          {{ $t("ui.workspace") }} <span style="padding: 0 9px">/</span>
          <strong>{{ title }}</strong>
        </div>
        <div class="topbar-right">
          <span>{{ $t("ui.visualWorkspace") }}</span><span class="avatar">{{
            user?.username?.charAt(0) || "U"
          }}</span>
          <v-btn
            variant="text"
            size="small"
            :to="switchLocalePath(locale === 'en' ? 'de' : 'en')"
            :aria-label="$t('change')"
          >
            {{ locale === "en" ? "Deutsch" : "English" }}
          </v-btn>
          <v-btn variant="text" class="mobile-signout link" @click="signOut">{{
            $t("ui.signOut")
          }}</v-btn>
        </div>
      </div>
      <div class="content">
        <v-alert
          v-if="signOutError"
          type="error"
          variant="tonal"
          class="error-message"
          role="alert"
        >
          {{ $t("ui.signOutError") }}
        </v-alert>
        <slot />
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import type { SessionUser } from "~/lib/auth";

defineProps<{ title: string }>();
const localePath = useLocalePath();
const switchLocalePath = useSwitchLocalePath();
const { locale } = useI18n();
const user = useState<SessionUser | null>("session-user", () => null);
const { data: viewerStatus } = await useFetch<{ enabled: boolean }>(
  "/api/admin/database/status",
);
const signOutError = ref(false);
async function signOut() {
  signOutError.value = false;
  try {
    await $fetch("/api/auth/logout", { method: "POST" });
    user.value = null;
    await navigateTo(localePath("/auth/login"));
  } catch {
    signOutError.value = true;
  }
}
</script>

<style scoped>
.mobile-signout {
  display: none;
  white-space: nowrap;
}
@media (max-width: 760px) {
  .mobile-signout {
    display: block;
  }
  .topbar-right > span {
    display: none;
  }
}
</style>
