import { useEffect, useRef } from "react";
import { pushBackHandler } from "@/utils/backButtonStack";

// While `open`, the Android back button calls `onClose` instead of leaving the screen.
export function useBackButtonClose(open: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    return pushBackHandler(() => {
      onCloseRef.current();
    });
  }, [open]);
}
