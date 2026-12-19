import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { PNG } from "pngjs";
import { createApp, createRouter, toNodeListener } from "h3";
import health from "../api/health.get";
import login from "../api/auth/login.post";
import logout from "../api/auth/logout.post";
import session from "../api/auth/session.get";
import usersGet from "../api/users.get";
import usersPost from "../api/users.post";
import projectsGet from "../api/projects.get";
import projectsPost from "../api/projects.post";
import membersGet from "../api/projects/[id]/members.get";
import membersPut from "../api/projects/[id]/members.put";
import tokenPost from "../api/projects/[id]/token.post";
import buildsGet from "../api/builds.get";
import buildsPost from "../api/builds.post";
import buildGet from "../api/builds/[id].get";
import buildApprove from "../api/builds/[id]/approve.post";
import buildReject from "../api/builds/[id]/reject.post";
import screenshotApprove from "../api/screenshots/[id]/approve.post";
import screenshotReject from "../api/screenshots/[id]/reject.post";
import screenshotImage from "../api/screenshots/[id]/image.get";
import githubSettingsGet from "../api/github/settings.get";
import githubSettingsPut from "../api/github/settings.put";
import githubSettingsDelete from "../api/github/settings.delete";
import { compare } from "../utils/spectra";
import { initializeDatabase } from "../utils/database";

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

test("authenticated builds and atomic baseline review", async () => {
  process.env.PGLITE_DATA_DIR = ":memory:";
  process.env.SPECTRA_ADMIN_USERNAME = "test-admin";
  process.env.SPECTRA_ADMIN_PASSWORD = "test-password-123";
  process.env.SPECTRA_SECURE_COOKIE = "false";
  process.env.SPECTRA_GITHUB_ENCRYPTION_KEY =
    randomBytes(32).toString("base64");
  const app = createApp();
  const router = createRouter();
  router.get("/api/health", health);
  router.post("/api/auth/login", login);
  router.post("/api/auth/logout", logout);
  router.get("/api/auth/session", session);
  router.get("/api/users", usersGet);
  router.post("/api/users", usersPost);
  router.get("/api/projects", projectsGet);
  router.post("/api/projects", projectsPost);
  router.get("/api/projects/:id/members", membersGet);
  router.put("/api/projects/:id/members", membersPut);
  router.post("/api/projects/:id/token", tokenPost);
  router.get("/api/builds", buildsGet);
  router.post("/api/builds", buildsPost);
  router.get("/api/builds/:id", buildGet);
  router.post("/api/builds/:id/approve", buildApprove);
  router.post("/api/builds/:id/reject", buildReject);
  router.post("/api/screenshots/:id/approve", screenshotApprove);
  router.post("/api/screenshots/:id/reject", screenshotReject);
  router.get("/api/screenshots/:id/image", screenshotImage);
  router.get("/api/github/settings", githubSettingsGet);
  router.put("/api/github/settings", githubSettingsPut);
  router.delete("/api/github/settings", githubSettingsDelete);
  app.use(router);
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
      user: { id: string; username: string; role: string };
      users: { id: string; username: string; role: string }[];
      projects: { id: string }[];
      builds: { id: string }[];
      members: { id: string }[];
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
    assert.equal(login.data.user.role, "admin");
    const cookie = login.response.headers.get("set-cookie")!.split(";")[0]!;
    const auth = { cookie };
    for (const [path, method, body] of [
      ["/api/projects", "POST", { name: "" }],
      ["/api/projects", "POST", { name: "bad\0name" }],
      ["/api/users", "POST", { username: "test", password: "short" }],
      ["/api/github/settings", "PUT", { appId: 123, installationId: "456" }],
    ] as const) {
      assert.equal(
        (await request(path, method, body, auth)).response.status,
        400,
      );
    }
    assert.equal(
      (await request("/api/builds/not-a-uuid", "GET", undefined, auth)).response
        .status,
      404,
    );
    assert.equal(
      (
        await request(
          "/api/projects/not-a-uuid/members",
          "GET",
          undefined,
          auth,
        )
      ).response.status,
      404,
    );
    assert.equal(
      (await request("/api/unknown", "GET", undefined, auth)).response.status,
      404,
    );
    assert.equal(
      (await request("/api/projects", "DELETE", undefined, auth)).response
        .status,
      404,
    );
    const malformed = await fetch(`${base}/api/projects`, {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: "{",
    });
    assert.equal(malformed.status, 400);
    const oversized = await fetch(`${base}/api/projects`, {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ name: "x".repeat(4096) }),
    });
    assert.equal(oversized.status, 413);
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
    assert.equal(
      (await request("/api/builds", "POST", { screenshots: [] }, uploadHeaders))
        .response.status,
      400,
    );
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
        ...(includeSecond ? [{ id: "two", name: "Two", image: image(3) }] : []),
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
    const changedScreenshot = feature.data.screenshots.find(
      (shot) => shot.status === "changed",
    )!;
    assert.equal(
      (
        await request(
          `/api/screenshots/${changedScreenshot.id}/image?kind=current&kind=diff`,
          "GET",
          undefined,
          auth,
        )
      ).response.status,
      400,
    );
    for (const kind of ["current", "baseline", "diff", "overlay"]) {
      const response = await fetch(
        `${base}/api/screenshots/${changedScreenshot.id}/image?kind=${kind}`,
        { headers: auth },
      );
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type"), "image/png");
      assert.ok((await response.arrayBuffer()).byteLength > 0);
    }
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
    const newUser = await request(
      "/api/users",
      "POST",
      {
        username: "member",
        password: "member-password-123",
      },
      auth,
    );
    assert.equal(newUser.response.status, 201);
    assert.equal(newUser.data.user.role, "user");
    assert.equal(
      (
        await request(
          "/api/users",
          "POST",
          {
            username: "member",
            password: "member-password-123",
          },
          auth,
        )
      ).response.status,
      409,
    );
    const userLogin = await request("/api/auth/login", "POST", {
      username: "member",
      password: "member-password-123",
    });
    assert.equal(userLogin.data.user.role, "user");
    const userAuth = {
      cookie: userLogin.response.headers.get("set-cookie")!.split(";")[0]!,
    };
    assert.equal(
      (await request("/api/auth/session", "GET", undefined, userAuth)).data.user
        .id,
      newUser.data.user.id,
    );
    assert.equal(
      (await request("/api/users", "GET", undefined, userAuth)).response.status,
      403,
    );
    assert.equal(
      (await request("/api/projects", "POST", { name: "no" }, userAuth))
        .response.status,
      403,
    );
    assert.equal(
      (await request("/api/github/settings", "GET", undefined, userAuth))
        .response.status,
      403,
    );
    assert.equal(
      (await request("/api/github/settings", "GET", undefined, auth)).response
        .status,
      200,
    );
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const privateKeyPem = privateKey
      .export({ type: "pkcs1", format: "pem" })
      .toString();
    assert.equal(
      (
        await request(
          "/api/github/settings",
          "PUT",
          {
            appId: "123",
            installationId: "456",
            privateKey: privateKeyPem,
            bindings: [
              { projectId: project.data.project.id, repository: "owner/repo" },
            ],
          },
          auth,
        )
      ).response.status,
      200,
    );
    assert.equal(
      (
        await request(
          "/api/github/settings",
          "PUT",
          {
            appId: "999",
            installationId: "456",
            bindings: [{ projectId: randomUUID(), repository: "owner/repo" }],
          },
          auth,
        )
      ).response.status,
      400,
    );
    const githubResult = await fetch(`${base}/api/github/settings`, {
      headers: auth,
    });
    const githubBody = (await githubResult.json()) as {
      appId: string;
      bindings: unknown[];
      privateKey?: string;
    };
    assert.equal(githubBody.appId, "123");
    assert.equal(githubBody.bindings.length, 1);
    assert.equal(githubBody.privateKey, undefined);
    assert.equal(
      (await request("/api/github/settings", "DELETE", undefined, auth))
        .response.status,
      200,
    );
    const hidden = await request(
      "/api/projects",
      "POST",
      { name: "hidden" },
      auth,
    );
    const hiddenUpload = {
      authorization: ["Bearer", hidden.data.token].join(" "),
    };
    const hiddenBuild = await request(
      "/api/builds",
      "POST",
      payload("main", image(8), true),
      hiddenUpload,
    );
    assert.equal(hiddenBuild.response.status, 201);
    const members = await request(
      `/api/projects/${project.data.project.id}/members`,
      "PUT",
      { userIds: [newUser.data.user.id] },
      auth,
    );
    assert.equal(
      (
        await request(
          `/api/projects/${project.data.project.id}/members`,
          "PUT",
          { userIds: ["not-a-uuid"] },
          auth,
        )
      ).response.status,
      400,
    );
    assert.deepEqual(
      members.data.members.map((member) => member.id),
      [newUser.data.user.id],
    );
    assert.equal(
      (
        await request(
          `/api/projects/${project.data.project.id}/members`,
          "PUT",
          { userIds: [newUser.data.user.id, randomUUID()] },
          auth,
        )
      ).response.status,
      404,
    );
    assert.equal(
      (
        await request(
          `/api/projects/${project.data.project.id}/members`,
          "GET",
          undefined,
          auth,
        )
      ).data.members.length,
      1,
    );
    assert.equal(
      (
        await request(
          `/api/projects/${project.data.project.id}/members`,
          "PUT",
          { userIds: [] },
          userAuth,
        )
      ).response.status,
      403,
    );
    assert.equal(
      (await request("/api/users", "GET", undefined, auth)).data.users.length,
      2,
    );
    assert.equal(
      (await request("/api/projects", "GET", undefined, auth)).data.projects
        .length,
      2,
    );
    assert.deepEqual(
      (
        await request("/api/projects", "GET", undefined, userAuth)
      ).data.projects.map((p) => p.id),
      [project.data.project.id],
    );
    assert.equal(
      (
        await request(
          `/api/builds/${hiddenBuild.data.build.id}`,
          "GET",
          undefined,
          userAuth,
        )
      ).response.status,
      404,
    );
    assert.equal(
      (
        await request(
          `/api/screenshots/${hiddenBuild.data.screenshots[0]!.id}/approve`,
          "POST",
          undefined,
          userAuth,
        )
      ).response.status,
      404,
    );
    const hiddenImage = await fetch(
      `${base}/api/screenshots/${hiddenBuild.data.screenshots[0]!.id}/image`,
      { headers: userAuth },
    );
    assert.equal(hiddenImage.status, 404);
    assert.equal(
      (
        await request(
          `/api/projects/${project.data.project.id}/token`,
          "POST",
          undefined,
          userAuth,
        )
      ).response.status,
      403,
    );
    assert.equal(
      (
        await request("/api/builds", "GET", undefined, userAuth)
      ).data.builds.some((b) => b.id === hiddenBuild.data.build.id),
      false,
    );
    const memberBuild = await request(
      "/api/builds",
      "POST",
      payload("member-branch", image(9), false),
      uploadHeaders,
    );
    assert.equal(
      (
        await request(
          `/api/builds/${memberBuild.data.build.id}/approve`,
          "POST",
          undefined,
          userAuth,
        )
      ).response.status,
      200,
    );
    const [raceOne, raceTwo] = await Promise.all([
      request(
        "/api/builds",
        "POST",
        payload("race", image(10), false),
        uploadHeaders,
      ),
      request(
        "/api/builds",
        "POST",
        payload("race", image(11), false),
        uploadHeaders,
      ),
    ]);
    const raceResults = await Promise.all([
      request(
        `/api/builds/${raceOne.data.build.id}/approve`,
        "POST",
        undefined,
        userAuth,
      ),
      request(
        `/api/builds/${raceTwo.data.build.id}/approve`,
        "POST",
        undefined,
        userAuth,
      ),
    ]);
    assert.deepEqual(
      raceResults.map((result) => result.response.status).sort(),
      [200, 409],
    );
    assert.equal(
      (
        await request(
          `/api/projects/${project.data.project.id}/members`,
          "PUT",
          { userIds: [] },
          auth,
        )
      ).response.status,
      200,
    );
    assert.equal(
      (
        await request(
          `/api/builds/${memberBuild.data.build.id}`,
          "GET",
          undefined,
          userAuth,
        )
      ).response.status,
      404,
    );
    assert.equal(
      (await request("/api/auth/logout", "POST", undefined, userAuth)).response
        .status,
      200,
    );
    assert.equal(
      (await request("/api/auth/session", "GET", undefined, userAuth)).response
        .status,
      401,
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
    await (await initializeDatabase()).client.close();
  }
});
