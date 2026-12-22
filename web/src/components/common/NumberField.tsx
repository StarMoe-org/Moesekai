"use client";
import { TextField, type TextFieldProps } from "@/components/md3";
import { useNumberDraft } from "@/hooks/useNumberDraft";

interface NumberFieldProps extends Omit<TextFieldProps, "type" | "inputMode" | "value" | "min" | "max" | "step" | "onChange" | "onValueChange" | "onBlur" | "onKeyDown"> {
    value: number;
    min: number;
    max: number;
    onCommit: (value: number) => void;
}

/** A text field for a whole number between `min` and `max`; see `useNumberDraft`. */
export default function NumberField({ value, min, max, onCommit, ...rest }: NumberFieldProps) {
    const draft = useNumberDraft({ value, min, max, onCommit });
    return <TextField {...rest} {...draft} />;
}
