"use client";

import { createContext, useContext } from "react";

/** Lets a card deep in the chat send a message as the user (an Add button, say). */
export type ChatActions = { send: (text: string) => void; busy: boolean };

const ChatActionsContext = createContext<ChatActions | null>(null);

export const ChatActionsProvider = ChatActionsContext.Provider;

/** Null outside the chat, where cards are read-only. */
export function useChatActions(): ChatActions | null {
  return useContext(ChatActionsContext);
}
