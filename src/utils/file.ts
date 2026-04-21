import type { FileInput } from '../types.js';

/**
 * Normalize any supported `FileInput` shape into a Blob + filename.
 *
 * Works in Node 18+ (global Blob/File) and browsers. Raw Uint8Array/Buffer
 * is wrapped in a Blob with a fallback filename; explicit { name, data }
 * objects pass their name through.
 *
 * Note on the `as BlobPart` cast: TypeScript's DOM lib narrowed BlobPart
 * to exclude SharedArrayBuffer-backed views in recent versions. In practice
 * every Buffer/Uint8Array a user will pass here is ArrayBuffer-backed, so
 * the cast is safe and simpler than allocating a fresh ArrayBuffer copy.
 */
export function toBlobWithName(
  input: FileInput,
  defaultName: string,
  defaultContentType = 'application/octet-stream',
): { blob: Blob; filename: string } {
  // Browser File — already has a name
  if (typeof File !== 'undefined' && input instanceof File) {
    return { blob: input, filename: input.name };
  }

  // Blob without a name
  if (input instanceof Blob) {
    return { blob: input, filename: defaultName };
  }

  // Explicit { name, data } descriptor
  if (typeof input === 'object' && input !== null && 'name' in input && 'data' in input) {
    const { name, data, contentType } = input;
    const blob =
      data instanceof Blob
        ? data
        : new Blob([data as BlobPart], { type: contentType ?? defaultContentType });
    return { blob, filename: name };
  }

  // Uint8Array / Buffer (Buffer extends Uint8Array in Node)
  if (input instanceof Uint8Array) {
    return {
      blob: new Blob([input as BlobPart], { type: defaultContentType }),
      filename: defaultName,
    };
  }

  throw new TypeError(
    'Unsupported file input. Pass a Blob, File, Uint8Array, Buffer, or { name, data } descriptor.',
  );
}
