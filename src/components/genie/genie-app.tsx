"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolOrDynamicToolName, isToolUIPart, type UIMessage } from "ai";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowUpIcon, ChevronUpIcon, SquareIcon } from "lucide-react";
import { Conversation, ConversationContent, ConversationScrollButton } from "@/components/ai-elements/conversation";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { Profile } from "@/lib/commerce/users";
import { cn } from "@/lib/utils";
import { ChatMessage } from "./chat-message";
import { DietMark } from "./diet-mark";
import { GenieMark, Wordmark } from "./genie-mark";
import { OrderTicketPanel } from "./order-ticket";
import { isToolError } from "./tool-output";

const STARTERS = [
  { text: "Something spicy under ₹300 that arrives in 30 minutes", tone: "bg-sky-soft" },
  { text: "A light lunch, nothing fried", tone: "bg-mint-soft" },
  { text: "A dessert under ₹150", tone: "bg-pink-soft" },
];

const CART_TOOLS = new Set(["add_to_cart", "preview_order", "place_order", "cancel_order"]);

/** Finished cart-related tool calls so far: when this number changes, the ticket refreshes. */
function countCartToolResults(messages: UIMessage[]): number {
  return messages
    .flatMap((m) => m.parts)
    .filter((p) => isToolUIPart(p) && p.state === "output-available" && CART_TOOLS.has(getToolOrDynamicToolName(p)))
    .length;
}

/** True when Genie's last reply contains a successful preview: offer one-tap answers. */
function awaitingConfirmation(messages: UIMessage[]): boolean {
  const last = messages.at(-1);
  if (last?.role !== "assistant") return false;
  return last.parts.some(
    (p) =>
      isToolUIPart(p) &&
      getToolOrDynamicToolName(p) === "preview_order" &&
      p.state === "output-available" &&
      !isToolError(p.output),
  );
}

function ProfileChips({ profile }: { profile: Profile }) {
  const vegLike = profile.diet === "veg" || profile.diet === "jain";
  return (
    <ul className="hidden flex-wrap items-center gap-1.5 text-xs md:flex" aria-label="Your food profile">
      <li className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-2.5 py-1 capitalize">
        <DietMark type={vegLike ? "veg" : "nonveg"} /> {profile.diet}
      </li>
      {profile.allergens.map((a) => (
        <li key={a} className="rounded-full bg-pink-soft px-2.5 py-1 text-pink-ink">
          No {a.replace("_", " ")}
        </li>
      ))}
      <li className="rounded-full bg-sky-soft px-2.5 py-1 text-primary-foreground">{profile.city}</li>
    </ul>
  );
}

function Welcome({ profile, onPick }: { profile: Profile; onPick: (text: string) => void }) {
  const allergens = profile.allergens.map((a) => a.replace("_", " ")).join(", ");
  return (
    <div className="flex flex-col items-start gap-5 pt-[8vh]">
      <GenieMark className="size-12" />
      <h1 className="max-w-[18ch] text-4xl leading-[1.1] font-bold sm:text-5xl">
        What are you craving, {profile.name}?
      </h1>
      <p className="max-w-[52ch] text-pencil">
        Ask the way you&apos;d ask a friend. Genie only picks dishes that fit your {profile.diet} diet
        {allergens && ` and skip ${allergens}`}, and never orders until you say yes.
      </p>
      <ul className="flex flex-wrap gap-2">
        {STARTERS.map((s) => (
          <li key={s.text}>
            <button
              type="button"
              onClick={() => onPick(s.text)}
              className={cn(
                "rounded-full px-4 py-2 text-left text-sm text-ink transition-[filter] hover:brightness-95",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-ink",
                s.tone,
              )}
            >
              {s.text}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function GenieApp({ profile }: { profile: Profile }) {
  const { messages, sendMessage, status, stop, error, regenerate } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });
  const router = useRouter();
  const [input, setInput] = useState("");
  const [ticketOpen, setTicketOpen] = useState(false);
  const busy = status === "submitted" || status === "streaming";
  const ticketRefreshKey = useMemo(() => countCartToolResults(messages), [messages]);

  function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    void sendMessage({ text: trimmed });
    setInput("");
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    send(input);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send(input);
    }
  }

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-line bg-card px-4 py-2.5 sm:px-6">
        <Wordmark />
        <div className="flex items-center gap-3">
          <ProfileChips profile={profile} />
          <nav className="flex items-center">
            <Button asChild variant="ghost" size="sm">
              <Link href="/settings">Settings</Link>
            </Button>
            <Button variant="ghost" size="sm" onClick={signOut}>
              Sign out
            </Button>
          </nav>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <section className="flex min-h-0 flex-1 flex-col" aria-label="Chat with Genie">
          <Conversation>
            <ConversationContent className="mx-auto w-full max-w-2xl gap-6 px-4 py-6 sm:px-6">
              {messages.length === 0 ? (
                <Welcome profile={profile} onPick={send} />
              ) : (
                messages.map((m) => <ChatMessage key={m.id} message={m} />)
              )}
              {status === "submitted" && <p className="pl-10 text-sm text-pencil">Genie is thinking...</p>}
            </ConversationContent>
            <ConversationScrollButton />
          </Conversation>

          <div className="mx-auto w-full max-w-2xl space-y-2 px-4 pb-4 sm:px-6">
            {error && (
              <div className="flex items-center justify-between gap-3 rounded-lg bg-pink-soft px-3 py-2 text-sm text-pink-ink">
                <span>Genie couldn&apos;t answer that. Your cart is unchanged.</span>
                <Button size="sm" variant="outline" onClick={() => regenerate()}>
                  Try again
                </Button>
              </div>
            )}
            {!busy && awaitingConfirmation(messages) && (
              <div className="flex flex-wrap gap-2">
                <Button
                  className="bg-mint-soft text-accent-foreground hover:bg-mint-soft/80"
                  onClick={() => send("Yes, place it")}
                >
                  Yes, place it
                </Button>
                <Button variant="outline" onClick={() => send("No, I want to change something")}>
                  Change something
                </Button>
              </div>
            )}
            <form
              onSubmit={onSubmit}
              className="flex items-end gap-2 rounded-2xl border border-line bg-card p-2 focus-within:border-sky-ink/60"
            >
              <Textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Tell Genie what you'd like to eat"
                aria-label="Message Genie"
                className="max-h-40 min-h-10 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
                rows={1}
              />
              {busy ? (
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="rounded-full"
                  onClick={stop}
                  aria-label="Stop"
                >
                  <SquareIcon className="size-4" />
                </Button>
              ) : (
                <Button type="submit" size="icon" className="rounded-full" disabled={!input.trim()} aria-label="Send">
                  <ArrowUpIcon className="size-4" />
                </Button>
              )}
            </form>
          </div>
        </section>

        <aside
          className="border-t border-line bg-sky-soft/40 lg:w-[22rem] lg:overflow-y-auto lg:border-t-0 lg:border-l lg:p-6"
          aria-label="Order ticket"
        >
          {/* On phones the ticket folds away so the chat keeps the screen. */}
          <button
            type="button"
            onClick={() => setTicketOpen((open) => !open)}
            aria-expanded={ticketOpen}
            aria-controls="order-ticket"
            className="flex w-full items-center justify-between px-4 py-2.5 text-sm font-medium lg:hidden"
          >
            {ticketOpen ? "Hide ticket" : "Show your ticket"}
            <ChevronUpIcon className={cn("size-4 transition-transform", ticketOpen && "rotate-180")} />
          </button>
          <div
            id="order-ticket"
            className={cn(
              "max-h-[50dvh] overflow-y-auto px-4 pb-4 lg:block lg:max-h-none lg:p-0",
              !ticketOpen && "hidden",
            )}
          >
            <OrderTicketPanel refreshKey={ticketRefreshKey} />
          </div>
        </aside>
      </div>
    </div>
  );
}
