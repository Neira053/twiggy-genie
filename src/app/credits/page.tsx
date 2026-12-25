import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { allDishPhotos } from "@/components/genie/dish-photos";
import { Wordmark } from "@/components/genie/genie-mark";

export const metadata: Metadata = { title: "Photo credits · Twiggy" };

export default function CreditsPage() {
  const photos = allDishPhotos();
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-4 sm:p-8">
      <header className="flex items-center justify-between gap-4">
        <Wordmark />
        <Button asChild variant="ghost" size="sm">
          <Link href="/settings">
            <ArrowLeftIcon className="size-4" /> Back to Settings
          </Link>
        </Button>
      </header>
      <section className="space-y-2">
        <h1 className="text-3xl font-bold">Photo credits</h1>
        <p className="max-w-[60ch] text-pencil">
          Dish photos come from Wikimedia Commons under free licenses. Each shows a typical plate of the dish, not a
          particular restaurant&apos;s. Thank you to everyone who shared them.
        </p>
      </section>
      <ul className="divide-y divide-line rounded-xl border border-line bg-card px-4 text-sm text-ink shadow-sm">
        {photos.map((p) => (
          <li key={p.dish} className="flex items-center gap-3 py-2.5">
            <Image
              src={p.src}
              alt=""
              width={44}
              height={44}
              unoptimized
              loading="lazy"
              className="size-11 shrink-0 rounded-lg bg-honey-soft object-cover"
            />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{p.dish}</span>
              <span className="block text-pencil">
                <a href={p.page} className="underline underline-offset-2" target="_blank" rel="noreferrer">
                  Photo
                </a>{" "}
                by {p.author},{" "}
                <a href={p.licenseUrl} className="underline underline-offset-2" target="_blank" rel="noreferrer">
                  {p.license}
                </a>
              </span>
            </span>
          </li>
        ))}
      </ul>
    </main>
  );
}
