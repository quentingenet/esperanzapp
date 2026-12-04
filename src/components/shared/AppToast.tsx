import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Snackbar from "@mui/material/Snackbar";
import { useToastStore } from "@/store/toastStore";

const DURATION_MS = 3000;
// Long enough to read the message and reach the action button.
const ACTION_DURATION_MS = 6000;

export function AppToast() {
  const { open, message, severity, action, seq, hide } = useToastStore();
  return (
    <Snackbar
      key={seq}
      open={open}
      autoHideDuration={action ? ACTION_DURATION_MS : DURATION_MS}
      onClose={(_, reason) => {
        // A stray tap elsewhere must not take the action (undo) away before it can be used.
        if (action && reason === "clickaway") return;
        hide();
      }}
      anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      sx={{
        bottom: "calc(80px + max(env(safe-area-inset-bottom), 28px) + 8px)",
        width: "80%",
        maxWidth: 480,
      }}
    >
      <Alert
        onClose={hide}
        severity={severity}
        variant="filled"
        sx={{ width: "100%", alignItems: "center" }}
        {...(action
          ? {
              action: (
                <Button
                  color="inherit"
                  size="small"
                  sx={{ fontWeight: 700 }}
                  onClick={() => {
                    hide();
                    action.onAction();
                  }}
                >
                  {action.label}
                </Button>
              ),
            }
          : {})}
      >
        {message}
      </Alert>
    </Snackbar>
  );
}
