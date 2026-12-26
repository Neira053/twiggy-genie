"use client";

import { createContext, useContext } from "react";

/** What a card deep in the chat can do: send a message as the user, change the cart, open the group order. */
export type ChatActions = {
  send: (text: string) => void;
  busy: boolean;
  /** How many of this dish are in the cart (0 if none). */
  quantityInCart: (dishId: string) => number;
  /** Sets a dish's quantity in the cart directly; 0 removes it. Twiggy's cart checks still apply. */
  setQuantity: (dishId: string, quantity: number) => void;
  /** The dish whose quantity is being saved, if any. */
  savingDish: string | null;
  /** Opens the order panel at the group order, starting one if the cart has a dish. */
  orderWithFriends: () => void;
};

const ChatActionsContext = createContext<ChatActions | null>(null);

export const ChatActionsProvider = ChatActionsContext.Provider;

/** Null outside the chat, where cards are read-only. */
export function useChatActions(): ChatActions | null {
  return useContext(ChatActionsContext);
}
