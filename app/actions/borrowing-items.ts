"use server";

import { revalidatePath } from "next/cache";
import { isPortalAdmin } from "@/lib/supabase/admin";
import { getManilaCalendarDate } from "@/lib/borrowing-items";
import { recordActivity } from "@/lib/supabase/activity-logs";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

const BORROWING_EVIDENCE_BUCKET = "borrowing-item-evidence";
const MAX_EVIDENCE_SIZE = 5 * 1024 * 1024;
const MAX_ITEM_NAME_LENGTH = 120;
const MAX_PURPOSE_LENGTH = 1000;
const ALLOWED_IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export type BorrowingItemActionState = {
  error?: string;
  success?: string;
};

function isValidDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  );
}

export async function submitBorrowingItem(
  _previousState: BorrowingItemActionState,
  formData: FormData,
): Promise<BorrowingItemActionState> {
  const itemNameValue = formData.get("item_name");
  const purposeValue = formData.get("purpose");
  const borrowedOnValue = formData.get("borrowed_on");
  const expectedReturnOnValue = formData.get("expected_return_on");
  const evidenceValue = formData.get("evidence");

  if (
    typeof itemNameValue !== "string" ||
    typeof purposeValue !== "string" ||
    typeof borrowedOnValue !== "string" ||
    typeof expectedReturnOnValue !== "string"
  ) {
    return { error: "Complete the borrowing details before submitting." };
  }

  const itemName = itemNameValue.trim();
  const purpose = purposeValue.trim();
  const borrowedOn = borrowedOnValue.trim();
  const expectedReturnOn = expectedReturnOnValue.trim();

  if (!itemName || itemName.length > MAX_ITEM_NAME_LENGTH) {
    return { error: "Enter an item name of 1 to 120 characters." };
  }

  if (purpose.length > MAX_PURPOSE_LENGTH) {
    return { error: "The purpose must be 1,000 characters or fewer." };
  }

  if (
    !isValidDate(borrowedOn) ||
    !isValidDate(expectedReturnOn) ||
    expectedReturnOn < borrowedOn
  ) {
    return {
      error: "Enter valid dates, and make sure the return date is not before the borrowed date.",
    };
  }

  if (!(evidenceValue instanceof File) || evidenceValue.size === 0) {
    return { error: "Take or attach a photo as borrowing evidence." };
  }

  if (!Object.hasOwn(ALLOWED_IMAGE_TYPES, evidenceValue.type)) {
    return { error: "Evidence photos must be JPG, PNG, or WebP files." };
  }

  if (evidenceValue.size > MAX_EVIDENCE_SIZE) {
    return { error: "The evidence photo must be 5 MB or smaller." };
  }

  if (!getSupabaseConfig()) {
    return {
      error: "Borrowing records are temporarily unavailable. Please contact the barangay office.",
    };
  }

  const supabase = await createClient();
  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  const borrowerEmail = claims?.claims.email;
  const today = getManilaCalendarDate();

  if (claimsError && claimsError.name !== "AuthSessionMissingError") {
    console.error("Could not verify borrowing record session:", claimsError.message);
  }

  if (typeof userId !== "string" || typeof borrowerEmail !== "string") {
    return { error: "Please sign in before recording a borrowed item." };
  }

  if (borrowedOn > today || expectedReturnOn < today) {
    return {
      error:
        "The borrowed date cannot be in the future, and the expected return date must be today or later.",
    };
  }

  const { data: overdueItem, error: overdueCheckError } = await supabase
    .from("borrowing_items")
    .select("id")
    .eq("user_id", userId)
    .lt("expected_return_on", today)
    .is("return_verified_at", null)
    .limit(1)
    .maybeSingle();

  if (overdueCheckError) {
    console.error("Could not check overdue borrowing records:", overdueCheckError.message);
    return {
      error:
        "Borrowing eligibility could not be checked. Please ask the barangay administrator to run the latest borrowing-items setup SQL.",
    };
  }

  if (overdueItem) {
    return {
      error:
        "You have an overdue item. Submit return photo evidence for it and wait for an administrator to verify the return before borrowing another item.",
    };
  }

  const extension = ALLOWED_IMAGE_TYPES[evidenceValue.type];
  const evidencePath = `${userId}/${crypto.randomUUID()}.${extension}`;
  const { error: uploadError } = await supabase.storage
    .from(BORROWING_EVIDENCE_BUCKET)
    .upload(evidencePath, evidenceValue, {
      contentType: evidenceValue.type,
      upsert: false,
    });

  if (uploadError) {
    console.error("Could not upload borrowing evidence photo:", uploadError.message);
    return {
      error: "The evidence photo could not be uploaded. Please try again.",
    };
  }

  const { error: insertError } = await supabase.from("borrowing_items").insert({
    user_id: userId,
    borrower_email: borrowerEmail,
    item_name: itemName,
    purpose: purpose || null,
    borrowed_on: borrowedOn,
    expected_return_on: expectedReturnOn,
    evidence_path: evidencePath,
  });

  if (insertError) {
    console.error("Could not save borrowing item record:", insertError.message);
    const { error: cleanupError } = await supabase.storage
      .from(BORROWING_EVIDENCE_BUCKET)
      .remove([evidencePath]);

    if (cleanupError) {
      console.error(
        "Could not remove photo from failed borrowing item record:",
        cleanupError.message,
      );
    }

    return {
      error: "Your borrowing record could not be saved. Please try again or contact the barangay office.",
    };
  }

  revalidatePath("/dashboard/borrowing");
  return { success: "Borrowing record saved with its evidence photo." };
}

export async function submitBorrowingReturnEvidence(
  _previousState: BorrowingItemActionState,
  formData: FormData,
): Promise<BorrowingItemActionState> {
  const itemIdValue = formData.get("borrowing_item_id");
  const evidenceValue = formData.get("return_evidence");

  if (
    typeof itemIdValue !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      itemIdValue,
    )
  ) {
    return { error: "Select a valid borrowing record to submit return evidence." };
  }

  if (!(evidenceValue instanceof File) || evidenceValue.size === 0) {
    return { error: "Attach a photo showing the item being returned." };
  }

  if (!Object.hasOwn(ALLOWED_IMAGE_TYPES, evidenceValue.type)) {
    return { error: "Return evidence photos must be JPG, PNG, or WebP files." };
  }

  if (evidenceValue.size > MAX_EVIDENCE_SIZE) {
    return { error: "The return evidence photo must be 5 MB or smaller." };
  }

  if (!getSupabaseConfig()) {
    return {
      error: "Borrowing records are temporarily unavailable. Please contact the barangay office.",
    };
  }

  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();

  if (authError) {
    console.error("Could not verify return evidence session:", authError.message);
    return { error: "Could not verify your session. Sign in again and retry." };
  }

  const userId = auth.user?.id;
  if (!userId || (await isPortalAdmin(supabase))) {
    return { error: "Sign in as the resident who borrowed this item to submit its return evidence." };
  }

  const { data: record, error: recordError } = await supabase
    .from("borrowing_items")
    .select("id, return_evidence_path, return_verified_at")
    .eq("id", itemIdValue)
    .eq("user_id", userId)
    .maybeSingle();

  if (recordError) {
    console.error("Could not check borrowing return record:", recordError.message);
    return {
      error:
        "The borrowing record could not be checked. Please ask the administrator to run the latest borrowing-items setup SQL.",
    };
  }

  if (!record) {
    return { error: "That borrowing record was not found on your account." };
  }

  if (record.return_verified_at) {
    return { error: "An administrator has already verified the item's return." };
  }

  if (record.return_evidence_path) {
    return {
      error:
        "Return evidence is already awaiting administrator review. Contact the barangay office if you need to replace it.",
    };
  }

  const extension = ALLOWED_IMAGE_TYPES[evidenceValue.type];
  const evidencePath = `${userId}/${crypto.randomUUID()}-return.${extension}`;
  const { error: uploadError } = await supabase.storage
    .from(BORROWING_EVIDENCE_BUCKET)
    .upload(evidencePath, evidenceValue, {
      contentType: evidenceValue.type,
      upsert: false,
    });

  if (uploadError) {
    console.error("Could not upload return evidence photo:", uploadError.message);
    return { error: "The return evidence photo could not be uploaded. Please try again." };
  }

  const { data: updatedRecord, error: updateError } = await supabase
    .from("borrowing_items")
    .update({ return_evidence_path: evidencePath })
    .eq("id", itemIdValue)
    .eq("user_id", userId)
    .is("return_evidence_path", null)
    .is("return_verified_at", null)
    .select("id")
    .maybeSingle();

  if (updateError || !updatedRecord) {
    if (updateError) {
      console.error("Could not save return evidence record:", updateError.message);
    }

    const { error: cleanupError } = await supabase.storage
      .from(BORROWING_EVIDENCE_BUCKET)
      .remove([evidencePath]);

    if (cleanupError) {
      console.error("Could not remove unlinked return evidence photo:", cleanupError.message);
    }

    return {
      error:
        "Return evidence could not be attached to this record. It may already be awaiting review; refresh the page and check its status.",
    };
  }

  revalidatePath("/dashboard/borrowing");
  revalidatePath("/admin/borrowing-items");
  return {
    success:
      "Return photo submitted. You can borrow again after an administrator verifies the returned item.",
  };
}

export async function verifyBorrowingItemReturn(
  _previousState: BorrowingItemActionState,
  formData: FormData,
): Promise<BorrowingItemActionState> {
  const itemIdValue = formData.get("borrowing_item_id");

  if (
    typeof itemIdValue !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      itemIdValue,
    )
  ) {
    return { error: "Select a valid borrowing record to verify." };
  }

  if (!getSupabaseConfig()) {
    return {
      error: "Borrowing records are temporarily unavailable. Please contact the system administrator.",
    };
  }

  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();

  if (authError) {
    console.error("Could not verify administrator session:", authError.message);
    return { error: "Could not verify your session. Sign in again and retry." };
  }

  if (!auth.user?.id || !(await isPortalAdmin(supabase))) {
    return { error: "Only portal administrators can verify returned items." };
  }

  const { data: verifiedRecord, error: verifyError } = await supabase
    .from("borrowing_items")
    .update({
      return_verified_at: new Date().toISOString(),
      return_verified_by: auth.user.id,
    })
    .eq("id", itemIdValue)
    .not("return_evidence_path", "is", null)
    .is("return_verified_at", null)
    .select("id, item_name, borrower_email")
    .maybeSingle();

  if (verifyError) {
    console.error("Could not verify borrowing item return:", verifyError.message);
    return {
      error:
        "The return could not be verified. Confirm the latest borrowing-items setup SQL has been run.",
    };
  }

  if (!verifiedRecord) {
    return {
      error:
        "No pending return evidence was found. Refresh the records and try again.",
    };
  }

  await recordActivity(supabase, auth.user, {
    action: "Borrowed item return verified",
    summary: `Verified the return of "${verifiedRecord.item_name}" from ${verifiedRecord.borrower_email || "a resident"}.`,
  });

  revalidatePath("/admin/borrowing-items");
  revalidatePath("/dashboard/borrowing");
  return { success: "The returned item has been verified." };
}
