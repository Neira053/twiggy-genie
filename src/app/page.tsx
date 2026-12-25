import { redirect } from "next/navigation";
import { GenieApp } from "@/components/genie/genie-app";
import { getSessionUser } from "@/lib/auth/session-user";
import { orderHistory } from "@/lib/commerce/history";
import { profileView } from "@/lib/commerce/users";

export default async function Home() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const { usual } = await orderHistory(user);
  return <GenieApp profile={profileView(user)} usual={usual} />;
}
