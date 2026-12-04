import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppToast } from "./AppToast";
import { toast, useToastStore } from "@/store/toastStore";

afterEach(() => {
  act(() => {
    useToastStore.getState().hide();
  });
});

describe("AppToast", () => {
  it("a plain toast has no action button", () => {
    render(<AppToast />);
    act(() => {
      toast.success("Saved");
    });
    expect(screen.getByText("Saved")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  it("an action toast runs its action once and closes", async () => {
    const onAction = vi.fn();
    render(<AppToast />);
    act(() => {
      toast.withAction("Relapse recorded", { label: "Undo", onAction });
    });
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onAction).toHaveBeenCalledOnce();
    expect(useToastStore.getState().open).toBe(false);
  });

  it("an action toast survives a tap elsewhere", async () => {
    render(
      <>
        <button type="button">elsewhere</button>
        <AppToast />
      </>,
    );
    act(() => {
      toast.withAction("Relapse recorded", { label: "Undo", onAction: vi.fn() });
    });
    await userEvent.click(screen.getByRole("button", { name: "elsewhere" }));
    expect(useToastStore.getState().open).toBe(true);
  });

  it("an action toast stays 6s, then hides; a later plain toast drops the action", () => {
    vi.useFakeTimers();
    try {
      render(<AppToast />);
      act(() => {
        toast.withAction("Relapse recorded", { label: "Undo", onAction: vi.fn() });
      });
      act(() => {
        vi.advanceTimersByTime(5_000);
      });
      expect(useToastStore.getState().open).toBe(true);
      act(() => {
        vi.advanceTimersByTime(1_100);
      });
      expect(useToastStore.getState().open).toBe(false);
      act(() => {
        toast.error("Oops");
      });
      expect(useToastStore.getState().action).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
