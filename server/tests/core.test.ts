import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import { PNG } from "pngjs";
import { createApp, toNodeListener } from "h3";
import handler from "../api/[...path]";
import { compare, db } from "../utils/spectra";

function image(r: number, alpha = 255): string {
  const png = new PNG({ width: 1, height: 1 });
  png.data.set([r, 0, 0, alpha]);
  return PNG.sync.write(png).toString("base64");
}

test("comparison catches subtle, alpha, and dimension differences", () => {
  const a = PNG.sync.read(Buffer.from(image(1, 0), "base64"));
  const b = Buffer.from(image(2, 0), "base64");
  assert.equal(compare(a, b).diffPixels, 1);
  const larger = new PNG({ width: 2, height: 1 });
  assert.equal(
    compare(larger, Buffer.from(image(0, 0), "base64")).status,
    "changed",
  );
  assert.equal(
    compare(a, Buffer.from(image(1, 0), "base64")).status,
    "unchanged",
  );
});

test(
  "authenticated builds and atomic baseline review",
  { skip: !process.env.DATABASE_URL },
  async () => {
    process.env.SPECTRA_ADMIN_USERNAME = "test-admin";
    process.env.SPECTRA_ADMIN_PASSWORD = "test-password-123";
    process.env.SPECTRA_SECURE_COOKIE = "false";
    const app = createApp();
    app.use("/", handler);
    const server = createServer(toNodeListener(app)).listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}`;
    async function request(
      path: string,
      method = "GET",
      body?: unknown,
      headers: Record<string, string> = {},
    ) {
      const response = await fetch(base + path, {
        method,
        headers: {
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = (await response.json()) as {
        token: string;
        project: { id: string };
        build: { id: string; status: string; changeStatus: string };
        screenshots: {
          id: string;
          status: string;
          reviewStatus: string;
          diffPercentage: number;
        }[];
      };
      return { response, data };
    }
    try {
      assert.equal((await request("/api/projects")).response.status, 401);
      assert.equal((await request("/api/health")).response.status, 200);
      assert.equal(
        (
          await request(
            "/api/auth/login",
            "POST",
            { username: "test-admin", password: "test-password-123" },
            { origin: "https://evil.example" },
          )
        ).response.status,
        403,
      );
      const login = await request("/api/auth/login", "POST", {
        username: "test-admin",
        password: "test-password-123",
      });
      assert.equal(login.response.status, 200);
      const cookie = login.response.headers.get("set-cookie")!.split(";")[0]!;
      const auth = { cookie };
      const project = await request(
        "/api/projects",
        "POST",
        { name: "test" },
        auth,
      );
      assert.equal(project.response.status, 201);
      const uploadHeaders = {
        authorization: ["Bea" + "rer", project.data.token].join(" "),
      };
      const payload = (
        branch: string,
        value: string,
        includeSecond: boolean,
      ) => ({
        repository: "owner/repo",
        commit: "123",
        branch,
        baseBranch: "main",
        defaultBranch: "main",
        pullRequest: null,
        screenshots: [
          { id: "one", name: "One", image: value },
          ...(includeSecond
            ? [{ id: "two", name: "Two", image: image(3) }]
            : []),
        ],
      });
      const main = await request(
        "/api/builds",
        "POST",
        payload("main", image(1), true),
        uploadHeaders,
      );
      assert.equal(main.data.build.status, "approved");
      const feature = await request(
        "/api/builds",
        "POST",
        payload("feature", image(2), false),
        uploadHeaders,
      );
      assert.equal(feature.data.build.changeStatus, "changed");
      assert.deepEqual(feature.data.screenshots.map((s) => s.status).sort(), [
        "changed",
        "removed",
      ]);
      assert.equal(
        feature.data.screenshots.every((s) => s.diffPercentage === 100),
        true,
      );
      const stale = await request(
        "/api/builds",
        "POST",
        payload("feature", image(4), false),
        uploadHeaders,
      );
      assert.equal(
        (
          await request(
            `/api/builds/${feature.data.build.id}/approve`,
            "POST",
            undefined,
            auth,
          )
        ).response.status,
        200,
      );
      assert.equal(
        (
          await request(
            `/api/builds/${stale.data.build.id}/approve`,
            "POST",
            undefined,
            auth,
          )
        ).response.status,
        409,
      );
      const detail = await request(
        `/api/builds/${stale.data.build.id}`,
        "GET",
        undefined,
        auth,
      );
      assert.equal(
        detail.data.screenshots.every((s) => s.reviewStatus === "pending"),
        true,
      );
      assert.equal(
        (
          await request(
            `/api/builds/${stale.data.build.id}/reject`,
            "POST",
            undefined,
            auth,
          )
        ).data.build.status,
        "rejected",
      );
      const individual = await request(
        "/api/builds",
        "POST",
        payload("feature2", image(5), false),
        uploadHeaders,
      );
      const changed = individual.data.screenshots.find(
        (shot) => shot.status === "changed",
      )!;
      const removed = individual.data.screenshots.find(
        (shot) => shot.status === "removed",
      )!;
      assert.equal(
        (
          await request(
            `/api/screenshots/${changed.id}/reject`,
            "POST",
            undefined,
            auth,
          )
        ).data.build.status,
        "changed",
      );
      assert.equal(
        (
          await request(
            `/api/screenshots/${removed.id}/approve`,
            "POST",
            undefined,
            auth,
          )
        ).data.build.status,
        "rejected",
      );
      assert.equal(
        (
          await request(
            `/api/screenshots/${changed.id}/approve`,
            "POST",
            undefined,
            auth,
          )
        ).data.build.status,
        "approved",
      );
      const recapture = await request(
        "/api/builds",
        "POST",
        payload("feature2", image(5), false),
        uploadHeaders,
      );
      assert.equal(recapture.data.build.changeStatus, "unchanged");
      assert.equal(recapture.data.screenshots.length, 1);
      assert.equal(recapture.data.screenshots[0]!.diffPercentage, 0);
      const incomplete = await request(
        "/api/builds",
        "POST",
        payload("main", image(1), false),
        uploadHeaders,
      );
      assert.equal(incomplete.data.build.status, "changed");
      const unchanged = await request(
        "/api/builds",
        "POST",
        payload("feature3", image(1), true),
        uploadHeaders,
      );
      assert.equal(unchanged.data.build.changeStatus, "unchanged");
      assert.equal(
        (
          await request(
            `/api/builds/${incomplete.data.build.id}/approve`,
            "POST",
            undefined,
            auth,
          )
        ).data.build.status,
        "approved",
      );
      const afterRemoval = await request(
        "/api/builds",
        "POST",
        payload("feature4", image(1), false),
        uploadHeaders,
      );
      assert.equal(afterRemoval.data.build.changeStatus, "unchanged");
      assert.equal(
        (
          await request(
            `/api/builds/${afterRemoval.data.build.id}/approve`,
            "POST",
            undefined,
            auth,
          )
        ).response.status,
        200,
      );
      await request(
        "/api/projects/" + project.data.project.id + "/token",
        "POST",
        undefined,
        auth,
      );
      assert.equal(
        (
          await request(
            "/api/builds",
            "POST",
            payload("other", image(1), true),
            uploadHeaders,
          )
        ).response.status,
        401,
      );
    } finally {
      server.close();
      await db().end();
    }
  },
);
