// Mosaic: one call in ChatView. Registers this thread's "send text" function for GenUI components,
// and tells them what the thread holds: finished replies (for Update) and commands that ran (for Refresh).
import { useEffect, type RefObject } from "react";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { useStableCallback } from "../hooks/useStableCallback";
import type { ChatComposerHandle } from "../components/chat/ChatComposer";
import type { useComposerSend } from "../components/chat/useComposerSend";
import { setGenUISender } from "./senderStore";
import { appAtomRegistry } from "../rpc/atomRegistry";
import type { useQuietThreadVisibleTurnItems } from "../state/entities";
import { environmentThreadDetails } from "../state/threads";
import { collectIds, collectPatches } from "./patches";
import { genui, readGenUIThread, setGenUIFacts } from "./threadState";

type OnSend = ReturnType<typeof useComposerSend>["onSend"];

export function useGenUISendBridge(input: {
  readonly routeThreadKey: string;
  readonly isWorking: boolean;
  readonly onSend: OnSend;
  readonly composerRef: RefObject<ChatComposerHandle | null>;
  readonly turnItems: ReturnType<typeof useQuietThreadVisibleTurnItems>;
}): void {
  const { routeThreadKey, isWorking, onSend, composerRef, turnItems } = input;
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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the thread's items are read once here for every reply in the timeline
  useEffect(() => {
    const ref = parseScopedThreadKey(routeThreadKey);
    const replies: Array<{ id: string; text: string }> = [];
    const commands = new Set<string>();
    for (const { item } of turnItems) {
      if (ref && item.type === "assistant_message" && !item.streaming)
        replies.push({
          id: item.id,
          text:
            appAtomRegistry.get(environmentThreadDetails.assistantMessageTextAtom(ref, item.id)) ??
            "",
        });
      else if (item.type === "command_execution" && item.status === "completed")
        commands.add(item.input);
    }
    const { facts } = readGenUIThread(routeThreadKey);
    const last = replies.at(-1);
    const same =
      facts.replies.length === replies.length &&
      facts.commands.size === commands.size &&
      facts.replies.at(-1)?.id === last?.id &&
      facts.replies.at(-1)?.text === last?.text;
    if (!same)
      setGenUIFacts(routeThreadKey, {
        replies,
        commands,
        patches: collectPatches(replies.map((reply) => reply.text)),
        ids: collectIds(replies.map((reply) => reply.text)),
      });
  }, [routeThreadKey, turnItems]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads what the reader set when a thread opens, and again after a turn
  useEffect(() => {
    if (!isWorking) void genui.load(routeThreadKey);
  }, [routeThreadKey, isWorking]);
}
