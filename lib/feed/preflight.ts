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

export type PreflightResult =
  | { ok: false; code: keyof typeof errors }
  | { ok: true };

// This gate does not determine feed type or validate XML structure.
export async function preflight(file: Blob): Promise<PreflightResult> {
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
  return { ok: true };
}
