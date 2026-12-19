export const PBKDF2_ITERATIONS = 100_000;
export const SALT_BYTES = 16;
export const KEY_BITS = 256;

const MIN_ITERATIONS = 10_000;
const MAX_ITERATIONS = 1_000_000;
const HASH_PREFIX = 'pbkdf2_sha256';
const EXPECTED_KEY_BYTES = KEY_BITS / 8;

function toArrayBufferBytes(view: Uint8Array): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(view.byteLength);
  const copy = new Uint8Array(buf);
  copy.set(view);
  return copy;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    out += (bytes.at(i) ?? 0).toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (hex.length === 0 || hex.length % 2 !== 0) return null;
  if (!/^[0-9a-f]+$/i.test(hex)) return null;
  const buf = new ArrayBuffer(hex.length / 2);
  const out = new Uint8Array(buf);
  for (let i = 0; i < out.byteLength; i++) {
    const byte = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (!Number.isFinite(byte)) return null;
    out.set([byte], i);
  }
  return out;
}

export function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < a.byteLength; i++) {
    diff |= (a.at(i) ?? 0) ^ (b.at(i) ?? 0);
  }
  return diff === 0;
}

async function deriveKeyBytes(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto SubtleCrypto API is unavailable');
  }
  const encoded = toArrayBufferBytes(new TextEncoder().encode(password));
  const key = await subtle.importKey('raw', encoded, 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    KEY_BITS,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.getRandomValues) {
    throw new Error('Web Crypto API is unavailable for salt generation');
  }
  const salt = new Uint8Array(new ArrayBuffer(SALT_BYTES));
  cryptoApi.getRandomValues(salt);
  const derived = await deriveKeyBytes(password, salt, PBKDF2_ITERATIONS);
  return `${HASH_PREFIX}$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(derived)}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4) return false;
  const prefix = parts.at(0) ?? '';
  const iterRaw = parts.at(1) ?? '';
  const saltHex = parts.at(2) ?? '';
  const hashHex = parts.at(3) ?? '';
  if (prefix !== HASH_PREFIX || !/^\d+$/.test(iterRaw)) return false;

  const iterations = Number.parseInt(iterRaw, 10);
  if (!Number.isSafeInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
    return false;
  }
  const salt = hexToBytes(saltHex);
  const expected = hexToBytes(hashHex);
  if (!salt || !expected || salt.byteLength < 8 || expected.byteLength !== EXPECTED_KEY_BYTES) {
    return false;
  }
  try {
    const derived = await deriveKeyBytes(password, salt, iterations);
    return constantTimeEqualBytes(derived, expected);
  } catch {
    return false;
  }
}
