"use client";

import { useActionState } from "react";
import {
  verifyBorrowingItemReturn,
  type BorrowingItemActionState,
} from "@/app/actions/borrowing-items";

export default function AdminBorrowingReturnReview({
  itemId,
}: {
  itemId: string;
}) {
  const [state, formAction, pending] = useActionState<
    BorrowingItemActionState,
    FormData
  >(verifyBorrowingItemReturn, {});

  return (
    <form action={formAction} className="admin-borrowing-review-form">
      <input name="borrowing_item_id" type="hidden" value={itemId} />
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
        {pending ? "Verifying..." : "Confirm item returned"}
      </button>
    </form>
  );
}
