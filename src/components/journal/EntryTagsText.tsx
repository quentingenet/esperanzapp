import Typography from "@mui/material/Typography";
import { useTagLabel } from "@/hooks/useTagLabel";
import type { TagKind, TagSelection } from "@/utils/journal";

interface EntryTagsTextProps {
  kind: TagKind;
  tags: TagSelection[] | undefined;
}

// Discreet one-line display of an entry's words ("stress - fatigue").
export function EntryTagsText({ kind, tags = [] }: EntryTagsTextProps) {
  const tagLabel = useTagLabel(kind);
  const labels = tags.flatMap((tag) => tagLabel(tag) ?? []);
  if (labels.length === 0) return null;
  return (
    <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.25 }}>
      {labels.join(" - ")}
    </Typography>
  );
}
