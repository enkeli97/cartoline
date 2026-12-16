import { afterEach, describe, expect, it, vi } from "vitest";
import { SecurityLogThrottle, securityLog } from "../../src/server/log.js";

describe("securityLog", () => {
  afterEach(() => vi.restoreAllMocks());

  it("securityLog drops unknown fields and truncates", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    securityLog("login_failed", { userId: "antonio", ip: "1".repeat(300), password: "hunter2", token: "t" } as never);
    expect(warn).toHaveBeenCalledTimes(1);
    const line = JSON.parse(warn.mock.calls[0]![0] as string);
    expect(Object.keys(line).sort()).toEqual(["event", "ip", "userId"]);
    expect(line.event).toBe("login_failed");
    expect(line.ip).toHaveLength(100);
  });

  it("suppressed must be a positive safe integer, anything else is dropped", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    securityLog("host_rejected", { reason: "host", suppressed: 3 });
    securityLog("host_rejected", { reason: "host", suppressed: "3" as never });
    securityLog("host_rejected", { reason: "host", suppressed: 1.5 });
    securityLog("host_rejected", { reason: "host", suppressed: Number.MAX_SAFE_INTEGER + 2 });
    expect(warn.mock.calls.map((c) => JSON.parse(c[0] as string))).toEqual([
      { event: "host_rejected", reason: "host", suppressed: 3 },
      { event: "host_rejected", reason: "host" },
      { event: "host_rejected", reason: "host" },
      { event: "host_rejected", reason: "host" },
    ]);
  });
});

describe("SecurityLogThrottle", () => {
  afterEach(() => vi.restoreAllMocks());

  it("one line per event, reason and ip a minute, then the suppressed count", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let t = 0;
    const log = new SecurityLogThrottle({ now: () => t });
    for (let i = 0; i < 5; i++) log.log("rate_limited", { ip: "1.1.1.1", reason: "dcr" });
    log.log("rate_limited", { ip: "2.2.2.2", reason: "dcr" });
    log.log("rate_limited", { ip: "1.1.1.1", reason: "authorize" });
    t += 60_000;
    log.log("rate_limited", { ip: "1.1.1.1", reason: "dcr" });
    expect(warn.mock.calls.map((c) => JSON.parse(c[0] as string))).toEqual([
      { event: "rate_limited", ip: "1.1.1.1", reason: "dcr" },
      { event: "rate_limited", ip: "2.2.2.2", reason: "dcr" },
      { event: "rate_limited", ip: "1.1.1.1", reason: "authorize" },
      { event: "rate_limited", ip: "1.1.1.1", reason: "dcr", suppressed: 4 },
    ]);
  });
});
