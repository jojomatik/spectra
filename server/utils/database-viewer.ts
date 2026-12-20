export function isDatabaseViewerEnabled(): boolean {
  return (
    process.env.NODE_ENV === "development" ||
    process.env.NUXT_PUBLIC_DB_VIEWER === "true"
  );
}
