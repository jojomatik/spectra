import type { Screenshot } from "./capture.ts";
import type { BuildMetadata } from "./metadata.ts";

const MAX_PNG_BYTES = 5_000_000;
const MAX_DIMENSION = 4096;
const MAX_PIXELS = 8_000_000;
const MAX_PAYLOAD_BYTES = 25_000_000;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export function validatePng(image: Buffer, id: string, name: string): void {
  const label = `Screenshot "${name}" (${id})`;
  if (image.length > MAX_PNG_BYTES) {
    throw new Error(
      `${label} is ${image.length} bytes; PNG limit is ${MAX_PNG_BYTES} bytes. Reduce page size or image complexity.`,
    );
  }
  if (
    image.length < 33 ||
    !image.subarray(0, 8).equals(PNG_SIGNATURE) ||
    image.toString("ascii", 12, 16) !== "IHDR"
  ) {
    throw new Error(`${label} is not a valid PNG.`);
  }
  const width = image.readUInt32BE(16);
  const height = image.readUInt32BE(20);
  if (
    !width ||
    !height ||
    width > MAX_DIMENSION ||
    height > MAX_DIMENSION ||
    width * height > MAX_PIXELS
  ) {
    throw new Error(
      `${label} is ${width}x${height}; limits are ${MAX_DIMENSION} pixels per dimension and ${MAX_PIXELS} pixels total. Reduce viewport or disable fullPage.`,
    );
  }
}

export function serializeBuild(
  metadata: BuildMetadata,
  screenshots: Screenshot[],
): string {
  const payload = JSON.stringify({ ...metadata, screenshots });
  const size = Buffer.byteLength(payload, "utf8");
  if (size > MAX_PAYLOAD_BYTES) {
    const largest = screenshots.reduce<Screenshot | undefined>(
      (current, screenshot) =>
        !current || screenshot.image.length > current.image.length
          ? screenshot
          : current,
      undefined,
    );
    const detail = largest
      ? ` Largest screenshot: "${largest.name}" (${largest.id}).`
      : "";
    throw new Error(
      `Build payload is ${size} bytes; limit is ${MAX_PAYLOAD_BYTES} bytes.${detail} Reduce the number or size of screenshots.`,
    );
  }
  return payload;
}
