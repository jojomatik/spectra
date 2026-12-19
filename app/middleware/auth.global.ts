import type { SessionUser } from "~/lib/auth";

export default defineNuxtRouteMiddleware(async (to) => {
  const localePath = useLocalePath();
  const loginPath = localePath("/auth/login");
  if (to.path === loginPath || to.path.startsWith("/auth/")) return;

  const user = useState<SessionUser | null>("session-user", () => null);
  try {
    const request = useRequestFetch();
    const session = await request<{ user: SessionUser }>("/api/auth/session");
    user.value = session.user;
  } catch {
    user.value = null;
    return navigateTo(loginPath);
  }
});
