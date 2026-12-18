import { describe, expect, it, vi } from "vitest";
import { compareSemver, fetchLatestVersion, runSelfUpdate } from "../src/utils/updater.js";

describe("updater", () => {
  it("compares semver versions accurately", () => {
    expect(compareSemver("0.2.0", "0.2.1")).toBe(-1);
    expect(compareSemver("0.2.0", "0.10.0")).toBe(-1);
    expect(compareSemver("v0.2.0", "0.2.0")).toBe(0);
    expect(compareSemver("0.3.0", "0.2.9")).toBe(1);
  });

  it("reports up-to-date when current matches latest without installing", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ version: "0.2.0" })
    }));
    const installFn = vi.fn();

    const result = await runSelfUpdate({
      currentVersion: "0.2.0",
      fetchImpl,
      installFn
    });

    expect(result).toEqual({
      updated: false,
      updateAvailable: false,
      currentVersion: "0.2.0",
      latestVersion: "0.2.0"
    });
    expect(installFn).not.toHaveBeenCalled();
  });

  it("reports available update in --check mode without installing", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ version: "0.3.0" })
    }));
    const installFn = vi.fn();

    const result = await runSelfUpdate({
      currentVersion: "0.2.0",
      checkOnly: true,
      fetchImpl,
      installFn
    });

    expect(result).toEqual({
      updated: false,
      updateAvailable: true,
      currentVersion: "0.2.0",
      latestVersion: "0.3.0"
    });
    expect(installFn).not.toHaveBeenCalled();
  });

  it("installs global update when newer version exists and confirmed", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ version: "0.2.1" })
    }));
    const installFn = vi.fn(async () => {});

    const result = await runSelfUpdate({
      currentVersion: "0.2.0",
      yes: true,
      fetchImpl,
      installFn
    });

    expect(result).toEqual({
      updated: true,
      updateAvailable: true,
      currentVersion: "0.2.0",
      latestVersion: "0.2.1"
    });
    expect(installFn).toHaveBeenCalledTimes(1);
  });

  it("throws a clear error when registry check fails", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: false,
      status: 503
    }));

    await expect(fetchLatestVersion({ fetchImpl })).rejects.toThrow(/HTTP 503/);
  });
});
