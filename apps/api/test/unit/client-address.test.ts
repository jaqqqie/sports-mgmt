/** Address choice for the unauthenticated rate limit (contracts/api.md "Rate limits", TRUST_PROXY_HOPS). */
import { describe, expect, it } from "vitest";
import { pickClientAddress } from "../../src/middleware/auth.js";

describe("pickClientAddress", () => {
  it("uses the socket address and ignores X-Forwarded-For by default (0 hops)", () => {
    expect(pickClientAddress("198.51.100.7", "203.0.113.1", 0)).toBe("203.0.113.1");
  });

  it("takes the Nth address from the right when N hops are trusted", () => {
    const xff = "6.6.6.6, 198.51.100.7, 10.0.0.2";
    expect(pickClientAddress(xff, "10.0.0.9", 1)).toBe("10.0.0.2");
    expect(pickClientAddress(xff, "10.0.0.9", 2)).toBe("198.51.100.7");
    expect(pickClientAddress(xff, "10.0.0.9", 3)).toBe("6.6.6.6");
  });

  it("a spoofed left-hand entry never wins with one trusted proxy", () => {
    expect(pickClientAddress("1.2.3.4, 198.51.100.7", "10.0.0.9", 1)).toBe("198.51.100.7");
  });

  it("falls back to the socket when the header is absent or has fewer entries than hops", () => {
    expect(pickClientAddress(undefined, "203.0.113.1", 1)).toBe("203.0.113.1");
    expect(pickClientAddress("198.51.100.7", "203.0.113.1", 2)).toBe("203.0.113.1");
  });

  it("is 'unknown' with no socket and no trusted header", () => {
    expect(pickClientAddress("198.51.100.7", undefined, 0)).toBe("unknown");
  });
});
