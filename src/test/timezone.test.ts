import { describe, it, expect } from "vitest";

describe("test environment", () => {
  it("runs in a DST-observing zone unless TZ is overridden (vite.config.ts test.env)", () => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    // no Node types in the app tsconfig: reach process.env through globalThis
    const { process } = globalThis as unknown as { process: { env: Record<string, string> } };
    const expected = process.env["TZ"];
    expect(expected).toBeTruthy();
    expect(tz).toBe(expected);
  });
});
