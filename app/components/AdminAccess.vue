<template>
  <div class="panel access-panel">
    <div class="panel-heading">
      <div>
        <h2>Workspace access</h2>
        <p class="subtitle">Create accounts and assign project access.</p>
      </div>
      <button
        class="button-secondary"
        :disabled="creating || saving || loadingUsers || loadingMembers"
        @click="toggle"
      >
        {{ open ? "Close" : "Manage access" }}
      </button>
    </div>
    <div v-if="open" class="access-content">
      <form @submit.prevent="createUser">
        <h3>Create user</h3>
        <div v-if="createError" class="error-message" role="alert">
          {{ createError }}
        </div>
        <p v-if="created" class="small" role="status">User created.</p>
        <div class="field">
          <label for="new-username" class="form-label">Username</label>
          <input
            id="new-username"
            v-model="username"
            class="text-input"
            autocomplete="off"
            maxlength="200"
            required
          />
        </div>
        <div class="field">
          <label for="new-password" class="form-label"
            >Password (at least 12 characters)</label
          >
          <input
            id="new-password"
            v-model="password"
            class="text-input"
            type="password"
            autocomplete="new-password"
            minlength="12"
            maxlength="1024"
            required
          />
        </div>
        <div class="field">
          <label for="new-role" class="form-label">Role</label>
          <select id="new-role" v-model="role" class="text-input">
            <option value="user">User</option>
            <option value="admin">Administrator</option>
          </select>
        </div>
        <button
          class="button-primary"
          :disabled="creating || loadingUsers || !username.trim()"
        >
          {{ creating ? "Creating..." : "Create user" }}
        </button>
      </form>
      <div class="membership">
        <h3>Project members</h3>
        <p class="subtitle">
          Administrators can access all projects. Select users who can access
          this project.
        </p>
        <div v-if="usersError" class="error-message" role="alert">
          Could not load users.
          <button class="link" @click="loadUsers">Try again</button>
        </div>
        <p v-if="loadingUsers" class="small muted">Loading users...</p>
        <div v-if="membershipError" class="error-message" role="alert">
          {{ membershipError }}
        </div>
        <p v-if="saved" class="small" role="status">Project members saved.</p>
        <div class="field">
          <label for="member-project" class="form-label">Project</label>
          <select
            id="member-project"
            v-model="projectId"
            class="text-input"
            :disabled="
              projectsError ||
              !projects.length ||
              saving ||
              loadingMembers ||
              loadingUsers ||
              usersError
            "
            @change="loadMembers"
          >
            <option value="">Select a project</option>
            <option
              v-for="project in projects"
              :key="project.id"
              :value="project.id"
            >
              {{ project.name }}
            </option>
          </select>
        </div>
        <p v-if="projectsError" class="small muted">
          Projects could not be loaded.
        </p>
        <p v-else-if="!projects.length" class="small muted">
          Create a project before assigning members.
        </p>
        <div v-if="loadingMembers" class="small muted">Loading members...</div>
        <template v-else-if="membersLoaded && !usersError && !loadingUsers">
          <div v-if="!regularUsers.length" class="small muted">
            No users available to assign.
          </div>
          <div
            v-for="account in regularUsers"
            :key="account.id"
            class="member-row"
          >
            <label>
              <input
                v-model="selectedIds"
                type="checkbox"
                :value="account.id"
                :disabled="saving"
                @change="saved = false"
              />
              {{ account.username }}
            </label>
          </div>
          <button
            class="button-primary"
            :disabled="saving"
            @click="saveMembers"
          >
            {{ saving ? "Saving..." : "Save members" }}
          </button>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Project } from "~/lib/auth";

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
    createError.value =
      "Could not create user. Check the username and password and try again.";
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
      membershipError.value =
        "Could not load project members. Select the project again to retry.";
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
    membershipError.value = "Could not save project members. Please try again.";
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
