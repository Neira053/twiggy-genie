"use client";

import type { UIMessage } from "ai";
import { isToolUIPart, getToolOrDynamicToolName } from "ai";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { Tool, ToolContent, ToolHeader, ToolInput, ToolOutput } from "@/components/ai-elements/tool";
import { isToolError, readableToolOutput } from "./tool-output";

/** One chat message: text as markdown, and every tool call as a collapsible trace entry. */
export function ChatMessage({ message }: { message: UIMessage }) {
  return (
    <Message from={message.role}>
      <MessageContent>
        {message.parts.map((part, i) => {
          const key = `${message.id}-${i}`;
          if (part.type === "text") return <MessageResponse key={key}>{part.text}</MessageResponse>;
          if (!isToolUIPart(part)) return null;

          const failed = part.state === "output-available" && isToolError(part.output);
          const errorText =
            part.state === "output-error"
              ? part.errorText
              : failed
                ? JSON.stringify(readableToolOutput(part.output), null, 2)
                : undefined;
          return (
            <Tool key={key}>
              <ToolHeader name={getToolOrDynamicToolName(part)} state={failed ? "output-error" : part.state} />
              <ToolContent>
                <ToolInput input={part.input} />
                <ToolOutput
                  output={part.state === "output-available" && !failed ? readableToolOutput(part.output) : undefined}
                  errorText={errorText}
                />
              </ToolContent>
            </Tool>
          );
        })}
      </MessageContent>
    </Message>
  );
}
