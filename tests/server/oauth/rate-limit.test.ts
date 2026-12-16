import { describe, expect, it } from "vitest";
import { clientIp } from "../../../src/server/oauth/client-ip.js";
import { RateLimiter } from "../../../src/server/oauth/rate-limit.js";

describe("RateLimiter", () => {
  it("blocks at the limit for a full window and then recovers", () => {
    let t = 0;
    const r = new RateLimiter({ limit: 3, windowMs: 1000, now: () => t });
    expect(r.hit("a").ok).toBe(true);
    expect(r.hit("a").ok).toBe(true);
    t = 900;
    expect(r.hit("a").ok).toBe(true); // third reaches the limit, window restarts from here
    expect(r.hit("a").ok).toBe(false);
    t = 1500;
    expect(r.peek("a")).toEqual({ ok: false, retryAfterS: 1 });
    expect(r.peek("b").ok).toBe(true);
    t = 1901;
    expect(r.peek("a").ok).toBe(true);
    expect(r.size).toBe(0);
  });

  it("peek does not count and reset clears", () => {
    const r = new RateLimiter({ limit: 1, windowMs: 1000, now: () => 0 });
    expect(r.peek("a").ok).toBe(true);
    expect(r.size).toBe(0);
    r.hit("a");
    expect(r.peek("a").ok).toBe(false);
    r.reset("a");
    expect(r.peek("a").ok).toBe(true);
  });

  it("caps the number of keys", () => {
    const r = new RateLimiter({ limit: 5, windowMs: 1000, now: () => 0 });
    for (let i = 0; i < 10_050; i++) r.hit(`k${i}`);
    expect(r.size).toBeLessThanOrEqual(10_000);
  });
});

describe("clientIp", () => {
  const h = (v?: string) => new Headers(v ? { "x-forwarded-for": v } : {});
  it("uses the rightmost valid entry, else local", () => {
    expect(clientIp(h())).toBe("local");
    expect(clientIp(h("1.2.3.4"))).toBe("1.2.3.4");
    expect(clientIp(h("9.9.9.9, 1.2.3.4"))).toBe("1.2.3.4");
    expect(clientIp(h("1.2.3.4, evil"))).toBe("local");
    expect(clientIp(h("2001:db8::1"))).toBe("2001:db8::1");
  });
});
