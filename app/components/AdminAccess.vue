<template>
  <v-card variant="outlined" class="panel access-panel">
    <div class="panel-heading">
      <div>
        <h2>{{ $t("ui.access") }}</h2>
        <p class="subtitle">{{ $t("ui.accessDesc") }}</p>
      </div>
      <v-btn
        variant="text"
        class="button-secondary"
        :disabled="creating || saving || loadingUsers || loadingMembers"
        @click="toggle"
      >
        {{ open ? $t("ui.close") : $t("ui.manageAccess") }}
      </v-btn>
    </div>
    <div v-if="open" class="access-content">
      <form @submit.prevent="createUser">
        <h3>{{ $t("ui.createUser") }}</h3>
        <v-alert
          v-if="createError"
          type="error"
          variant="tonal"
          class="error-message"
          role="alert"
        >
          {{ createError }}
        </v-alert>
        <p v-if="created" class="small" role="status">
          {{ $t("ui.userCreated") }}
        </p>
        <div class="field">
          <label for="new-username" class="form-label">{{
            $t("ui.username")
          }}</label>
          <v-text-field
            id="new-username"
            v-model="username"
            variant="outlined"
            density="compact"
            hide-details
            autocomplete="off"
            maxlength="200"
            required
          />
        </div>
        <div class="field">
          <label for="new-password" class="form-label">{{
            $t("ui.passwordLength")
          }}</label>
          <v-text-field
            id="new-password"
            v-model="password"
            variant="outlined"
            density="compact"
            hide-details
            type="password"
            autocomplete="new-password"
            minlength="12"
            maxlength="1024"
            required
          />
        </div>
        <div class="field">
          <label for="new-role" class="form-label">{{ $t("ui.role") }}</label>
          <v-select
            id="new-role"
            v-model="role"
            variant="outlined"
            density="compact"
            hide-details
            :open-text="$t('ui.open')"
            :close-text="$t('ui.close')"
            :no-data-text="$t('ui.noData')"
            :items="[
              { title: $t('ui.user'), value: 'user' },
              { title: $t('ui.admin'), value: 'admin' },
            ]"
          />
        </div>
        <v-btn
          variant="text"
          type="submit"
          class="button-primary"
          :disabled="creating || loadingUsers || !username.trim()"
        >
          {{ creating ? $t("ui.creating") : $t("ui.createUser") }}
        </v-btn>
      </form>
      <div class="membership">
        <h3>{{ $t("ui.projectMembers") }}</h3>
        <p class="subtitle">
          {{ $t("ui.membersDesc") }}
        </p>
        <v-alert
          v-if="usersError"
          type="error"
          variant="tonal"
          class="error-message"
          role="alert"
        >
          {{ $t("ui.loadUsersError") }}
          <v-btn variant="text" class="link" @click="loadUsers">{{
            $t("ui.retry")
          }}</v-btn>
        </v-alert>
        <p v-if="loadingUsers" class="small muted">
          {{ $t("ui.loadingUsers") }}
        </p>
        <v-alert
          v-if="membershipError"
          type="error"
          variant="tonal"
          class="error-message"
          role="alert"
        >
          {{ membershipError }}
        </v-alert>
        <p v-if="saved" class="small" role="status">
          {{ $t("ui.membersSaved") }}
        </p>
        <div class="field">
          <label for="member-project" class="form-label">{{
            $t("ui.project")
          }}</label>
          <v-select
            id="member-project"
            v-model="projectId"
            variant="outlined"
            density="compact"
            hide-details
            :open-text="$t('ui.open')"
            :close-text="$t('ui.close')"
            :no-data-text="$t('ui.noData')"
            :items="[
              { title: $t('ui.selectProjectOption'), value: '' },
              ...projects.map((project) => ({
                title: project.name,
                value: project.id,
              })),
            ]"
            :disabled="
              projectsError ||
              !projects.length ||
              saving ||
              loadingMembers ||
              loadingUsers ||
              usersError
            "
            @update:model-value="loadMembers"
          />
        </div>
        <p v-if="projectsError" class="small muted">
          {{ $t("ui.projectsLoadFailed") }}
        </p>
        <p v-else-if="!projects.length" class="small muted">
          {{ $t("ui.createBeforeMembers") }}
        </p>
        <div v-if="loadingMembers" class="small muted">
          {{ $t("ui.loadingMembers") }}
        </div>
        <template v-else-if="membersLoaded && !usersError && !loadingUsers">
          <div v-if="!regularUsers.length" class="small muted">
            {{ $t("ui.noUsers") }}
          </div>
          <div
            v-for="account in regularUsers"
            :key="account.id"
            class="member-row"
          >
            <v-checkbox
              v-model="selectedIds"
              :label="account.username"
              :value="account.id"
              :disabled="saving"
              density="compact"
              hide-details
              @update:model-value="saved = false"
            />
          </div>
          <v-btn
            variant="text"
            class="button-primary"
            :disabled="saving"
            @click="saveMembers"
          >
            {{ saving ? $t("ui.saving") : $t("ui.saveMembers") }}
          </v-btn>
        </template>
      </div>
    </div>
  </v-card>
</template>

<script setup lang="ts">
import type { Project } from "~/lib/auth";
const { t } = useI18n();

interface Account {
  id: string;
  username: string;
  role: "admin" | "user";
}

defineProps<{ projects: Project[]; projectsError: boolean }>();
const open = ref(false);
const users = ref<Account[]>([]);
const usersError = ref(false);
const loadingUsers = ref(false);
const username = ref("");
const password = ref("");
const role = ref<"user" | "admin">("user");
const creating = ref(false);
const createError = ref("");
const created = ref(false);
const projectId = ref("");
const selectedIds = ref<string[]>([]);
const membersLoaded = ref(false);
const loadingMembers = ref(false);
const saving = ref(false);
const saved = ref(false);
const membershipError = ref("");
const regularUsers = computed(() =>
  users.value.filter((account) => account.role === "user"),
);

async function loadUsers() {
  usersError.value = false;
  loadingUsers.value = true;
  try {
    const result = await $fetch<{ users: Account[] }>("/api/users");
    if (open.value) users.value = result.users;
  } catch {
    if (open.value) usersError.value = true;
  } finally {
    loadingUsers.value = false;
  }
}
async function toggle() {
  open.value = !open.value;
  if (open.value) await loadUsers();
  else {
    users.value = [];
    username.value = "";
    password.value = "";
    role.value = "user";
    createError.value = "";
    created.value = false;
    usersError.value = false;
    projectId.value = "";
    selectedIds.value = [];
    membersLoaded.value = false;
    loadingMembers.value = false;
    membershipError.value = "";
    saved.value = false;
  }
}
async function createUser() {
  creating.value = true;
  createError.value = "";
  created.value = false;
  try {
    await $fetch("/api/users", {
      method: "POST",
      body: {
        username: username.value.trim(),
        password: password.value,
        role: role.value,
      },
    });
    password.value = "";
    username.value = "";
    role.value = "user";
    created.value = true;
    await loadUsers();
  } catch {
    createError.value = t("ui.createUserError");
  } finally {
    password.value = "";
    creating.value = false;
  }
}
async function loadMembers() {
  const id = projectId.value;
  selectedIds.value = [];
  membersLoaded.value = false;
  membershipError.value = "";
  saved.value = false;
  if (!id) return;
  loadingMembers.value = true;
  try {
    const result = await $fetch<{ members: Account[] }>(
      `/api/projects/${encodeURIComponent(id)}/members`,
    );
    if (projectId.value !== id) return;
    selectedIds.value = result.members.map((member) => member.id);
    membersLoaded.value = true;
  } catch {
    if (projectId.value === id)
      membershipError.value = t("ui.membersLoadError");
  } finally {
    if (projectId.value === id) loadingMembers.value = false;
  }
}
async function saveMembers() {
  saving.value = true;
  membershipError.value = "";
  saved.value = false;
  try {
    await $fetch(
      `/api/projects/${encodeURIComponent(projectId.value)}/members`,
      {
        method: "PUT",
        body: { userIds: selectedIds.value },
      },
    );
    saved.value = true;
  } catch {
    membershipError.value = t("ui.membersSaveError");
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.access-panel {
  margin-top: 24px;
}
.access-content {
  padding: 24px;
  max-width: 700px;
}
.membership {
  margin-top: 32px;
}
.membership .field {
  margin-top: 18px;
}
.member-row {
  margin-bottom: 12px;
}
</style>
