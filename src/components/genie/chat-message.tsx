"use client";

import type { UIMessage } from "ai";
import { getToolOrDynamicToolName, isToolUIPart } from "ai";
import { LoaderCircleIcon } from "lucide-react";
import { MessageResponse } from "@/components/ai-elements/message";
import { hasDevanagari } from "@/lib/genie/language";
import { Tool, ToolContent, ToolHeader, ToolInput, ToolOutput } from "@/components/ai-elements/tool";
import { supersededDishLists } from "./chat-state";
import { GenieMark } from "./genie-mark";
import { TOOL_ACTIVITY, ToolCard } from "./tool-cards";
import { isToolError, readableToolOutput } from "./tool-output";

type ToolPart = Extract<UIMessage["parts"][number], { toolCallId: string }>;

/** One tool call: a friendly card when it's done, plus the raw trace (parameters and result) on demand. */
function ToolCall({ part, card = true }: { part: ToolPart; card?: boolean }) {
  const name = getToolOrDynamicToolName(part);
  const done = part.state === "output-available";
  const failed = (done && isToolError(part.output)) || part.state === "output-error";

  return (
    <div className="space-y-1.5">
      {!done && part.state !== "output-error" && (
        <p className="flex items-center gap-1.5 text-xs text-pencil">
          <LoaderCircleIcon className="size-3.5 animate-spin" aria-hidden /> {TOOL_ACTIVITY[name] ?? name}
        </p>
      )}
      {done && card && <ToolCard toolName={name} output={part.output} failed={failed} />}
      <Tool>
        <ToolHeader name={name} state={failed ? "output-error" : part.state} />
        <ToolContent>
          <ToolInput input={part.input} />
          <ToolOutput
            output={done && !failed ? readableToolOutput(part.output) : undefined}
            errorText={
              part.state === "output-error"
                ? part.errorText
                : failed
                  ? JSON.stringify(readableToolOutput(part.output), null, 2)
                  : undefined
            }
          />
        </ToolContent>
      </Tool>
    </div>
  );
}

export function ChatMessage({ message }: { message: UIMessage }) {
  if (message.role === "user") {
    const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
    return (
      <div
        lang={hasDevanagari(text) ? "hi" : undefined}
        className="ml-auto max-w-[80%] rounded-2xl rounded-br-md bg-ink px-4 py-2.5 break-words whitespace-pre-wrap text-paper"
      >
        {text}
      </div>
    );
  }

  const superseded = supersededDishLists(message);
  return (
    <div className="flex max-w-full gap-3">
      <GenieMark className="mt-0.5 size-7 shrink-0" />
      <div className="min-w-0 flex-1 space-y-3">
        {message.parts.map((part, i) => {
          const key = `${message.id}-${i}`;
          if (part.type === "text" && part.text.trim())
            return (
              // Genie's words get a bubble of their own: white, where yours are navy.
              <div
                key={key}
                lang={hasDevanagari(part.text) ? "hi" : undefined}
                className="w-fit max-w-full rounded-2xl rounded-tl-md border border-line bg-paper px-4 py-2.5 shadow-sm"
              >
                <MessageResponse>{part.text}</MessageResponse>
              </div>
            );
          if (isToolUIPart(part)) return <ToolCall key={key} part={part} card={!superseded.has(i)} />;
          return null;
        })}
      </div>
    </div>
  );
}
