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
import { Wordmark } from "@/components/genie/genie-mark";

type Mode = "login" | "signup";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

export function AuthForm({ mode }: { mode: Mode }) {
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
      router.push("/");
      router.refresh();
      return;
    }
    const data = await res.json().catch(() => null);
    setError(data?.error?.details?.issues?.[0]?.message ?? data?.error?.message ?? "Something went wrong.");
    setPending(false);
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-sky-soft/40 p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>
            <Wordmark className="text-xl" />
          </CardTitle>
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
                        <input type="checkbox" name="allergens" value={a} className="accent-sky-ink" />
                        {a.replace("_", " ")}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="space-y-2">
                  <Label htmlFor="default_budget">Usual budget per order (₹)</Label>
                  <Input id="default_budget" name="default_budget" type="number" min={50} defaultValue={500} />
                </div>
              </>
            )}
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={pending}>
              {pending ? "Please wait..." : isSignup ? "Create account" : "Sign in"}
            </Button>
            <p className="text-center text-sm text-muted-foreground">
              {isSignup ? "Already have an account? " : "New to Twiggy? "}
              <Link
                className="font-medium text-sky-ink underline-offset-4 hover:underline"
                href={isSignup ? "/login" : "/signup"}
              >
                {isSignup ? "Sign in" : "Create an account"}
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
