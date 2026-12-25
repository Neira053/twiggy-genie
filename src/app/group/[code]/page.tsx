import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { GroupPicker } from "@/components/genie/group-picker";
import { Wordmark } from "@/components/genie/genie-mark";
import { getSessionUser } from "@/lib/auth/session-user";
import { getMenu } from "@/lib/commerce/catalog";
import { viewGroup, type GroupOutput } from "@/lib/commerce/groups";
import { profileView } from "@/lib/commerce/users";
import { CommerceError } from "@/lib/errors";

export const metadata: Metadata = { title: "Group order · Twiggy" };

/** For an ended or unknown link, and for the host opening their own link. */
function Message({ title, text }: { title: string; text: string }) {
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-4 sm:p-8">
      <Wordmark />
      <section className="space-y-3 rounded-xl border border-line bg-card p-6 shadow-sm">
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="text-pencil">{text}</p>
        <Button asChild>
          <Link href="/">Go to Genie</Link>
        </Button>
      </section>
    </main>
  );
}

export default async function GroupPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const user = await getSessionUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/group/${code}`)}`);

  let group: GroupOutput;
  try {
    group = await viewGroup(user, code);
  } catch (e) {
    if (e instanceof CommerceError && (e.code === "GROUP_CLOSED" || e.code === "NOT_FOUND")) {
      return (
        <Message title="This group order isn't open" text={`${e.message} Ask whoever sent the link for a new one.`} />
      );
    }
    throw e;
  }
  if (group.you_are_host) {
    return (
      <Message
        title="This is your group order"
        text="Send this link to friends. Their picks show up in your order panel, where you add them to your order."
      />
    );
  }
  const menu = await getMenu(user, { restaurant_id: group.restaurant.restaurant_id });
  return <GroupPicker initial={group} menu={menu} profile={profileView(user)} />;
}
