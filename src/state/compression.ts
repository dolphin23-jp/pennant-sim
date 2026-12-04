/**
 * gzip for saves, with the browser's own CompressionStream (also in Node 18+). Box scores
 * and narrative text compress about sevenfold. Everything here degrades to plain text where
 * the streams are missing, and reads both forms.
 */

/** Marks a stored value as base64 gzip of the text it stands for. */
const PACKED_PREFIX = 'gz1:';
/** Smaller values are not worth a round trip through the compressor. */
const MINIMUM_PACKED_LENGTH = 4096;

export const canCompress = (): boolean =>
  typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

async function through(
  bytes: Uint8Array,
  transform: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(transform);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function gzipText(text: string): Promise<Uint8Array> {
  return through(new TextEncoder().encode(text), new CompressionStream('gzip'));
}

export async function gunzipText(bytes: Uint8Array): Promise<string> {
  return new TextDecoder().decode(await through(bytes, new DecompressionStream('gzip')));
}

/** A gzip file starts with these two bytes. */
export const isGzip = (bytes: Uint8Array): boolean =>
  bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** Text as it is stored: gzip in base64 behind a marker, or as is when small or when the
 * browser cannot compress. */
export async function packText(text: string): Promise<string> {
  if (text.length < MINIMUM_PACKED_LENGTH || !canCompress()) return text;
  return `${PACKED_PREFIX}${bytesToBase64(await gzipText(text))}`;
}

export const isPacked = (stored: string): boolean => stored.startsWith(PACKED_PREFIX);

/** The text a stored value stands for, packed or not. */
export async function unpackText(stored: string): Promise<string> {
  if (!isPacked(stored)) return stored;
  if (!canCompress()) throw new Error('This browser cannot read compressed save data.');
  return gunzipText(base64ToBytes(stored.slice(PACKED_PREFIX.length)));
}
