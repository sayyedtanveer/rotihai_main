import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export const digest = (value: Buffer | string) => createHash("sha256").update(value).digest("hex");

function evidenceKey() {
  const encoded = process.env.ROTIHAI_ONBOARDING_EVIDENCE_KEY;
  if (!encoded || !/^[A-Za-z0-9+/]{43}=$/.test(encoded)) throw new Error("Private evidence key is unavailable.");
  return Buffer.from(encoded, "base64");
}

type Sealed = { nonce: string; ciphertext: string; tag: string };
export function sealEvidence(bytes: Buffer, context: string): Sealed {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", evidenceKey(), nonce);
  cipher.setAAD(Buffer.from(context));
  const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return { nonce: nonce.toString("base64"), ciphertext: ciphertext.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
}

export function openEvidence(value: Sealed, context: string) {
  const decipher = createDecipheriv("aes-256-gcm", evidenceKey(), Buffer.from(value.nonce, "base64"));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(value.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(value.ciphertext, "base64")), decipher.final()]);
}

export function validateEvidenceUpload(base64: string, mediaType: string, maximum=2*1024*1024) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return undefined;
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length < 8 || bytes.length > maximum || bytes.toString("base64") !== base64) return undefined;
  const valid = mediaType === "application/pdf" ? bytes.subarray(0, 5).toString() === "%PDF-" :
    mediaType === "image/jpeg" ? bytes.subarray(0, 3).equals(Buffer.from([255,216,255])) :
    mediaType === "image/png" && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  return valid ? bytes : undefined;
}
