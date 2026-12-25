import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftIcon, ChevronDownIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { refundText, shortDate, ticketSubject } from "@/components/genie/format";
import { Note } from "@/components/genie/note";
import { Wordmark } from "@/components/genie/genie-mark";
import { getSessionUser } from "@/lib/auth/session-user";
import type { TicketOutput } from "@/lib/commerce/schemas";
import { viewTickets } from "@/lib/commerce/support";

export const metadata: Metadata = { title: "Help · Twiggy" };

/** Each answer describes what the app does, so it stays true: keep them in step with the code. */
const FAQ: { topic: string; items: { q: string; a: string }[] }[] = [
  {
    topic: "Ordering",
    items: [
      {
        q: "How do I order?",
        a: 'Tell Genie what you\'d like in your own words, like "something spicy under ₹300 that arrives in 30 minutes", or tap the mic and say it. Genie finds dishes that fit, adds the one you pick, shows the order with the total, delivery time and address, and places it only after you say yes.',
      },
      {
        q: "Can I change my order before it's placed?",
        a: 'Yes. Say "make it two", "remove the dosa" or "swap the paneer for something less spicy", or tap Change something. After any change Genie shows the order again and waits for a fresh yes.',
      },
      {
        q: "Why does Genie ask me twice?",
        a: "Orders above ₹2,000 need a second yes. An order over the budget you set in Settings needs you to agree to the amount. Both are checked by Twiggy itself, not just by Genie.",
      },
    ],
  },
  {
    topic: "Diet and allergies",
    items: [
      {
        q: "How does Twiggy keep me safe?",
        a: "Your diet and allergens from Settings are checked by Twiggy's code on every dish, whether you order through Genie or another AI assistant. A dish that breaks them can't go into your cart, and Genie offers safe dishes from the same place instead.",
      },
      {
        q: "Which diets and allergens are covered?",
        a: "Diets: veg, Jain, eggetarian and non-veg. Allergens: dairy, gluten, soy, peanut, tree nut, egg and shellfish. Allergen information comes from each restaurant's menu, so with a severe allergy, check with the restaurant too.",
      },
    ],
  },
  {
    topic: "After you order",
    items: [
      {
        q: "Where is my order?",
        a: 'The order panel shows each step, from placed to delivered, and the chat updates as it moves. You can also ask Genie "where\'s my order?".',
      },
      {
        q: "Can I cancel?",
        a: "Yes, until the restaurant starts preparing it. Ask Genie to cancel; once it's being prepared it can't be cancelled.",
      },
    ],
  },
  {
    topic: "Problems and refunds",
    items: [
      {
        q: "How can Genie help me get a refund?",
        a: "Tell Genie what went wrong with your order, in your own words. Genie checks the order and, where Twiggy's refund rules allow it, approves the refund straight away and gives you a ticket id. The refund then shows as processing, and then refunded, in the chat and on this page.",
      },
      {
        q: "Something was missing or wrong in my order",
        a: 'Tell Genie which dish, like "the raita was missing" or "I got paneer instead of dal". Once the order is delivered, Twiggy refunds the price of that dish. A dish can be refunded only as many times as you ordered it.',
      },
      {
        q: "My order never arrived",
        a: "If it shows as delivered but didn't reach you, tell Genie \"my order never came\" and the whole order is refunded. If it's still on its way, Genie tells you how long is left instead.",
      },
      {
        q: "There's a problem with my food",
        a: "Cold, spilled or stale food: tell Genie which dish and what happened. The price of that dish is refunded once the order is delivered.",
      },
      {
        q: "My order is late",
        a: "Genie tells you where it is and how long is left, and logs a ticket if you want one. Late orders aren't refunded automatically; the Twiggy team looks at each ticket.",
      },
      {
        q: "Where's my refund?",
        a: 'Ask Genie "where\'s my refund?", or see Your support tickets on this page. A refund shows as processing, then refunded, which takes a few minutes here.',
      },
      {
        q: "When can't I get a refund?",
        a: "Cancelled orders aren't charged, so there's nothing to refund. Problems need to be reported within 2 days of delivery. After 3 refunds in 30 days, a person from the Twiggy team reviews the next request before any refund.",
      },
    ],
  },
  {
    topic: "More ways to order",
    items: [
      {
        q: "Can I order with friends?",
        a: "Yes. With a dish in your cart, tap Order with friends in the order panel and send the link. Friends sign in and pick dishes that fit their own diet and allergies; you add their picks to your order and place it. The link works for 3 hours and ends when you order.",
      },
      {
        q: "Can I order by voice?",
        a: "Yes, in Chrome, Edge or Safari. Tap the mic in the message box, say what you'd like and stop talking: it sends by itself, and Genie reads its reply aloud. Allow the microphone when your browser asks.",
      },
      {
        q: "Can I order from Claude or Cursor?",
        a: "Yes, from any AI assistant that supports MCP. In Settings, open Connect another AI assistant to get a token and the setup. The same diet, allergy and confirmation checks apply there.",
      },
      {
        q: "How do I change my address, diet or budget?",
        a: "In Settings. Genie uses the changes from your next message.",
      },
    ],
  },
];

function Tickets({ tickets }: { tickets: TicketOutput[] }) {
  return (
    <section aria-labelledby="tickets" className="space-y-2">
      <h2 id="tickets" className="text-xl font-bold">
        Your support tickets
      </h2>
      {tickets.length === 0 ? (
        <p className="text-pencil">No tickets yet. If something goes wrong with an order, tell Genie.</p>
      ) : (
        <ul className="divide-y divide-dashed divide-line rounded-xl border border-line bg-card px-4 text-sm shadow-sm">
          {tickets.map((t) => (
            <li key={t.ticket_id} className="flex items-baseline justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-medium">{ticketSubject(t)}</p>
                <p className="text-pencil">&ldquo;{t.details}&rdquo;</p>
                {t.refund ? (
                  <Note className="my-1 text-sm">{refundText(t.refund)}</Note>
                ) : (
                  <p className="text-pencil">{t.resolution}</p>
                )}
                <p className="text-xs text-pencil">
                  {t.ticket_id}, {shortDate(t.created_at)}
                </p>
              </div>
              <Badge className="capitalize">{t.status}</Badge>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default async function HelpPage() {
  const user = await getSessionUser();
  const tickets = user ? (await viewTickets(user)).tickets : null;
  return (
    <main className="mx-auto max-w-2xl space-y-8 p-4 sm:p-8">
      <header className="flex items-center justify-between gap-4">
        <Wordmark />
        <Button asChild variant="ghost" size="sm">
          <Link href="/">
            <ArrowLeftIcon className="size-4" /> Back to Genie
          </Link>
        </Button>
      </header>
      <section className="space-y-3">
        <h1 className="text-3xl font-bold">Help</h1>
        <p className="max-w-[60ch] text-pencil">
          Answers to common questions. For a problem with an order, tell Genie: it checks the order, logs a support
          ticket and refunds you where Twiggy&apos;s rules allow.
        </p>
        <Button asChild>
          <Link href="/">Tell Genie about a problem</Link>
        </Button>
      </section>

      {tickets && <Tickets tickets={tickets} />}

      {FAQ.map((group) => (
        <section key={group.topic} aria-labelledby={group.topic} className="space-y-2">
          <h2 id={group.topic} className="text-xl font-bold">
            {group.topic}
          </h2>
          <div className="divide-y divide-line rounded-xl border border-line bg-card shadow-sm">
            {group.items.map((item) => (
              <details key={item.q} className="group px-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-3 font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                  {item.q}
                  <ChevronDownIcon className="size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <p className="pb-3 text-pencil">{item.a}</p>
              </details>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}
