import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import Drawer from "@mui/material/Drawer";
import Typography from "@mui/material/Typography";
import { useBackButtonClose } from "@/hooks/useBackButtonClose";

interface FormSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  actions: ReactNode;
  children: ReactNode;
}

// Bottom sheet for create/edit forms. Its height is fixed (dvh, so it follows the Android
// keyboard), never derived from its content: selecting an item or toggling a field scrolls
// the body instead of resizing the sheet. Title and actions stay pinned. The body is a flex
// column, so a child with `flex: 1` (e.g. a long type list) takes the remaining space.
export function FormSheet({ open, onClose, title, actions, children }: FormSheetProps) {
  useBackButtonClose(open, onClose);

  return (
    <Drawer
      anchor="bottom"
      open={open}
      onClose={onClose}
      slotProps={{
        paper: {
          sx: {
            borderRadius: "16px 16px 0 0",
            height: "calc(100dvh - max(env(safe-area-inset-top), 24px) - 24px)",
            display: "flex",
            flexDirection: "column",
          },
        },
      }}
    >
      <Typography variant="h6" sx={{ fontWeight: 700, px: 2, pt: 2, pb: 2 }}>
        {title}
      </Typography>
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          px: 2,
        }}
      >
        {children}
      </Box>
      <Box sx={{ px: 2, pt: 2, pb: "calc(16px + env(safe-area-inset-bottom))" }}>{actions}</Box>
    </Drawer>
  );
}
