export const limits = {
  fileBytes: 20_000_000,
  products: 10_000,
  relations: 20_000,
} as const;

export const errors = {
  EMPTY: "This file is empty. Choose a feed with data.",
  TOO_LARGE: "File exceeds 20 MB. Split the feed by market and try again.",
  ENCODING: "Export the file as UTF-8 text and try again.",
  UNSAFE_XML: "DTD and entity declarations are unsupported. Choose a plain XML export.",
  READ_FAILED: "Could not read this file. Choose it again.",
} as const;

export type PreflightErrorCode = keyof typeof errors;

export type PreflightResult =
  | { ok: false; code: PreflightErrorCode }
  | { ok: true };

export type ReadUtf8Result =
  | { ok: true; text: string }
  | { ok: false; code: PreflightErrorCode };

export async function readAndDecodeUtf8(file: Blob): Promise<ReadUtf8Result> {
  if (file.size > limits.fileBytes) return { ok: false, code: "TOO_LARGE" };
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return { ok: false, code: "READ_FAILED" };
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, code: "ENCODING" };
  }
  if (text.includes("\0")) return { ok: false, code: "ENCODING" };
  if (!text.trim()) return { ok: false, code: "EMPTY" };
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(text)) return { ok: false, code: "UNSAFE_XML" };
  const cleanText = text.startsWith("\uFEFF") ? text.slice(1) : text;
  if (!cleanText.trim()) return { ok: false, code: "EMPTY" };
  return { ok: true, text: cleanText };
}

// This gate does not determine feed type or validate XML structure.
export async function preflight(file: Blob): Promise<PreflightResult> {
  const decoded = await readAndDecodeUtf8(file);
  return decoded.ok ? { ok: true } : decoded;
}
