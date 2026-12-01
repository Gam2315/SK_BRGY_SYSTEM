"use client";

import Image from "next/image";
import { useId, useRef } from "react";

export default function BorrowingEvidencePhoto({
  src,
  label,
  alt,
}: {
  src: string;
  label: string;
  alt: string;
}) {
  const previewId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);

  return (
    <div className="borrowing-evidence-preview">
      <button
        aria-controls={`${previewId}-dialog`}
        aria-haspopup="dialog"
        className="borrowing-evidence-preview-toggle"
        onClick={() => dialogRef.current?.showModal()}
        type="button"
      >
        View {label}
      </button>
      <dialog
        aria-labelledby={`${previewId}-title`}
        className="application-document-preview"
        id={`${previewId}-dialog`}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            dialogRef.current?.close();
          }
        }}
        ref={dialogRef}
      >
        <div className="application-document-preview-header">
          <h2 id={`${previewId}-title`}>
            {label.charAt(0).toUpperCase() + label.slice(1)}
          </h2>
          <button
            aria-label="Close evidence photo preview"
            className="application-document-preview-close"
            onClick={() => dialogRef.current?.close()}
            type="button"
          >
            Close
          </button>
        </div>
        <div className="application-document-preview-image">
          <Image
            alt={alt}
            fill
            priority
            sizes="calc(100vw - 24px)"
            src={src}
            unoptimized
          />
        </div>
      </dialog>
    </div>
  );
}
