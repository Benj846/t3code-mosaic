// Mosaic: lets GenUI components in a reply send text back as the user's next message.
// ChatView registers one sender per thread; GenUIMarkdown looks it up by thread key.
import { useSyncExternalStore } from "react";

export interface GenUISender {
  /** Sends text to the agent as the user's next message. */
  readonly send: (text: string) => void;
  /** True while a turn is running: interactive components lock. */
  readonly disabled: boolean;
}

const NONE: GenUISender = { send: () => {}, disabled: true };
const senders = new Map<string, GenUISender>();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function setGenUISender(threadKey: string, sender: GenUISender): () => void {
  senders.set(threadKey, sender);
  emit();
  return () => {
    if (senders.get(threadKey) === sender) {
      senders.delete(threadKey);
      emit();
    }
  };
}

export function useGenUISender(threadKey: string): GenUISender {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => senders.get(threadKey) ?? NONE,
    () => NONE,
  );
}
