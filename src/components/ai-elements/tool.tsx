// Adapted from Vercel AI Elements (github.com/vercel/ai-elements, Apache-2.0).
// Change: parameters and results render as plain JSON instead of the shiki-based CodeBlock.
"use client";

import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import type { DynamicToolUIPart, ToolUIPart } from "ai";
import { CheckCircleIcon, ChevronDownIcon, CircleIcon, ClockIcon, WrenchIcon, XCircleIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

export type ToolProps = ComponentProps<typeof Collapsible>;

export const Tool = ({ className, ...props }: ToolProps) => (
  <Collapsible className={cn("group not-prose mb-2 w-full rounded-md border", className)} {...props} />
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
  "approval-requested": <ClockIcon className="size-4 text-yellow-600" />,
  "approval-responded": <CheckCircleIcon className="size-4 text-blue-600" />,
  "input-available": <ClockIcon className="size-4 animate-pulse" />,
  "input-streaming": <CircleIcon className="size-4" />,
  "output-available": <CheckCircleIcon className="size-4 text-green-600" />,
  "output-denied": <XCircleIcon className="size-4 text-orange-600" />,
  "output-error": <XCircleIcon className="size-4 text-red-600" />,
};

export const ToolStatusBadge = ({ state }: { state: ToolPart["state"] }) => (
  <Badge className="gap-1.5 rounded-full text-xs" variant="secondary">
    {statusIcons[state]}
    {statusLabels[state]}
  </Badge>
);

export type ToolHeaderProps = {
  name: string;
  state: ToolPart["state"];
  className?: string;
};

export const ToolHeader = ({ className, name, state }: ToolHeaderProps) => (
  <CollapsibleTrigger className={cn("flex w-full items-center justify-between gap-4 px-3 py-2", className)}>
    <div className="flex items-center gap-2">
      <WrenchIcon className="size-4 text-muted-foreground" />
      <span className="font-mono text-xs">{name}</span>
      <ToolStatusBadge state={state} />
    </div>
    <ChevronDownIcon className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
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
