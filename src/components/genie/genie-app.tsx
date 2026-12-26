"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolOrDynamicToolName, isToolUIPart, type UIMessage } from "ai";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { StickToBottomContext } from "use-stick-to-bottom";
import { ArrowUpIcon, ChevronDownIcon, MicIcon, SquareIcon, UsersIcon, Volume2Icon } from "lucide-react";
import { Conversation, ConversationContent, ConversationScrollButton } from "@/components/ai-elements/conversation";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { Profile } from "@/lib/commerce/users";
import { cn } from "@/lib/utils";
import type { Favourite } from "@/lib/commerce/history";
import { STARTERS, type MealTime } from "@/lib/genie/meal-time";
import { useCartEdits } from "./cart-edits";
import { ChatActionsProvider, type ChatActions } from "./chat-actions";
import { PastOrders } from "./past-orders";
import { ChatMessage } from "./chat-message";
import { DietMark } from "./diet-mark";
import { GenieMark, Wordmark } from "./genie-mark";
import { GROUP_ORDER_ID, GroupShare, useGroupOrder, type GroupOrder } from "./group-share";
import { Note } from "./note";
import { hasItems, OrderTicket, ticketSummary, useTicket, type QuantityEdits, type Ticket } from "./order-ticket";
import {
  asksAboutGroupOrder,
  awaitingConfirmation,
  chatErrorText,
  CUT_SHORT_TEXT,
  MAX_MESSAGE_CHARS,
  placedOrderId,
  replyText,
} from "./chat-state";
import { LiveTracking, useOrderUpdates } from "./live-tracking";
import { useVoice } from "./voice";

const CART_TOOLS = new Set(["add_to_cart", "preview_order", "place_order", "cancel_order"]);

/** Finished cart-related tool calls so far: when this number changes, the ticket refreshes. */
function countCartToolResults(messages: UIMessage[]): number {
  return messages
    .flatMap((m) => m.parts)
    .filter((p) => isToolUIPart(p) && p.state === "output-available" && CART_TOOLS.has(getToolOrDynamicToolName(p)))
    .length;
}

const allergenNames = (profile: Profile) => profile.allergens.map((a) => a.replace("_", " "));

function ProfileChips({ profile }: { profile: Profile }) {
  const vegLike = profile.diet === "veg" || profile.diet === "jain";
  return (
    <section aria-label="Your food profile">
      <p className="text-sm">Ordering for {profile.name}</p>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        <li>
          <Badge className="capitalize">
            <DietMark type={vegLike ? "veg" : "nonveg"} /> {profile.diet}
          </Badge>
        </li>
        {allergenNames(profile).map((a) => (
          <li key={a}>
            <Badge>No {a}</Badge>
          </li>
        ))}
        <li>
          <Badge>{profile.city}</Badge>
        </li>
      </ul>
    </section>
  );
}

/** The yellow panel: who you're ordering for and the live ticket. Below 768px it folds into a top bar. */
function OrderPanel({
  profile,
  ticket,
  edits,
  groupOrder,
  open,
  onToggle,
}: {
  profile: Profile;
  ticket: Ticket;
  edits: QuantityEdits;
  groupOrder: GroupOrder;
  open: boolean;
  onToggle: () => void;
}) {
  const router = useRouter();

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <aside
      className="bg-honey text-ink md:flex md:w-[21rem] md:shrink-0 md:flex-col lg:w-[23rem]"
      aria-label="Your order"
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3 md:px-6 md:pt-6 md:pb-5">
        <Wordmark />
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls="order-panel"
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "md:hidden")}
        >
          {ticketSummary(ticket)}
          <ChevronDownIcon className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />
        </button>
      </div>
      <div
        id="order-panel"
        className={cn(
          "max-h-[70dvh] space-y-5 overflow-y-auto px-4 pb-4 md:flex md:max-h-none md:flex-1 md:flex-col md:px-6 md:pb-6",
          !open && "hidden",
        )}
      >
        <ProfileChips profile={profile} />
        <OrderTicket ticket={ticket} edits={edits} />
        <GroupShare ticket={ticket} groupOrder={groupOrder} />
        <PastOrders ticket={ticket} />
        <nav className="-ml-3 flex gap-1 md:mt-auto">
          <Button asChild variant="ghost" size="sm">
            <Link href="/settings">Settings</Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href="/help">Help</Link>
          </Button>
          <Button variant="ghost" size="sm" onClick={signOut}>
            Sign out
          </Button>
        </nav>
      </div>
    </aside>
  );
}

function Welcome({
  profile,
  usual,
  mealTime,
  onPick,
}: {
  profile: Profile;
  usual: Favourite | null;
  mealTime: MealTime;
  onPick: (text: string) => void;
}) {
  const allergens = allergenNames(profile).join(", ");
  const starters = [
    ...(usual
      ? [
          {
            label: `Your usual: ${usual.name} from ${usual.restaurant_name}`,
            text: `Order my usual: ${usual.name} from ${usual.restaurant_name}`,
          },
        ]
      : []),
    ...STARTERS[mealTime].map((text) => ({ label: text, text })),
  ];
  return (
    <div className="flex flex-col items-start gap-6 pt-[6vh]">
      <GenieMark className="size-12" />
      <h1 className="max-w-[16ch] text-4xl leading-[1.05] font-bold sm:text-6xl">
        What are you craving, {profile.name}?
      </h1>
      <p className="max-w-[50ch] text-pencil">
        Ask the way you&apos;d ask a friend. Genie only picks dishes that fit your {profile.diet} diet
        {allergens && ` and skip ${allergens}`}, and never orders until you say yes.
      </p>
      <ul className="flex flex-wrap gap-2">
        {starters.map((s) => (
          <li key={s.text}>
            <button
              type="button"
              onClick={() => onPick(s.text)}
              className={cn(
                buttonVariants({ variant: "outline" }),
                "h-auto py-2 text-left font-medium whitespace-normal",
              )}
            >
              {s.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function GenieApp({
  profile,
  usual = null,
  mealTime,
}: {
  profile: Profile;
  usual?: Favourite | null;
  mealTime: MealTime;
}) {
  // A reply that ends early without you pressing stop was cut short by the server's time limit.
  const stoppedByYou = useRef(false);
  const [cutShort, setCutShort] = useState(false);
  // When you ask by voice, Genie's reply is read aloud.
  const spokenTurn = useRef(false);
  const voice = useVoice((heard) => send(heard, true));
  const { messages, sendMessage, status, stop, error, regenerate } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
    onFinish: ({ message, isAbort, isDisconnect, isError }) => {
      if ((isAbort || isDisconnect) && !stoppedByYou.current) setCutShort(true);
      stoppedByYou.current = false;
      if (spokenTurn.current && !isAbort && !isDisconnect && !isError) voice.speak(replyText(message));
      spokenTurn.current = false;
    },
  });
  const [input, setInput] = useState("");
  const busy = status === "submitted" || status === "streaming";
  const cartToolResults = useMemo(() => countCartToolResults(messages), [messages]);
  // The order placed in this chat streams its progress in; each step also refreshes the ticket.
  const liveUpdates = useOrderUpdates(useMemo(() => placedOrderId(messages), [messages]));
  // Friends' picks change the cart outside the chat, so the ticket can refresh itself too.
  const [cartChanges, setCartChanges] = useState(0);
  const { ticket, showCart } = useTicket(cartToolResults + liveUpdates.length + cartChanges);
  const groupOrder = useGroupOrder(() => setCartChanges((n) => n + 1));
  const [panelOpen, setPanelOpen] = useState(false);
  // Changing a quantity after Genie's preview makes that preview stale: Genie shows the order again first.
  const [editedAt, setEditedAt] = useState(-1);
  const cartEdits = useCartEdits((cart) => {
    showCart(cart);
    setEditedAt(messages.length);
  });

  const conversation = useRef<StickToBottomContext>(null);

  function send(text: string, spoken = false) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    spokenTurn.current = spoken;
    voice.stopSpeaking();
    voice.clearError();
    setCutShort(false);
    void sendMessage({ text: trimmed });
    setInput("");
    // You may have scrolled up to a dish card; your message and the reply land at the bottom.
    void conversation.current?.scrollToBottom();
  }

  /** Opens the panel at the group order, starting one when there's a dish to order from. */
  function orderWithFriends() {
    setPanelOpen(true);
    if (!groupOrder.group && hasItems(ticket.cart)) void groupOrder.start();
    // On phones the panel has only just unfolded: scroll once it has rendered.
    requestAnimationFrame(() => document.getElementById(GROUP_ORDER_ID)?.scrollIntoView({ block: "nearest" }));
  }

  // GenieApp re-renders on every streamed token anyway, so a fresh object costs nothing.
  const chatActions: ChatActions = {
    send,
    busy,
    quantityInCart: (dishId) => ticket.cart?.items.find((i) => i.dish_id === dishId)?.quantity ?? 0,
    setQuantity: cartEdits.setQuantity,
    savingDish: cartEdits.saving,
    orderWithFriends,
  };
  const confirming = !busy && awaitingConfirmation(messages);
  const previewStale = editedAt >= messages.length;
  const friendsLabel = groupOrder.group ? "See your group order" : "Order with friends";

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

  return (
    <ChatActionsProvider value={chatActions}>
      <div className="flex h-dvh flex-col md:flex-row">
        <OrderPanel
          profile={profile}
          ticket={ticket}
          edits={{ setQuantity: cartEdits.setQuantity, saving: cartEdits.saving, disabled: busy }}
          groupOrder={groupOrder}
          open={panelOpen}
          onToggle={() => setPanelOpen((o) => !o)}
        />

        <section className="flex min-h-0 flex-1 flex-col" aria-label="Chat with Genie">
          <Conversation contextRef={conversation}>
            <ConversationContent className="mx-auto w-full max-w-2xl gap-6 px-4 py-8 sm:px-8">
              {messages.length === 0 ? (
                <Welcome profile={profile} usual={usual} mealTime={mealTime} onPick={send} />
              ) : (
                messages.map((m) => <ChatMessage key={m.id} message={m} />)
              )}
              <LiveTracking updates={liveUpdates} />
              {status === "submitted" && <p className="pl-10 text-sm text-pencil">Genie is thinking...</p>}
              {/* Inside the conversation, so they scroll with it and never cover Genie's last words. */}
              {confirming && !previewStale && (
                <div className="flex flex-wrap gap-2 pl-10">
                  <Button onClick={() => send("Yes, place it")}>Yes, place it</Button>
                  <Button variant="outline" onClick={() => send("No, I want to change something")}>
                    Change something
                  </Button>
                  <Button variant="outline" onClick={orderWithFriends}>
                    <UsersIcon className="size-4" aria-hidden /> {friendsLabel}
                  </Button>
                </div>
              )}
              {confirming && previewStale && (
                <div className="flex flex-wrap items-center gap-2 pl-10">
                  <p className="text-sm text-pencil">You changed your order.</p>
                  <Button onClick={() => send("I changed my order. Show me the updated order.")}>
                    Show the updated order
                  </Button>
                </div>
              )}
              {!busy && !confirming && asksAboutGroupOrder(messages) && (
                <div className="pl-10">
                  <Button variant="outline" onClick={orderWithFriends}>
                    <UsersIcon className="size-4" aria-hidden /> {friendsLabel}
                  </Button>
                </div>
              )}
            </ConversationContent>
            <ConversationScrollButton />
          </Conversation>

          <div className="mx-auto w-full max-w-2xl space-y-2 px-4 pb-4 sm:px-8 sm:pb-6">
            {(error || cutShort) && (
              <Note role="alert" className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <span>{error ? chatErrorText(error) : CUT_SHORT_TEXT}</span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setCutShort(false);
                    void regenerate();
                  }}
                >
                  Try again
                </Button>
              </Note>
            )}
            {cartEdits.error && (
              <Note role="alert" className="px-3 py-2 text-sm">
                {cartEdits.error}
              </Note>
            )}
            {voice.error && (
              <Note role="alert" className="px-3 py-2 text-sm">
                {voice.error}
              </Note>
            )}
            {voice.speaking && (
              <p className="flex items-center gap-2 px-1 text-xs text-pencil" role="status">
                <Volume2Icon className="size-3.5" aria-hidden /> Reading Genie&apos;s reply aloud
                <Button size="sm" variant="ghost" className="h-7" onClick={voice.stopSpeaking}>
                  Stop
                </Button>
              </p>
            )}
            <form
              onSubmit={onSubmit}
              className="flex items-end gap-2 rounded-2xl border border-input bg-paper p-2 text-ink shadow-sm transition-colors focus-within:border-ink"
            >
              <Textarea
                value={voice.listening ? voice.heardSoFar : input}
                readOnly={voice.listening}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={
                  voice.listening
                    ? voice.lang === "hi-IN"
                      ? "Listening in Hindi... बोलिए, क्या खाना है"
                      : "Listening... say what you'd like to eat"
                    : voice.canListen
                      ? "Tell Genie what you'd like to eat, or tap the mic"
                      : "Tell Genie what you'd like to eat"
                }
                aria-label="Message Genie"
                maxLength={MAX_MESSAGE_CHARS}
                className="max-h-40 min-h-10 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
                rows={1}
              />
              {voice.canListen && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  disabled={busy || voice.listening}
                  aria-label={
                    voice.lang === "hi-IN"
                      ? "Mic language: Hindi. Switch to English"
                      : "Mic language: English. Switch to Hindi"
                  }
                  title={voice.lang === "hi-IN" ? "The mic listens in Hindi" : "The mic listens in English"}
                  onClick={voice.toggleLang}
                  className="text-sm font-semibold"
                >
                  {voice.lang === "hi-IN" ? "हिं" : "EN"}
                </Button>
              )}
              {voice.canListen && (
                <Button
                  type="button"
                  size="icon"
                  variant={voice.listening ? "default" : "outline"}
                  disabled={busy}
                  aria-pressed={voice.listening}
                  aria-label={voice.listening ? "Stop listening and send" : "Speak to Genie"}
                  onClick={voice.listening ? voice.stop : voice.start}
                >
                  <MicIcon className={cn("size-4", voice.listening && "animate-pulse")} />
                </Button>
              )}
              {busy ? (
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  onClick={() => {
                    stoppedByYou.current = true;
                    void stop();
                  }}
                  aria-label="Stop"
                >
                  <SquareIcon className="size-4" />
                </Button>
              ) : (
                <Button type="submit" size="icon" disabled={!input.trim()} aria-label="Send">
                  <ArrowUpIcon className="size-4" />
                </Button>
              )}
            </form>
          </div>
        </section>
      </div>
    </ChatActionsProvider>
  );
}
