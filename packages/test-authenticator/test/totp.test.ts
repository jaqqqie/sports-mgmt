import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { base32Decode, totpCode } from "../src/totp.js";

// RFC 6238 appendix B secret "12345678901234567890" (SHA-1), last 6 of the 8-digit values.
const SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

describe("totpCode", () => {
  it("matches the RFC 6238 vectors", () => {
    expect(totpCode(SECRET, 59_000)).toBe("287082");
    expect(totpCode(SECRET, 1_111_111_109_000)).toBe("081804");
    expect(totpCode(SECRET, 1_111_111_111_000)).toBe("050471");
    expect(totpCode(SECRET, 1_234_567_890_000)).toBe("005924");
    expect(totpCode(SECRET, 2_000_000_000_000)).toBe("279037");
  });
  it("is stable inside a 30 s step and changes at the boundary", () => {
    const t = 1_700_000_010_000 - (1_700_000_010_000 % 30_000);
    expect(totpCode(SECRET, t)).toBe(totpCode(SECRET, t + 29_999));
    expect(totpCode(SECRET, t)).not.toBe(totpCode(SECRET, t + 30_000));
  });
  it("accepts lower case, spaces and padding", () => {
    expect(totpCode("gezd gnbv gy3t qojq gezd gnbv gy3t qojq====", 59_000)).toBe("287082");
  });
  it("agrees with node:crypto for an arbitrary secret", () => {
    const secret = "JBSWY3DPEHPK3PXP";
    const key = Buffer.from(base32Decode(secret));
    const now = 1_765_000_000_000;
    const ctr = Buffer.alloc(8);
    ctr.writeBigUInt64BE(BigInt(Math.floor(now / 30000)));
    const h = createHmac("sha1", key).update(ctr).digest();
    const o = (h[19] as number) & 15;
    const want = String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
    expect(totpCode(secret, now)).toBe(want);
  });
  it("defaults to the current time and rejects bad base32", () => {
    expect(totpCode(SECRET)).toMatch(/^\d{6}$/);
    expect(() => totpCode("not*base32")).toThrow();
  });
});
