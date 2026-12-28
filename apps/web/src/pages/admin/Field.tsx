import { useId } from "react";

interface FieldProps {
  label: string;
  value: string;
  onChange?: (value: string) => void;
  type?: "text" | "url" | "datetime-local";
  decimal?: boolean;
  multiline?: boolean;
  full?: boolean;
  placeholder?: string;
  /** Minimum height in pixels, for long multiline values. */
  minHeight?: number;
}

/** A labelled text input. Read-only without `onChange`. */
export function Field({
  label,
  value,
  onChange,
  type = "text",
  decimal = false,
  multiline = false,
  full = false,
  placeholder,
  minHeight,
}: FieldProps) {
  const id = useId();
  const shared = {
    id,
    value,
    placeholder,
    readOnly: !onChange,
    onChange: (event: { target: { value: string } }) => onChange?.(event.target.value),
  };
  return (
    <div className={full ? "field full" : "field"}>
      <label htmlFor={id}>{label}</label>
      {multiline ? (
        <textarea {...shared} style={{ minHeight }} />
      ) : (
        <input {...shared} type={type} inputMode={decimal ? "decimal" : undefined} />
      )}
    </div>
  );
}
