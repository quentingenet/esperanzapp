import { afterEach, describe, expect, it, vi } from "vitest";
import { closeTopBackHandler, handleBackButton, pushBackHandler } from "./backButtonStack";

const actions = () => ({ goHome: vi.fn(), goBack: vi.fn(), exitApp: vi.fn() });

const removers: (() => void)[] = [];
const push = (close: () => void) => {
  const remove = pushBackHandler(close);
  removers.push(remove);
  return remove;
};

afterEach(() => {
  removers.splice(0).forEach((remove) => {
    remove();
  });
});

describe("handleBackButton", () => {
  it("on Home with a popup open: closes the popup, never the app", () => {
    const close = vi.fn();
    push(close);
    const a = actions();
    handleBackButton(true, false, a);
    expect(close).toHaveBeenCalledTimes(1);
    expect(a.exitApp).not.toHaveBeenCalled();
    expect(a.goHome).not.toHaveBeenCalled();
  });

  it("on another tab with a popup open: closes the popup and stays on the tab", () => {
    const close = vi.fn();
    push(close);
    const a = actions();
    handleBackButton(false, false, a);
    expect(close).toHaveBeenCalledTimes(1);
    expect(a.goHome).not.toHaveBeenCalled();
  });

  it("without popup on another tab: goes back to Home (unchanged)", () => {
    const a = actions();
    handleBackButton(false, true, a);
    expect(a.goHome).toHaveBeenCalledTimes(1);
    expect(a.goBack).not.toHaveBeenCalled();
  });

  it("without popup on Home with history: navigates back (unchanged)", () => {
    const a = actions();
    handleBackButton(true, true, a);
    expect(a.goBack).toHaveBeenCalledTimes(1);
  });

  it("without popup on Home and no history: leaves the app (unchanged)", () => {
    const a = actions();
    handleBackButton(true, false, a);
    expect(a.exitApp).toHaveBeenCalledTimes(1);
  });

  it("a removed handler no longer intercepts back", () => {
    const close = vi.fn();
    const remove = push(close);
    remove();
    remove();
    const a = actions();
    handleBackButton(true, false, a);
    expect(close).not.toHaveBeenCalled();
    expect(a.exitApp).toHaveBeenCalledTimes(1);
  });

  it("removing a lower handler keeps the top one on top", () => {
    const lower = vi.fn();
    const top = vi.fn();
    const removeLower = push(lower);
    push(top);
    removeLower();
    expect(closeTopBackHandler()).toBe(true);
    expect(top).toHaveBeenCalledTimes(1);
    expect(lower).not.toHaveBeenCalled();
  });
});
