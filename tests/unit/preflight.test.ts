import { describe, expect, it, vi } from "vitest";
import { limits, preflight, readAndDecodeUtf8 } from "../../lib/feed/preflight";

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

describe("readAndDecodeUtf8", () => {
  it("strips a single leading UTF-8 BOM and decodes text in one read", async () => {
    const file = new Blob(["\ufeffid,brand\n001,星"]);
    const read = vi.spyOn(file, "arrayBuffer");
    expect(await readAndDecodeUtf8(file)).toEqual({
      ok: true,
      text: "id,brand\n001,星",
    });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("decodes plain UTF-8 without BOM untouched", async () => {
    const file = new Blob(["id,brand\r\nMUG-001,Fieldworks"]);
    expect(await readAndDecodeUtf8(file)).toEqual({
      ok: true,
      text: "id,brand\r\nMUG-001,Fieldworks",
    });
  });

  it("rejects oversize files before reading any bytes", async () => {
    const file = new Blob([new Uint8Array(limits.fileBytes + 1)]);
    const read = vi.spyOn(file, "arrayBuffer");
    expect(await readAndDecodeUtf8(file)).toEqual({ ok: false, code: "TOO_LARGE" });
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    [" \r\n\t ", "EMPTY"],
    [new Uint8Array([0xff, 0xfe]), "ENCODING"],
    ["a\x00b", "ENCODING"],
    ["<!DOCTYPE feed><feed/>", "UNSAFE_XML"],
    ['<!ENTITY label "test">', "UNSAFE_XML"],
  ] as const)("rejects %j with %s", async (input, code) => {
    expect(await readAndDecodeUtf8(new Blob([input]))).toEqual({ ok: false, code });
  });

  it("returns READ_FAILED when Blob.arrayBuffer rejects", async () => {
    const file = new Blob(["id"]);
    vi.spyOn(file, "arrayBuffer").mockRejectedValue(new Error("private path"));
    expect(await readAndDecodeUtf8(file)).toEqual({ ok: false, code: "READ_FAILED" });
  });

  it("delegates preflight to a single Blob read", async () => {
    const file = new Blob(["id\nMUG-001"]);
    const read = vi.spyOn(file, "arrayBuffer");
    expect(await preflight(file)).toEqual({ ok: true });
    expect(read).toHaveBeenCalledTimes(1);
  });
});
