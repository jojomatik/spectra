import { fileURLToPath } from "node:url";
import { defineVitestProject } from "@nuxt/test-utils/config";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "lcov"],
      reportsDirectory: "coverage",
      include: ["app/**", "capture/**", "modules/**", "server/**"],
      exclude: ["**/*.stories.ts"],
    },
    projects: [
      {
        resolve: {
          alias: {
            "#db-viewer-adapter": fileURLToPath(
              new URL("./server/db/db_viewer_adapter.ts", import.meta.url),
            ),
          },
        },
        test: {
          name: "node",
          environment: "node",
          include: [
            "app/**/*.test.ts",
            "capture/**/*.test.ts",
            "server/**/*.test.ts",
            "tests/unit/config.test.ts",
          ],
          clearMocks: true,
          restoreMocks: true,
        },
      },
      await defineVitestProject({
        test: {
          name: "nuxt",
          environment: "nuxt",
          globals: true,
          include: ["tests/unit/PasswordInputField.test.ts"],
          environmentOptions: {
            nuxt: {
              overrides: {
                storybook: { enabled: false },
              } as Record<string, unknown>,
            },
          },
        },
      }),
    ],
  },
});
