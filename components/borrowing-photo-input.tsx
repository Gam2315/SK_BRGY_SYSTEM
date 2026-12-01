"use client";

import { useId, useRef, useState } from "react";

export default function BorrowingPhotoInput({
  name,
  label,
  helpText,
}: {
  name: string;
  label: string;
  helpText: string;
}) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");

  return (
    <div className="borrowing-photo-field">
      <label htmlFor={inputId}>{label}</label>
      <div className="borrowing-photo-picker">
        <button
          onClick={() => inputRef.current?.click()}
          type="button"
        >
          Choose photo
        </button>
        <span aria-live="polite" className="borrowing-photo-file-name">
          {fileName || "No photo selected"}
        </span>
        <input
          accept="image/jpeg,image/png,image/webp"
          aria-describedby={`${inputId}-help`}
          aria-label={label}
          className="borrowing-photo-input-hidden"
          capture="environment"
          id={inputId}
          name={name}
          onChange={(event) =>
            setFileName(event.currentTarget.files?.[0]?.name ?? "")
          }
          ref={inputRef}
          required
          tabIndex={-1}
          type="file"
        />
      </div>
      <small id={`${inputId}-help`}>{helpText}</small>
    </div>
  );
}
