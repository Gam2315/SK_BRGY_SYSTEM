import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import PortalDashboard from "@/components/portal-dashboard";
import DashboardLoading from "@/components/dashboard-loading";
import { isPortalAdmin } from "@/lib/supabase/admin";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { getManilaCalendarDate } from "@/lib/borrowing-items";
import { createClient } from "@/lib/supabase/server";

export default function ResidentBorrowingPage() {
  return (
    <Suspense fallback={<DashboardLoading />}>
      <BorrowingPage />
    </Suspense>
  );
}

async function BorrowingPage() {
  await connection();

  if (!getSupabaseConfig()) {
    redirect("/login?error=setup");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();

  if (error && error.name !== "AuthSessionMissingError") {
    console.error("Could not verify resident borrowing page session:", error.message);
  }

  const userId = data?.claims.sub;
  const email = data?.claims.email;

  if (typeof userId !== "string" || typeof email !== "string") {
    redirect("/login");
  }

  if (await isPortalAdmin(supabase)) {
    redirect("/admin");
  }

  const today = getManilaCalendarDate();
  const [
    { data: borrowingItems, error: borrowingItemsError },
    { data: overdueItem, error: overdueCheckError },
  ] = await Promise.all([
    supabase
      .from("borrowing_items")
      .select(
        "id, user_id, borrower_email, item_name, purpose, borrowed_on, expected_return_on, evidence_path, return_evidence_path, return_submitted_at, return_verified_at, return_verified_by, submitted_at",
      )
      .eq("user_id", userId)
      .order("submitted_at", { ascending: false })
      .limit(50),
    supabase
      .from("borrowing_items")
      .select("id")
      .eq("user_id", userId)
      .lt("expected_return_on", today)
      .is("return_verified_at", null)
      .limit(1)
      .maybeSingle(),
  ]);

  const borrowingItemsWithEvidence = await Promise.all(
    (borrowingItems ?? []).map(async (item) => {
      const { data: evidence, error: evidenceError } = await supabase.storage
        .from("borrowing-item-evidence")
        .createSignedUrl(item.evidence_path, 60 * 60);
      let returnEvidenceUrl: string | null = null;
      let returnEvidenceError: string | null = null;

      if (item.return_evidence_path) {
        const { data: returnEvidence, error } = await supabase.storage
          .from("borrowing-item-evidence")
          .createSignedUrl(item.return_evidence_path, 60 * 60);
        if (error) {
          console.error(
            "Could not create resident return evidence photo link:",
            error.message,
          );
          returnEvidenceError = error.message;
        } else {
          returnEvidenceUrl = returnEvidence.signedUrl;
        }
      }

      if (evidenceError) {
        console.error(
          "Could not create borrowing evidence photo link:",
          evidenceError.message,
        );
        return {
          ...item,
          evidence_url: null,
          return_evidence_url: returnEvidenceUrl,
          return_evidence_error: returnEvidenceError,
        };
      }

      return {
        ...item,
        evidence_url: evidence.signedUrl,
        return_evidence_url: returnEvidenceUrl,
        return_evidence_error: returnEvidenceError,
      };
    }),
  );
  return (
    <PortalDashboard
      email={email}
      role="resident"
      residentPage="borrowing"
      residentBorrowingItems={borrowingItemsWithEvidence}
      residentBorrowingItemsError={
        borrowingItemsError?.message ?? overdueCheckError?.message
      }
      residentHasOverdueBorrowingItem={Boolean(overdueItem)}
      residentBorrowingToday={today}
    />
  );
}
