import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast, useToastStore } from "./toastStore";

beforeEach(() => {
  useToastStore.setState({ open: false, message: "", action: null, holds: 0, pending: null });
});

describe("toast hold (a bottom sheet is open)", () => {
  it("keeps toasts waiting while held and shows the latest one once released", () => {
    const { hold, release } = useToastStore.getState();
    hold();
    toast.success("first");
    toast.success("saved");
    expect(useToastStore.getState().open).toBe(false);

    release();

    expect(useToastStore.getState()).toMatchObject({ open: true, message: "saved" });
  });

  it("takes a toast already on screen off it, and shows it again afterwards with its action", () => {
    const onAction = vi.fn();
    toast.withAction("relapse recorded", { label: "undo", onAction });
    const { hold, release } = useToastStore.getState();

    hold();
    expect(useToastStore.getState().open).toBe(false);
    release();

    expect(useToastStore.getState()).toMatchObject({ open: true, message: "relapse recorded" });
    useToastStore.getState().action?.onAction();
    expect(onAction).toHaveBeenCalled();
  });

  it("waits for every hold to be released", () => {
    const { hold, release } = useToastStore.getState();
    hold();
    hold();
    toast.info("later");
    release();
    expect(useToastStore.getState().open).toBe(false);
    release();
    expect(useToastStore.getState().open).toBe(true);
  });

  it("shows toasts right away when nothing holds them", () => {
    toast.error("now");
    expect(useToastStore.getState()).toMatchObject({
      open: true,
      message: "now",
      severity: "error",
    });
  });
});
