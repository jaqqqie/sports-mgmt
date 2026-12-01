import { describe, expect, it } from "vitest";
import { type CborValue, cborDecode, cborEncode } from "../src/cbor.js";

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

describe("cbor", () => {
  it("encodes RFC 8949 appendix A vectors", () => {
    expect(hex(cborEncode(0))).toBe("00");
    expect(hex(cborEncode(23))).toBe("17");
    expect(hex(cborEncode(24))).toBe("1818");
    expect(hex(cborEncode(1000))).toBe("1903e8");
    expect(hex(cborEncode(1000000))).toBe("1a000f4240");
    expect(hex(cborEncode(1000000000000))).toBe("1b000000e8d4a51000");
    expect(hex(cborEncode(-1))).toBe("20");
    expect(hex(cborEncode(-7))).toBe("26");
    expect(hex(cborEncode(-1000))).toBe("3903e7");
    expect(hex(cborEncode("IETF"))).toBe("6449455446");
    expect(hex(cborEncode(Uint8Array.of(1, 2, 3, 4)))).toBe("4401020304");
    expect(hex(cborEncode([1, [2, 3]]))).toBe("8201820203");
    expect(
      hex(
        cborEncode(
          new Map<CborValue, CborValue>([
            [1, 2],
            [3, 4],
          ]),
        ),
      ),
    ).toBe("a201020304");
    expect(hex(cborEncode(false))).toBe("f4");
    expect(hex(cborEncode(null))).toBe("f6");
  });
  it("round-trips a COSE-like map and keeps insertion order", () => {
    const m = new Map<CborValue, CborValue>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, new Uint8Array(32).fill(7)],
      ["é", [true, null]],
    ]);
    const back = cborDecode(cborEncode(m)) as Map<CborValue, CborValue>;
    expect([...back.keys()]).toEqual([1, 3, -1, -2, "é"]);
    expect(back.get(-2)).toEqual(new Uint8Array(32).fill(7));
    expect(back.get("é")).toEqual([true, null]);
  });
  it("rejects unsupported values and bad input", () => {
    expect(() => cborEncode(1.5)).toThrow();
    expect(() => cborEncode(undefined as unknown as CborValue)).toThrow();
    expect(() => cborDecode(Uint8Array.of(0x18))).toThrow(/truncated/);
    expect(() => cborDecode(Uint8Array.of(0x00, 0x00))).toThrow(/trailing/);
  });
});
