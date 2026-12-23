"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { dishPhoto } from "./dish-photos";
import { DishSketch } from "./dish-sketch";

/** A real photo of the dish, or its sketch when there is none or it won't load. Size it with className. */
export function DishThumb({ name, className }: { name: string; className?: string }) {
  const photo = dishPhoto(name);
  const [failed, setFailed] = useState(false);
  const tile = cn("block shrink-0 overflow-hidden bg-sage-soft", className);

  if (!photo || failed) {
    return (
      <span data-dish-thumb="sketch" className={cn(tile, "p-[18%] text-sage-ink")}>
        <DishSketch name={name} />
      </span>
    );
  }
  return (
    <span data-dish-thumb="photo" className={tile} title={photo.credit}>
      {/* Already a Commons thumbnail, so no resizing on our side. */}
      <Image
        src={photo.src}
        alt=""
        width={250}
        height={210}
        unoptimized
        loading="lazy"
        className="size-full object-cover"
        onError={() => setFailed(true)}
      />
    </span>
  );
}
