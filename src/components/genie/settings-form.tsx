"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ArrowLeftIcon, ChevronDownIcon, CopyIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ALLERGENS, DIETS } from "@/lib/diet";
import { Note } from "./note";
import { CITIES } from "@/lib/config";
import type { Profile } from "@/lib/commerce/users";
import { Wordmark } from "./genie-mark";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

function ProfileCard({ profile }: { profile: Profile }) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    const form = new FormData(e.currentTarget);
    const res = await fetch("/api/me", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: form.get("name"),
        city: form.get("city"),
        diet: form.get("diet"),
        allergens: form.getAll("allergens"),
        default_budget: Number(form.get("default_budget")),
        address_line: form.get("address_line"),
      }),
    });
    const data = await res.json().catch(() => null);
    const moved = res.ok && data?.city !== profile.city && data?.address_line !== form.get("address_line");
    setMessage(
      res.ok
        ? moved
          ? `Saved. Your delivery address is now ${data.address_line}; change it if you like.`
          : "Saved. Genie will use this from your next message."
        : (data?.error?.details?.issues?.[0]?.message ?? data?.error?.message ?? "Couldn't save."),
    );
    setPending(false);
    if (res.ok) router.refresh(); // the form re-renders with what the server saved
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Profile</CardTitle>
        <CardDescription>Twiggy enforces your diet and allergens on every order, from any assistant.</CardDescription>
      </CardHeader>
      <CardContent>
        <form key={JSON.stringify(profile)} className="space-y-4" onSubmit={onSubmit}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input id="name" name="name" defaultValue={profile.name} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="default_budget">Budget per order (₹)</Label>
              <Input
                id="default_budget"
                name="default_budget"
                type="number"
                min={50}
                defaultValue={profile.default_budget}
                aria-describedby="budget-hint"
              />
              <p id="budget-hint" className="text-xs text-muted-foreground">
                Orders above this need your OK first.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="city">City</Label>
              <select id="city" name="city" className={selectClass} defaultValue={profile.city}>
                {CITIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="diet">Diet</Label>
              <select id="diet" name="diet" className={selectClass} defaultValue={profile.diet}>
                {DIETS.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="address_line">Delivery address</Label>
            <Input id="address_line" name="address_line" defaultValue={profile.address_line} minLength={3} required />
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Allergens</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {ALLERGENS.map((a) => (
                <label key={a} className="flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    name="allergens"
                    value={a}
                    defaultChecked={profile.allergens.includes(a)}
                    className="accent-ink"
                  />
                  {a.replace("_", " ")}
                </label>
              ))}
            </div>
          </fieldset>
          {message && (
            <Note role="status" className="text-sm">
              {message}
            </Note>
          )}
          <Button type="submit" disabled={pending}>
            {pending ? "Saving..." : "Save"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

/**
 * Connecting Claude Desktop, Cursor or another MCP client to your account. Most
 * people never need it, so it stays folded into one line until tapped.
 */
function ConnectAssistant({ mcpUrl }: { mcpUrl: string }) {
  const [token, setToken] = useState<string | null>(null);

  async function createToken() {
    const res = await fetch("/api/me/tokens", { method: "POST" });
    if (res.ok) setToken((await res.json()).token);
  }

  const cursorConfig = JSON.stringify(
    { mcpServers: { twiggy: { url: mcpUrl, headers: { Authorization: `Bearer ${token ?? "<token>"}` } } } },
    null,
    2,
  );

  return (
    <details className="group px-1 text-sm">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-sm font-semibold text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        Connect another AI assistant
        <ChevronDownIcon className="size-4 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="mt-3 space-y-3 rounded-xl border border-line bg-card p-4 shadow-sm">
        <p className="text-pencil">
          Order from Claude Desktop, Cursor or any MCP client: point it at{" "}
          <code className="font-medium text-ink">{mcpUrl}</code> with a personal token. Creating a new token turns off
          the old one.
        </p>
        <Button onClick={createToken}>{token ? "Create a new token" : "Create token"}</Button>
        {token && (
          <>
            <p className="text-muted-foreground">Copy it now; it won&apos;t be shown again.</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 truncate rounded-md bg-muted px-2 py-1.5 text-xs">{token}</code>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Copy token"
                onClick={() => navigator.clipboard.writeText(token)}
              >
                <CopyIcon className="size-4" />
              </Button>
            </div>
          </>
        )}
        <div className="space-y-1">
          <p className="font-medium">Cursor (~/.cursor/mcp.json)</p>
          <pre className="overflow-x-auto rounded-md bg-muted p-2 text-xs">{cursorConfig}</pre>
        </div>
      </div>
    </details>
  );
}

export function SettingsForm({ profile, mcpUrl }: { profile: Profile; mcpUrl: string }) {
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-4 sm:p-8">
      <header className="flex items-center justify-between gap-4">
        <Wordmark />
        <Button asChild variant="ghost" size="sm">
          <Link href="/">
            <ArrowLeftIcon className="size-4" /> Back to Genie
          </Link>
        </Button>
      </header>
      <ProfileCard profile={profile} />
      <ConnectAssistant mcpUrl={mcpUrl} />
      {/* Most dish photos are CC BY / CC BY-SA, which need their photographers credited. */}
      <footer className="px-1 text-xs text-pencil">
        Dish photos are from Wikimedia Commons, shared under free licences.{" "}
        <Link href="/credits" className="font-semibold text-ink underline underline-offset-4 hover:decoration-2">
          Photo credits
        </Link>
      </footer>
    </main>
  );
}
