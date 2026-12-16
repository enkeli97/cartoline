import { afterEach, describe, expect, it, vi } from "vitest";
import { securityLog } from "../../src/server/log.js";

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
});
