import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { SettingsForm } from "@/components/genie/settings-form";
import { getSessionUser } from "@/lib/auth/session-user";
import { profileView } from "@/lib/commerce/users";

export default async function SettingsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const h = await headers();
  const origin = process.env.APP_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  return <SettingsForm profile={profileView(user)} mcpUrl={`${origin}/mcp`} />;
}
