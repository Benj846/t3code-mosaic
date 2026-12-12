// Mosaic: one call in ChatView. Registers this thread's "send text" function for GenUI components.
import { useEffect, type RefObject } from "react";
import { useStableCallback } from "../hooks/useStableCallback";
import type { ChatComposerHandle } from "../components/chat/ChatComposer";
import type { useComposerSend } from "../components/chat/useComposerSend";
import { setGenUISender } from "./senderStore";

type OnSend = ReturnType<typeof useComposerSend>["onSend"];

export function useGenUISendBridge(input: {
  readonly routeThreadKey: string;
  readonly isWorking: boolean;
  readonly onSend: OnSend;
  readonly composerRef: RefObject<ChatComposerHandle | null>;
}): void {
  const { routeThreadKey, isWorking, onSend, composerRef } = input;
  // A GenUI button sends its text without touching whatever is staged in the composer.
  const send = useStableCallback((text: string) => {
    const composer = composerRef.current;
    if (!composer) return;
    void onSend(undefined, "auto", "foreground", undefined, {
      prompt: text,
      keepDraft: true,
      sendContext: {
        ...composer.getSendContext(),
        prompt: text,
        images: [],
        files: [],
        terminalContexts: [],
        previewAnnotations: [],
        reviewComments: [],
      },
    });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes this thread's sender to GenUI components rendered deep in the timeline
  useEffect(
    () => setGenUISender(routeThreadKey, { send, disabled: isWorking }),
    [routeThreadKey, isWorking, send],
  );
}
