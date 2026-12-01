"use client";

import { useActionState } from "react";
import {
  submitBorrowingReturnEvidence,
  submitBorrowingItem,
  type BorrowingItemActionState,
} from "@/app/actions/borrowing-items";
import {
  isBorrowingItemOverdue,
} from "@/lib/borrowing-items";
import type { BorrowingItem } from "@/lib/supabase/database.types";
import BorrowingEvidencePhoto from "@/components/borrowing-evidence-photo";
import BorrowingPhotoInput from "@/components/borrowing-photo-input";

type BorrowingItemWithEvidence = BorrowingItem & {
  evidence_url: string | null;
  return_evidence_url: string | null;
  return_evidence_error: string | null;
};

function formatBorrowingDate(value: string) {
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00Z`));
}

export default function ResidentBorrowing({
  records,
  error,
  hasOverdueItem: hasOverdueItemFromServer,
  today,
}: {
  records: BorrowingItemWithEvidence[];
  error?: string;
  hasOverdueItem: boolean;
  today: string;
}) {
  const [state, formAction, pending] = useActionState<
    BorrowingItemActionState,
    FormData
  >(submitBorrowingItem, {});
  const hasOverdueItem =
    hasOverdueItemFromServer ||
    records.some((record) =>
      isBorrowingItemOverdue(
        record.expected_return_on,
        record.return_verified_at,
        today,
      ),
    );
  const isBorrowingDisabled = Boolean(error) || hasOverdueItem;

  return (
    <section aria-labelledby="borrowing-heading" className="resident-borrowing-section">
      <div className="dashboard-section-title">
        <div>
          <span className="section-kicker">BARANGAY EQUIPMENT</span>
          <h2 id="borrowing-heading">Borrowing items</h2>
        </div>
        <span className="dashboard-section-note">
          {records.length} {records.length === 1 ? "record" : "records"}
        </span>
      </div>
      <p className="resident-borrowing-intro">
        Record an item you have received from the barangay and attach a photo
        showing the item at handover. Your records and photos are private to
        your account and barangay administrators.
      </p>

      {hasOverdueItem && (
        <div className="borrowing-restriction-notice" role="alert">
          <strong>Another item cannot be borrowed yet</strong>
          <p>
            Submit a photo showing each overdue item being returned. Borrowing
            will be available again after a barangay administrator verifies
            every return.
          </p>
        </div>
      )}
      {error && (
        <div className="borrowing-restriction-notice" role="alert">
          <strong>Borrowing availability could not be confirmed</strong>
          <p>
            Fix the record or photo loading issue before submitting another
            borrowing request.
          </p>
        </div>
      )}

      <div className="resident-borrowing-layout">
        <form action={formAction} className="resident-borrowing-form">
          <h3>Record a borrowed item</h3>
          <label>
            <span>Item name</span>
            <input
              autoComplete="off"
              maxLength={120}
              name="item_name"
              placeholder="For example, folding table"
              required
            />
          </label>
          <label>
            <span>
              Purpose <small>(optional)</small>
            </span>
            <textarea
              maxLength={1000}
              name="purpose"
              placeholder="What will the item be used for?"
              rows={3}
            />
          </label>
          <div className="resident-borrowing-dates">
            <label>
              <span>Date borrowed</span>
              <input max={today} name="borrowed_on" required type="date" />
            </label>
            <label>
              <span>Expected return date</span>
              <input min={today} name="expected_return_on" required type="date" />
            </label>
          </div>
          <BorrowingPhotoInput
            helpText="On a phone, choose the camera to take a handover photo. JPG, PNG, or WebP; up to 5 MB."
            label="Photo evidence"
            name="evidence"
          />
          {state.error && (
            <p className="application-form-message error" role="alert">
              {state.error}
            </p>
          )}
          {state.success && (
            <p className="application-form-message success" role="status">
              {state.success}
            </p>
          )}
          <button disabled={pending || isBorrowingDisabled} type="submit">
            {pending
              ? "Saving record..."
              : hasOverdueItem
                ? "Return overdue item first"
                : error
                  ? "Borrowing temporarily unavailable"
                  : "Save borrowing record"}
          </button>
        </form>

        <div className="resident-borrowing-records">
          <h3>Your borrowing history</h3>
          {error ? (
            <p className="resident-application-load-error" role="alert">
              Borrowing records could not be loaded: {error}. Ask the
              administrator to run <code>supabase/borrowing-items.sql</code>.
            </p>
          ) : records.length === 0 ? (
            <div className="resident-empty-state">
              <span className="resident-empty-icon" aria-hidden="true">
                ▤
              </span>
              <div>
                <strong>No borrowing records yet</strong>
                <p>Records you submit will appear here with their evidence photos.</p>
              </div>
            </div>
          ) : (
            <ul>
              {records.map((record) => (
                <li key={record.id}>
                  <div>
                    <strong>{record.item_name}</strong>
                    <span
                      className={`resident-borrowing-status${
                        record.return_verified_at
                          ? " returned"
                          : record.return_evidence_path
                            ? " pending"
                            : isBorrowingItemOverdue(
                                record.expected_return_on,
                                record.return_verified_at,
                                today,
                              )
                              ? " overdue"
                              : ""
                      }`}
                    >
                      {record.return_verified_at
                        ? "Returned and verified"
                        : record.return_evidence_path
                          ? "Return evidence pending administrator review"
                          : isBorrowingItemOverdue(
                                record.expected_return_on,
                                record.return_verified_at,
                                today,
                              )
                            ? "Overdue — return required"
                            : "Borrowed"}
                    </span>
                    <small>
                      Borrowed {formatBorrowingDate(record.borrowed_on)} ·
                      Return by {formatBorrowingDate(record.expected_return_on)}
                    </small>
                    {record.purpose && <small>{record.purpose}</small>}
                    {record.return_evidence_path &&
                      record.return_submitted_at && (
                        <small>
                          Return evidence submitted{" "}
                          {new Intl.DateTimeFormat("en-PH", {
                            dateStyle: "medium",
                            timeStyle: "short",
                            timeZone: "Asia/Manila",
                          }).format(new Date(record.return_submitted_at))}
                        </small>
                      )}
                  </div>
                  <div className="resident-borrowing-record-actions">
                    {record.evidence_url ? (
                      <BorrowingEvidencePhoto
                        alt={`Borrowed item evidence for ${record.item_name}`}
                        label="borrowed-item photo"
                        src={record.evidence_url}
                      />
                    ) : (
                      <span className="resident-borrowing-photo-unavailable">
                        Borrowed-item photo unavailable
                      </span>
                    )}
                    {record.return_evidence_path && record.return_evidence_url && (
                      <BorrowingEvidencePhoto
                        alt={`Return evidence for ${record.item_name}`}
                        label="return photo"
                        src={record.return_evidence_url}
                      />
                    )}
                    {!record.return_verified_at && !record.return_evidence_path && (
                      <ReturnEvidenceForm itemId={record.id} />
                    )}
                    {record.return_verified_at && (
                      <small>
                        Verified{" "}
                        {new Intl.DateTimeFormat("en-PH", {
                          dateStyle: "medium",
                          timeZone: "Asia/Manila",
                        }).format(new Date(record.return_verified_at))}
                      </small>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

function ReturnEvidenceForm({ itemId }: { itemId: string }) {
  const [state, formAction, pending] = useActionState<
    BorrowingItemActionState,
    FormData
  >(submitBorrowingReturnEvidence, {});

  return (
    <form action={formAction} className="borrowing-return-evidence-form">
      <input name="borrowing_item_id" type="hidden" value={itemId} />
      <BorrowingPhotoInput
        helpText="JPG, PNG, or WebP up to 5 MB. An administrator must verify the return."
        label="Photo showing the item being returned"
        name="return_evidence"
      />
      {state.error && (
        <p className="application-form-message error" role="alert">
          {state.error}
        </p>
      )}
      {state.success && (
        <p className="application-form-message success" role="status">
          {state.success}
        </p>
      )}
      <button disabled={pending} type="submit">
        {pending ? "Submitting photo..." : "Submit return evidence"}
      </button>
    </form>
  );
}
