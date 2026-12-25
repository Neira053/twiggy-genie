"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ALLERGENS, DIETS } from "@/lib/diet";
import { CITIES } from "@/lib/config";
import { DietMark } from "@/components/genie/diet-mark";
import { Wordmark } from "@/components/genie/genie-mark";
import { TicketLine } from "@/components/genie/order-ticket";
import { Note } from "@/components/genie/note";
import { Stamp } from "@/components/genie/stamp";

type Mode = "login" | "signup";

/** A made-up example of the ticket Genie fills in, so the sign-in page shows what the app does. */
function SampleTicket() {
  return (
    <div aria-hidden className="ticket-edge mt-10 max-w-xs space-y-3 rounded-t-lg bg-paper px-5 pt-4 text-sm">
      <div className="flex items-start justify-between gap-3">
        <p className="font-medium">Your order</p>
        <Stamp className="text-xs">Confirmed</Stamp>
      </div>
      <TicketLine amount="₹180">
        <DietMark type="veg" />
        <span>1 × Masala Dosa</span>
      </TicketLine>
      <TicketLine amount="₹60">
        <DietMark type="veg" />
        <span>1 × Filter Coffee</span>
      </TicketLine>
      <div className="border-t border-dashed border-line pt-2">
        <TicketLine amount="₹240" className="font-display text-lg font-bold">
          Total
        </TicketLine>
      </div>
    </div>
  );
}

const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

export function AuthForm({ mode, next = "/" }: { mode: Mode; next?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const isSignup = mode === "signup";

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const form = new FormData(e.currentTarget);
    const body = isSignup
      ? {
          name: form.get("name"),
          email: form.get("email"),
          password: form.get("password"),
          city: form.get("city"),
          diet: form.get("diet"),
          allergens: form.getAll("allergens"),
          default_budget: Number(form.get("default_budget")),
        }
      : { email: form.get("email"), password: form.get("password") };

    const res = await fetch(`/api/auth/${mode}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      router.push(next);
      router.refresh();
      return;
    }
    const data = await res.json().catch(() => null);
    setError(data?.error?.details?.issues?.[0]?.message ?? data?.error?.message ?? "Something went wrong.");
    setPending(false);
  }

  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section className="flex flex-col gap-6 bg-honey px-6 py-5 text-ink sm:px-10 lg:py-10">
        <Wordmark />
        <div className="lg:my-auto">
          <h1 className="max-w-[14ch] text-3xl leading-[1.05] font-bold sm:text-5xl">Order food by just asking.</h1>
          <p className="mt-4 max-w-[42ch]">
            Tell Genie what you&apos;re craving. It picks dishes that fit your diet, skips your allergens, and never
            orders until you say yes.
          </p>
          <div className="hidden lg:block">
            <SampleTicket />
          </div>
        </div>
      </section>
      <section className="flex items-start justify-center p-4 sm:p-8 lg:items-center">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle className="font-display text-2xl">{isSignup ? "Create your account" : "Welcome back"}</CardTitle>
            <CardDescription>
              {isSignup
                ? "Create an account. Genie uses your diet and allergens on every order."
                : "Sign in to order with Genie."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="space-y-4" onSubmit={onSubmit}>
              {isSignup && (
                <div className="space-y-2">
                  <Label htmlFor="name">Name</Label>
                  <Input id="name" name="name" required autoComplete="name" />
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input id="email" name="email" type="email" required autoComplete="email" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  required
                  minLength={isSignup ? 8 : 1}
                  autoComplete={isSignup ? "new-password" : "current-password"}
                />
              </div>
              {isSignup && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <Label htmlFor="city">City</Label>
                      <select id="city" name="city" className={selectClass} defaultValue="Bengaluru">
                        {CITIES.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="diet">Diet</Label>
                      <select id="diet" name="diet" className={selectClass} defaultValue="veg">
                        {DIETS.map((d) => (
                          <option key={d}>{d}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-medium">Allergens</legend>
                    <div className="flex flex-wrap gap-x-4 gap-y-2">
                      {ALLERGENS.map((a) => (
                        <label key={a} className="flex items-center gap-1.5 text-sm">
                          <input type="checkbox" name="allergens" value={a} className="accent-ink" />
                          {a.replace("_", " ")}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div className="space-y-2">
                    <Label htmlFor="default_budget">Budget per order (₹)</Label>
                    <Input
                      id="default_budget"
                      name="default_budget"
                      type="number"
                      min={50}
                      defaultValue={500}
                      aria-describedby="budget-hint"
                    />
                    <p id="budget-hint" className="text-xs text-muted-foreground">
                      Orders above this need your OK first.
                    </p>
                  </div>
                </>
              )}
              {error && (
                <Note role="alert" className="text-sm">
                  {error}
                </Note>
              )}
              <Button type="submit" className="w-full" disabled={pending}>
                {pending ? "Please wait..." : isSignup ? "Create account" : "Sign in"}
              </Button>
              <p className="text-center text-sm text-muted-foreground">
                {isSignup ? "Already have an account? " : "New to Twiggy? "}
                <Link
                  className="font-semibold text-ink underline underline-offset-4 hover:decoration-2"
                  href={`${isSignup ? "/login" : "/signup"}${next === "/" ? "" : `?next=${encodeURIComponent(next)}`}`}
                >
                  {isSignup ? "Sign in" : "Create an account"}
                </Link>
              </p>
            </form>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
