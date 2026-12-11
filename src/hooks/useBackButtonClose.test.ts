import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useBackButtonClose } from "./useBackButtonClose";
import { closeTopBackHandler } from "@/utils/backButtonStack";

describe("useBackButtonClose", () => {
  it("back closes the overlay while it is open", () => {
    const onClose = vi.fn();
    renderHook(() => {
      useBackButtonClose(true, onClose);
    });
    expect(closeTopBackHandler()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does nothing while closed: back keeps its usual behavior", () => {
    const onClose = vi.fn();
    renderHook(() => {
      useBackButtonClose(false, onClose);
    });
    expect(closeTopBackHandler()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("releases back once the overlay closes", () => {
    const onClose = vi.fn();
    const { rerender } = renderHook(
      ({ open }) => {
        useBackButtonClose(open, onClose);
      },
      { initialProps: { open: true } },
    );
    rerender({ open: false });
    expect(closeTopBackHandler()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("releases back on unmount", () => {
    const onClose = vi.fn();
    const { unmount } = renderHook(() => {
      useBackButtonClose(true, onClose);
    });
    unmount();
    expect(closeTopBackHandler()).toBe(false);
  });

  it("closes the overlay on top first when several are stacked", () => {
    const closeSheet = vi.fn();
    const closeConfirm = vi.fn();
    renderHook(() => {
      useBackButtonClose(true, closeSheet);
    });
    const confirm = renderHook(() => {
      useBackButtonClose(true, closeConfirm);
    });

    closeTopBackHandler();
    expect(closeConfirm).toHaveBeenCalledTimes(1);
    expect(closeSheet).not.toHaveBeenCalled();

    confirm.unmount();
    closeTopBackHandler();
    expect(closeSheet).toHaveBeenCalledTimes(1);
  });

  it("calls the latest onClose without re-registering", () => {
    const first = vi.fn();
    const latest = vi.fn();
    const { rerender } = renderHook(
      ({ onClose }) => {
        useBackButtonClose(true, onClose);
      },
      { initialProps: { onClose: first } },
    );
    rerender({ onClose: latest });
    closeTopBackHandler();
    expect(latest).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it("reopening registers again", () => {
    const onClose = vi.fn();
    const { rerender } = renderHook(
      ({ open }) => {
        useBackButtonClose(open, onClose);
      },
      { initialProps: { open: true } },
    );
    rerender({ open: false });
    rerender({ open: true });
    expect(closeTopBackHandler()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
