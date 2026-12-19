import assert from "node:assert/strict";
import { test } from "node:test";
import { serializeBuild, validatePng } from "./limits";

function pngHeader(width: number, height: number, size = 33): Buffer {
  const image = Buffer.alloc(size);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(image);
  image.write("IHDR", 12, "ascii");
  image.writeUInt32BE(width, 16);
  image.writeUInt32BE(height, 20);
  return image;
}

test("validates PNG byte size and dimensions with screenshot identification", () => {
  assert.doesNotThrow(() => validatePng(pngHeader(4000, 2000), "page", "Home"));
  assert.throws(
    () => validatePng(pngHeader(4000, 2001), "page", "Home"),
    /Screenshot "Home" \(page\) is 4000x2001.*8000000 pixels/,
  );
  assert.throws(
    () => validatePng(pngHeader(4097, 1), "page", "Home"),
    /4097x1.*4096 pixels per dimension/,
  );
  assert.throws(
    () => validatePng(pngHeader(1, 1, 5_000_001), "page", "Home"),
    /Screenshot "Home" \(page\) is 5000001 bytes.*5000000 bytes/,
  );
  assert.doesNotThrow(() =>
    validatePng(pngHeader(1, 1, 5_000_000), "page", "Home"),
  );
});

test("checks serialized payload's UTF-8 byte limit and identifies the largest screenshot", () => {
  const metadata = {
    repository: "owner/repo",
    commit: "commit",
    branch: "main",
    baseBranch: null,
    defaultBranch: "main",
    pullRequest: null,
  };
  const screenshots = [{ id: "page", name: "Höme", image: "" }];
  const overhead = Buffer.byteLength(
    JSON.stringify({ ...metadata, screenshots }),
  );
  screenshots[0].image = "a".repeat(25_000_000 - overhead);
  assert.equal(
    Buffer.byteLength(serializeBuild(metadata, screenshots)),
    25_000_000,
  );
  screenshots[0].image += "a";
  assert.throws(
    () => serializeBuild(metadata, screenshots),
    /Build payload is 25000001 bytes.*25000000 bytes.*"Höme" \(page\)/,
  );
});
