import { create } from "zustand";

type Severity = "success" | "error" | "warning" | "info";

export interface ToastAction {
  label: string;
  onAction: () => void;
}

interface ToastStore {
  open: boolean;
  message: string;
  severity: Severity;
  action: ToastAction | null;
  // Incremented on every show() so a new toast restarts its auto-hide timer.
  seq: number;
  show: (message: string, severity?: Severity, action?: ToastAction) => void;
  hide: () => void;
}

export const useToastStore = create<ToastStore>((set) => ({
  open: false,
  message: "",
  severity: "success",
  action: null,
  seq: 0,
  show: (message, severity = "success", action) =>
    set((s) => ({ open: true, message, severity, action: action ?? null, seq: s.seq + 1 })),
  hide: () => set({ open: false }),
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
