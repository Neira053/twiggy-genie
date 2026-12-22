// Adapted from Vercel AI Elements (github.com/vercel/ai-elements, Apache-2.0).
// Changes: plain JSON instead of the shiki-based CodeBlock; compact styling in the Twiggy palette.
"use client";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import type { DynamicToolUIPart, ToolUIPart } from "ai";
import { CheckCircleIcon, ChevronDownIcon, CircleIcon, ClockIcon, WrenchIcon, XCircleIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

export type ToolProps = ComponentProps<typeof Collapsible>;

export const Tool = ({ className, ...props }: ToolProps) => (
  <Collapsible className={cn("group not-prose w-full rounded-md text-xs", className)} {...props} />
);

export type ToolPart = ToolUIPart | DynamicToolUIPart;

const statusLabels: Record<ToolPart["state"], string> = {
  "approval-requested": "Awaiting approval",
  "approval-responded": "Responded",
  "input-available": "Running",
  "input-streaming": "Pending",
  "output-available": "Done",
  "output-denied": "Denied",
  "output-error": "Error",
};

const statusIcons: Record<ToolPart["state"], ReactNode> = {
  "approval-requested": <ClockIcon className="size-3.5 text-sky-ink" />,
  "approval-responded": <CheckCircleIcon className="size-3.5 text-sky-ink" />,
  "input-available": <ClockIcon className="size-3.5 animate-pulse text-pencil" />,
  "input-streaming": <CircleIcon className="size-3.5 text-pencil" />,
  "output-available": <CheckCircleIcon className="size-3.5 text-mint-ink" />,
  "output-denied": <XCircleIcon className="size-3.5 text-pink-ink" />,
  "output-error": <XCircleIcon className="size-3.5 text-pink-ink" />,
};

export const ToolStatusBadge = ({ state }: { state: ToolPart["state"] }) => (
  <span className="inline-flex items-center gap-1 text-pencil">
    {statusIcons[state]}
    {statusLabels[state]}
  </span>
);

export type ToolHeaderProps = {
  name: string;
  state: ToolPart["state"];
  className?: string;
};

export const ToolHeader = ({ className, name, state }: ToolHeaderProps) => (
  <CollapsibleTrigger
    className={cn(
      "flex items-center gap-2 rounded-md px-1 py-0.5 text-pencil hover:text-ink focus-visible:outline-2 focus-visible:outline-sky-ink",
      className,
    )}
  >
    <WrenchIcon className="size-3.5" aria-hidden />
    <span className="font-medium">{name}</span>
    <ToolStatusBadge state={state} />
    <ChevronDownIcon className="size-3.5 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
  </CollapsibleTrigger>
);

export const ToolContent = ({ className, ...props }: ComponentProps<typeof CollapsibleContent>) => (
  <CollapsibleContent
    className={cn("space-y-3 px-3 pb-3 text-popover-foreground outline-none", className)}
    {...props}
  />
);

const JsonBlock = ({ value, tone = "muted" }: { value: unknown; tone?: "muted" | "error" }) => (
  <pre
    className={cn(
      "max-h-64 overflow-auto rounded-md p-2 font-mono text-xs whitespace-pre-wrap break-all",
      tone === "error" ? "bg-destructive/10 text-destructive" : "bg-muted/50",
    )}
  >
    {typeof value === "string" ? value : JSON.stringify(value, null, 2)}
  </pre>
);

const SectionTitle = ({ children }: { children: ReactNode }) => (
  <h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">{children}</h4>
);

export const ToolInput = ({ input }: { input: unknown }) => (
  <div className="space-y-1">
    <SectionTitle>Parameters</SectionTitle>
    <JsonBlock value={input ?? {}} />
  </div>
);

export const ToolOutput = ({ output, errorText }: { output?: unknown; errorText?: string }) => {
  if (output === undefined && !errorText) return null;
  return (
    <div className="space-y-1">
      <SectionTitle>{errorText ? "Error" : "Result"}</SectionTitle>
      {errorText ? <JsonBlock value={errorText} tone="error" /> : <JsonBlock value={output} />}
    </div>
  );
};
