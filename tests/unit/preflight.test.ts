import { describe, expect, it, vi } from "vitest";
import { limits, preflight } from "../../lib/feed/preflight";

describe("file gate", () => {
  it("accepts UTF-8 with BOM without claiming format validity", async () => {
    expect(await preflight(new Blob(["\ufeffid,brand\n001,星"]))).toEqual({ ok: true });
  });

  it.each([
    [" \r\n", "EMPTY"],
    [new Uint8Array([0xff, 0xfe]), "ENCODING"],
    ["a\x00b", "ENCODING"],
    ['<!DOCTYPE feed><feed/>', "UNSAFE_XML"],
    ['<!ENTITY label "test">', "UNSAFE_XML"],
  ] as const)("rejects input %j with %s", async (input, code) => {
    expect(await preflight(new Blob([input]))).toEqual({ ok: false, code });
  });

  it("rejects oversize files before reading any bytes", async () => {
    const file = new Blob([new Uint8Array(limits.fileBytes + 1)]);
    const read = vi.spyOn(file, "arrayBuffer");
    expect(await preflight(file)).toEqual({ ok: false, code: "TOO_LARGE" });
    expect(read).not.toHaveBeenCalled();
  });

  it("returns only a fixed code on read failure", async () => {
    const file = new Blob(["id"]);
    vi.spyOn(file, "arrayBuffer").mockRejectedValue(new Error("private data"));
    expect(await preflight(file)).toEqual({ ok: false, code: "READ_FAILED" });
  });
});
