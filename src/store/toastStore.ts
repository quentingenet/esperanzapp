import { create } from "zustand";

type Severity = "success" | "error" | "warning" | "info";

export interface ToastAction {
  label: string;
  onAction: () => void;
}

type PendingToast = { message: string; severity: Severity; action: ToastAction | null };

interface ToastStore {
  open: boolean;
  message: string;
  severity: Severity;
  action: ToastAction | null;
  // Incremented on every show() so a new toast restarts its auto-hide timer.
  seq: number;
  // While > 0 (a bottom sheet is open), toasts wait in `pending` instead of covering it.
  holds: number;
  pending: PendingToast | null;
  show: (message: string, severity?: Severity, action?: ToastAction) => void;
  hide: () => void;
  hold: () => void;
  release: () => void;
}

export const useToastStore = create<ToastStore>((set) => ({
  open: false,
  message: "",
  severity: "success",
  action: null,
  seq: 0,
  holds: 0,
  pending: null,
  show: (message, severity = "success", action) =>
    set((s) =>
      s.holds > 0
        ? { pending: { message, severity, action: action ?? null } }
        : { open: true, message, severity, action: action ?? null, seq: s.seq + 1 },
    ),
  hide: () => set({ open: false }),
  // A toast already on screen is put back in the queue, to show again once released.
  hold: () =>
    set((s) => ({
      holds: s.holds + 1,
      open: false,
      pending: s.open ? { message: s.message, severity: s.severity, action: s.action } : s.pending,
    })),
  release: () =>
    set((s) => {
      const holds = Math.max(0, s.holds - 1);
      if (holds > 0 || !s.pending) return { holds };
      return { holds, pending: null, open: true, ...s.pending, seq: s.seq + 1 };
    }),
}));

export const toast = {
  success: (message: string) => useToastStore.getState().show(message, "success"),
  error: (message: string) => useToastStore.getState().show(message, "error"),
  warning: (message: string) => useToastStore.getState().show(message, "warning"),
  info: (message: string) => useToastStore.getState().show(message, "info"),
  // Success toast with an action button (e.g. "Undo"), shown longer than a plain toast.
  withAction: (message: string, action: ToastAction) =>
    useToastStore.getState().show(message, "success", action),
};
