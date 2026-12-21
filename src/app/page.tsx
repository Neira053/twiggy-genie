import { redirect } from "next/navigation";
import { GenieApp } from "@/components/genie/genie-app";
import { getSessionUser } from "@/lib/auth/session-user";
import { profileView } from "@/lib/commerce/users";

export default async function Home() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return <GenieApp profile={profileView(user)} />;
}
