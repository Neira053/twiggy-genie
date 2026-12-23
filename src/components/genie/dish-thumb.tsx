"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { dishPhoto } from "./dish-photos";
import { DishSketch } from "./dish-sketch";

/** A real photo of the dish, or its sketch when there is none or it won't load. */
export function DishThumb({ name, className }: { name: string; className?: string }) {
  const photo = dishPhoto(name);
  const [failed, setFailed] = useState(false);
  const tile = cn("size-11 shrink-0 overflow-hidden rounded-lg bg-sage-soft", className);

  if (!photo || failed) {
    return (
      <span className={cn(tile, "p-2 text-sage-ink")}>
        <DishSketch name={name} />
      </span>
    );
  }
  return (
    <span className={tile} title={photo.credit}>
      {/* Already a small Commons thumbnail, so no resizing on our side. */}
      <Image
        src={photo.src}
        alt=""
        width={44}
        height={44}
        unoptimized
        loading="lazy"
        className="size-full object-cover"
        onError={() => setFailed(true)}
      />
    </span>
  );
}
