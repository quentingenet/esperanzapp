import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import { useTagLabel } from "@/hooks/useTagLabel";
import { COLORS } from "@/theme/tokens";
import { tagSelectionKey, topTags, type TagSelection } from "@/utils/journal";

interface TopTriggersProps {
  relapseTags: Readonly<Record<string, readonly TagSelection[]>>;
  totalRelapses: number;
}

// The habit's recurring relapse triggers, with how many relapses each was part of.
export function TopTriggers({ relapseTags, totalRelapses }: TopTriggersProps) {
  const { t } = useTranslation();
  const tagLabel = useTagLabel("trigger");
  const rows = topTags(relapseTags).flatMap(({ tag, count }) => {
    const label = tagLabel(tag);
    return label ? [{ key: tagSelectionKey(tag), label, count }] : [];
  });
  if (rows.length === 0) return null;
  return (
    <Box
      component="section"
      aria-labelledby="top-triggers-title"
      sx={{ mt: 1.5, p: 1.5, borderRadius: 2, bgcolor: COLORS.pastelBlueBg }}
    >
      <Typography
        id="top-triggers-title"
        variant="subtitle2"
        component="h3"
        sx={{ fontWeight: 700, mb: 0.5 }}
      >
        {t("stats.topTriggers")}
      </Typography>
      <Box component="ol" sx={{ m: 0, p: 0, listStyle: "none" }}>
        {rows.map(({ key, label, count }) => (
          <Box
            component="li"
            key={key}
            sx={{ display: "flex", justifyContent: "space-between", gap: 1, py: 0.25 }}
          >
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {label}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {t("stats.triggerShare", { count, total: Math.max(count, totalRelapses) })}
            </Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
}
