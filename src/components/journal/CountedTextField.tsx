import TextField from "@mui/material/TextField";

interface CountedTextFieldProps {
  label: string;
  value: string;
  maxLength: number;
  onChange: (value: string) => void;
  multiline?: boolean;
  size?: "small" | "medium";
  autoFocus?: boolean;
}

// Text field capped at maxLength, with a visible "n/max" counter.
export function CountedTextField({
  label,
  value,
  maxLength,
  onChange,
  multiline = false,
  size = "medium",
  autoFocus = false,
}: CountedTextFieldProps) {
  return (
    <TextField
      fullWidth
      label={label}
      value={value}
      size={size}
      autoFocus={autoFocus}
      onChange={(e) => {
        onChange(e.target.value.slice(0, maxLength));
      }}
      helperText={`${String(value.length)}/${String(maxLength)}`}
      slotProps={{
        htmlInput: { maxLength },
        formHelperText: { sx: { textAlign: "right", mx: 0 } },
      }}
      {...(multiline ? { multiline: true, minRows: 3, maxRows: 8 } : {})}
    />
  );
}
