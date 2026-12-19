import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { z } from "zod";

const httpUrl = z
  .string()
  .url()
  .refine((value) => {
    const url = new URL(value);
    return (
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    );
  }, "must be an HTTP(S) URL without credentials");

const configSchema = z
  .object({
    project: z.object({ name: z.string().min(1) }).strict(),
    storybook: z
      .object({
        enabled: z.boolean().default(true),
        buildCommand: z.string().min(1).default("npm run build-storybook"),
        outputDirectory: z.string().min(1).default("storybook-static"),
        url: httpUrl.optional(),
      })
      .strict()
      .optional(),
    baseUrl: httpUrl.optional(),
    screenshots: z
      .array(
        z
          .object({
            url: z.string().min(1),
            id: z.string().min(1).optional(),
            name: z.string().min(1),
            fullPage: z.boolean().default(true),
          })
          .strict(),
      )
      .default([]),
    viewport: z
      .object({
        width: z.number().int().min(1).max(7680),
        height: z.number().int().min(1).max(4320),
      })
      .strict()
      .default({ width: 1280, height: 720 }),
  })
  .strict()
  .superRefine((config, context) => {
    if (!config.storybook?.enabled && !config.screenshots.length) {
      context.addIssue({
        code: "custom",
        message: "Enable storybook or configure at least one screenshot",
      });
    }
    for (const screenshot of config.screenshots) {
      try {
        const url = new URL(screenshot.url, config.baseUrl);
        if (
          !["http:", "https:"].includes(url.protocol) ||
          url.username ||
          url.password
        )
          throw new Error();
      } catch {
        context.addIssue({
          code: "custom",
          message: `Invalid screenshot URL: ${screenshot.url}; relative URLs require baseUrl`,
        });
      }
    }
  });

export type CaptureConfig = z.infer<typeof configSchema>;

export async function loadConfig(path: string): Promise<CaptureConfig> {
  const text = await readFile(path, "utf8");
  return configSchema.parse(parse(text, { uniqueKeys: true }));
}
