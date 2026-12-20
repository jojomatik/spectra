import {
  createCipheriv,
  createDecipheriv,
  createPrivateKey,
  randomBytes,
  sign,
} from "node:crypto";

function encryptionKey(): Buffer {
  const value = process.env.SPECTRA_GITHUB_ENCRYPTION_KEY ?? "";
  const key = Buffer.from(value, "base64");
  if (
    !/^[A-Za-z0-9+/]{43}=$/.test(value) ||
    key.length !== 32 ||
    key.toString("base64") !== value
  ) {
    throw new Error(
      "SPECTRA_GITHUB_ENCRYPTION_KEY must be a base64-encoded 32-byte key",
    );
  }
  return key;
}

export function validatePrivateKey(value: string): void {
  try {
    const key = createPrivateKey(value);
    if (
      key.asymmetricKeyType !== "rsa" ||
      (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048
    )
      throw new Error();
  } catch {
    throw new Error("Invalid GitHub App RSA private key");
  }
}

export function encryptPrivateKey(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return [
    "v1",
    iv.toString("base64"),
    cipher.getAuthTag().toString("base64"),
    ciphertext.toString("base64"),
  ].join(":");
}

export function decryptPrivateKey(value: string): string {
  const [version, iv, tag, ciphertext, ...extra] = value.split(":");
  if (version !== "v1" || !iv || !tag || !ciphertext || extra.length)
    throw new Error("Invalid encrypted GitHub key");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

export function appJwt(
  appId: string,
  privateKey: string,
  now = Math.floor(Date.now() / 1000),
): string {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const payload = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iat: now - 60, exp: now + 540, iss: appId })}`;
  return `${payload}.${sign("RSA-SHA256", Buffer.from(payload), privateKey).toString("base64url")}`;
}
