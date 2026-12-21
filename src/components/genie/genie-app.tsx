"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolOrDynamicToolName, isToolUIPart, type UIMessage } from "ai";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import { SendIcon, SettingsIcon, SparklesIcon, SquareIcon } from "lucide-react";
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Suggestion, Suggestions } from "@/components/ai-elements/suggestion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { Profile } from "@/lib/commerce/users";
import { CartPanel } from "./cart-panel";
import { ChatMessage } from "./chat-message";
import { isToolError } from "./tool-output";

const STARTERS = [
  "Something spicy under ₹300 that arrives in 30 minutes",
  "A light lunch, nothing fried",
  "Chicken biryani for two",
  "A dessert under ₹150",
];

const CART_TOOLS = new Set(["add_to_cart", "preview_order", "place_order", "cancel_order"]);

/** Finished cart-related tool calls so far: when this number changes, the cart panel refreshes. */
function countCartToolResults(messages: UIMessage[]): number {
  return messages
    .flatMap((m) => m.parts)
    .filter((p) => isToolUIPart(p) && p.state === "output-available" && CART_TOOLS.has(getToolOrDynamicToolName(p)))
    .length;
}

/** True when Genie's last reply contains a successful preview: show "Yes, place it" / "Change something". */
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

export function GenieApp({ profile }: { profile: Profile }) {
  const { messages, sendMessage, status, stop, error, regenerate } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });
  const router = useRouter();
  const [input, setInput] = useState("");
  const busy = status === "submitted" || status === "streaming";
  const cartRefreshKey = useMemo(() => countCartToolResults(messages), [messages]);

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

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center justify-between gap-4 border-b px-4 py-3">
        <div className="flex items-center gap-3">
          <h1 className="font-semibold">
            <span className="text-primary">Twiggy</span> Genie
          </h1>
          <div className="hidden flex-wrap gap-1.5 sm:flex">
            <Badge variant="secondary">{profile.diet}</Badge>
            {profile.allergens.map((a) => (
              <Badge key={a} variant="outline">
                no {a.replace("_", " ")}
              </Badge>
            ))}
            <Badge variant="outline">{profile.city}</Badge>
          </div>
        </div>
        <nav className="flex items-center gap-1">
          <Button asChild variant="ghost" size="sm">
            <Link href="/settings">
              <SettingsIcon className="size-4" /> Settings
            </Link>
          </Button>
          <Button variant="ghost" size="sm" onClick={logout}>
            Sign out
          </Button>
        </nav>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <section className="flex min-h-0 flex-1 flex-col" aria-label="Chat with Genie">
          <Conversation>
            <ConversationContent className="mx-auto w-full max-w-3xl">
              {messages.length === 0 ? (
                <ConversationEmptyState
                  icon={<SparklesIcon className="size-8 text-primary" />}
                  title={`Hi ${profile.name}, what are you craving?`}
                  description={`Genie only suggests dishes that fit your ${profile.diet} diet${profile.allergens.length ? ` and avoid ${profile.allergens.join(", ")}` : ""}, and always asks before ordering.`}
                />
              ) : (
                messages.map((m) => <ChatMessage key={m.id} message={m} />)
              )}
              {status === "submitted" && <p className="text-sm text-muted-foreground">Genie is thinking...</p>}
            </ConversationContent>
            <ConversationScrollButton />
          </Conversation>

          <div className="mx-auto w-full max-w-3xl space-y-2 p-4">
            {error && (
              <div className="flex items-center justify-between rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                <span>Something went wrong.</span>
                <Button size="sm" variant="outline" onClick={() => regenerate()}>
                  Retry
                </Button>
              </div>
            )}
            {messages.length === 0 && (
              <Suggestions>
                {STARTERS.map((s) => (
                  <Suggestion key={s} suggestion={s} onClick={send} />
                ))}
              </Suggestions>
            )}
            {!busy && awaitingConfirmation(messages) && (
              <Suggestions>
                <Suggestion suggestion="Yes, place it" onClick={send} />
                <Suggestion suggestion="No, I want to change something" onClick={send} />
              </Suggestions>
            )}
            <form onSubmit={onSubmit} className="flex items-end gap-2">
              <Textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Ask Genie for food... (Enter to send)"
                aria-label="Message Genie"
                className="max-h-40 min-h-11 resize-none"
                rows={1}
              />
              {busy ? (
                <Button type="button" size="icon" variant="outline" onClick={stop} aria-label="Stop">
                  <SquareIcon className="size-4" />
                </Button>
              ) : (
                <Button type="submit" size="icon" disabled={!input.trim()} aria-label="Send">
                  <SendIcon className="size-4" />
                </Button>
              )}
            </form>
          </div>
        </section>

        <aside className="border-t p-4 lg:w-80 lg:overflow-y-auto lg:border-t-0 lg:border-l" aria-label="Cart">
          <CartPanel refreshKey={cartRefreshKey} />
        </aside>
      </div>
    </div>
  );
}
