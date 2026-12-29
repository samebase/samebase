import type { Text } from "@codemirror/state";
import { ConvexError } from "convex/values";

// A staged document holds both the original and edited UTF-8 text, plus metadata.
export const INLINE_TEXT_MAX = 450_000;
export const MAX_REPOSITORY_MEDIA_BYTES = 1_000_000;
export const TEXT_SIZE_ERROR = "The editor supports text files up to 450 KB.";
export const MEDIA_SIZE_ERROR = "The editor supports media files up to 1 MB.";

export function checkTextSize(size: number | undefined) {
  if (size === undefined || size > INLINE_TEXT_MAX) throw new ConvexError(TEXT_SIZE_ERROR);
}

export function isEditorTextTooLarge(content: string | Text) {
  // One UTF-16 code unit encodes to at most three UTF-8 bytes.
  return (
    content.length > INLINE_TEXT_MAX ||
    (content.length > INLINE_TEXT_MAX / 3 &&
      new TextEncoder().encode(content.toString()).length > INLINE_TEXT_MAX)
  );
}

export function checkEditorText(content: string) {
  if (isEditorTextTooLarge(content)) throw new ConvexError(TEXT_SIZE_ERROR);
}

export function checkMediaSize(size: number | undefined) {
  if (size === undefined || size > MAX_REPOSITORY_MEDIA_BYTES)
    throw new ConvexError(MEDIA_SIZE_ERROR);
}

/**
 * Guess a MIME type from the file extension.
 * Defaults to application/octet-stream if unknown.
 */
export function guessMime(filePath: string): string {
  const ext = filePath.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "md":
    case "markdown":
      return "text/markdown; charset=utf-8";
    case "txt":
      return "text/plain; charset=utf-8";
    case "json":
      return "application/json; charset=utf-8";
    case "yaml":
    case "yml":
      return "application/x-yaml; charset=utf-8";
    case "csv":
      return "text/csv; charset=utf-8";

    // code / config files – treat as plain text
    case "js":
    case "ts":
    case "jsx":
    case "tsx":
    case "css":
    case "html":
    case "xml":
    case "toml":
      return "text/plain; charset=utf-8";

    // images
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "gif":
      return "image/gif";
    case "avif":
      return "image/avif";
    case "webp":
      return "image/webp";
    case "svg":
      return "image/svg+xml";
    case "vox":
      return "application/octet-stream";

    default:
      console.log("unknown mime", ext);
      return "application/octet-stream";
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastError = e;
      await sleep(150 * (i + 1));
    }
  }
  if (lastError !== undefined) {
    throw lastError;
  }
  throw new Error("Retry failed without an error");
}

export function isTextBuffer(buf: Uint8Array): boolean {
  let suspicious = 0;

  for (const byte of buf.subarray(0, 8000)) {
    // Allow: tab, line feed, carriage return
    if (byte === 9 || byte === 10 || byte === 13) continue;
    // Printable ASCII
    if (byte >= 32 && byte <= 126) continue;
    // UTF-8 multibyte starts (quick + permissive)
    if (byte >= 128) continue;

    suspicious++;
    if (suspicious > 10) return false; // too many weird bytes
  }
  return true;
}
