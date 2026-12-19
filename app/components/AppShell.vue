<template>
  <div class="shell">
    <aside class="sidebar">
      <NuxtLink :to="localePath('/')" class="brand">
        <span class="brand-mark">✳</span> spectra<span style="color: #8468e8"
          >.</span
        >
      </NuxtLink>
      <div class="workspace-label">Workspace</div>
      <NuxtLink :to="localePath('/')" class="nav-link">
        <span class="nav-icon">▦</span> Overview
      </NuxtLink>
      <NuxtLink :to="localePath('/projects')" class="nav-link">
        <span class="nav-icon">◫</span> Projects
      </NuxtLink>
      <NuxtLink :to="localePath('/settings')" class="nav-link">
        <span class="nav-icon">⚙</span> Settings
      </NuxtLink>
      <div class="sidebar-bottom">
        <div class="user-row">
          <span class="avatar">{{ user?.username?.charAt(0) || "U" }}</span>
          <div>
            {{ user?.username }}
            <div class="muted small">
              {{
                user?.role === "admin" ? "Administrator" : "Workspace member"
              }}
            </div>
          </div>
        </div>
        <button
          class="nav-link"
          style="margin-top: 12px; width: 100%"
          @click="signOut"
        >
          <span class="nav-icon">↪</span> Sign out
        </button>
      </div>
    </aside>
    <main class="main-area">
      <div class="topbar">
        <div>
          Workspace <span style="padding: 0 9px">/</span>
          <strong>{{ title }}</strong>
        </div>
        <div class="topbar-right">
          <span>Visual testing workspace</span
          ><span class="avatar">{{ user?.username?.charAt(0) || "U" }}</span>
          <button class="mobile-signout link" @click="signOut">Sign out</button>
        </div>
      </div>
      <div class="content">
        <div v-if="signOutError" class="error-message" role="alert">
          Could not sign out. Please try again.
        </div>
        <slot />
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import type { SessionUser } from "~/lib/auth";

defineProps<{ title: string }>();
const localePath = useLocalePath();
const user = useState<SessionUser | null>("session-user", () => null);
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
