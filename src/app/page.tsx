import { redirect } from "next/navigation";
import { GenieApp } from "@/components/genie/genie-app";
import { getSessionUser } from "@/lib/auth/session-user";
import { orderHistory } from "@/lib/commerce/history";
import { mealTimeAt } from "@/lib/genie/meal-time";
import { profileView } from "@/lib/commerce/users";

export default async function Home() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const { usual } = await orderHistory(user);
  // Worked out here, on the request's clock, so the page and the browser agree.
  return <GenieApp profile={profileView(user)} usual={usual} mealTime={mealTimeAt(new Date())} />;
}
