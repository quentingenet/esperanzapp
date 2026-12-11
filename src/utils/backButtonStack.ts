// Android back button: the single Capacitor listener (App.tsx) asks this stack first, so an
// open dialog or sheet closes instead of the app. Capacitor calls every registered listener,
// so overlays register here rather than adding listeners of their own.
type CloseHandler = { close: () => void };

const stack: CloseHandler[] = [];

export function pushBackHandler(close: () => void): () => void {
  const entry: CloseHandler = { close };
  stack.push(entry);
  return () => {
    const index = stack.lastIndexOf(entry);
    if (index !== -1) stack.splice(index, 1);
  };
}

// Closes the most recently opened overlay; false when none is open.
export function closeTopBackHandler(): boolean {
  const top = stack[stack.length - 1];
  if (!top) return false;
  top.close();
  return true;
}

interface BackButtonActions {
  goHome: () => void;
  goBack: () => void;
  exitApp: () => void;
}

// Back priority: topmost open overlay, then the Home tab, then history, then leaving the app.
export function handleBackButton(
  isHome: boolean,
  canGoBack: boolean,
  actions: BackButtonActions,
): void {
  if (closeTopBackHandler()) return;
  if (!isHome) actions.goHome();
  else if (canGoBack) actions.goBack();
  else actions.exitApp();
}
