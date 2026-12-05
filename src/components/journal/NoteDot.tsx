import Box from "@mui/material/Box";
import { COLORS } from "@/theme/tokens";

// Marks a calendar day that has a note.
export function NoteDot() {
  return (
    <Box
      aria-hidden="true"
      sx={{
        position: "absolute",
        top: 3,
        right: 3,
        width: 6,
        height: 6,
        borderRadius: "50%",
        bgcolor: COLORS.successGreen,
        pointerEvents: "none",
      }}
    />
  );
}
