// Adapted from Vercel AI Elements (github.com/vercel/ai-elements, Apache-2.0).
// Changes: plain JSON instead of the shiki-based CodeBlock; compact styling for the willow-green chat.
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
  "approval-requested": <ClockIcon className="size-3.5" />,
  "approval-responded": <CheckCircleIcon className="size-3.5" />,
  "input-available": <ClockIcon className="size-3.5 animate-pulse" />,
  "input-streaming": <CircleIcon className="size-3.5" />,
  "output-available": <CheckCircleIcon className="size-3.5 text-willow-ink" />,
  "output-denied": <XCircleIcon className="size-3.5 text-rose-ink" />,
  "output-error": <XCircleIcon className="size-3.5 text-rose-ink" />,
};

export const ToolStatusBadge = ({ state }: { state: ToolPart["state"] }) => (
  <span className="inline-flex items-center gap-1">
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
      "flex items-center gap-2 rounded-md px-1 py-0.5 text-moss hover:text-ink focus-visible:outline-2 focus-visible:outline-ink",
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
    className={cn("mt-1.5 space-y-3 rounded-lg bg-card p-3 text-card-foreground outline-none", className)}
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
  <h4 className="text-xs font-medium text-muted-foreground">{children}</h4>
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
