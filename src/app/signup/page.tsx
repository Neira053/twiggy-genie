import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth/auth-form";
import { safeNextPath } from "@/lib/auth/next-path";
import { getSessionUser } from "@/lib/auth/session-user";

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  // ?next= brings you back where you were going, e.g. a friend's group order link.
  const next = safeNextPath((await searchParams).next);
  if (await getSessionUser()) redirect(next);
  return <AuthForm mode="signup" next={next} />;
}
