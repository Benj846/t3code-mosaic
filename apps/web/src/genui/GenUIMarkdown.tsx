// Mosaic: drop-in for ChatMarkdown on assistant replies. A reply that contains GenUI component
// tags renders as generative UI; everything else keeps T3's markdown renderer untouched.
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { commandKey, commandKeys } from "@t3tools/genui/state";
import { T, useGT, useMessages } from "gt-react";
import { useRef, type ComponentProps } from "react";
import ChatMarkdown from "../components/ChatMarkdown";
import { openGenUIBoard } from "./boardStore";
import { GenUIContext, type GenUIContextValue } from "./context";
import { hasGenUI } from "./detect";
import { EXPORT_NOTICE, exportReply } from "./export";
import { collectPatches } from "./patches";
import { GenUI } from "./render";
import { useGenUISender } from "./senderStore";
import { genui, useGenUIPins, useGenUIThread } from "./threadState";

type Props = ComponentProps<typeof ChatMarkdown> & { readonly threadKey: string };

export function GenUIMarkdown({ threadKey, ...props }: Props) {
  const { saved } = useGenUIThread(threadKey);
  if (!hasGenUI(props.text, saved?.components)) return <ChatMarkdown {...props} />;
  return (
    <GenUIReply threadKey={threadKey} text={props.text} streaming={Boolean(props.isStreaming)} />
  );
}

function GenUIReply({
  threadKey,
  text,
  streaming,
}: {
  readonly threadKey: string;
  readonly text: string;
  readonly streaming: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const sender = useGenUISender(threadKey);
  const { saved, facts, busy, errors } = useGenUIThread(threadKey);
  const environmentId = parseScopedThreadKey(threadKey)?.environmentId ?? null;
  const pins = useGenUIPins(environmentId);
  const root = useRef<HTMLDivElement>(null);

  const live: NonNullable<GenUIContextValue["live"]> = (source) => {
    if (!saved || !environmentId) return null;
    const key = commandKey(source);
    if (![...facts.commands].some((ran) => commandKeys(ran, saved.cwd).includes(key))) return null;
    const refreshed = saved.refreshed[source];
    const last = refreshed ? facts.replies.findIndex((reply) => reply.id === refreshed.after) : -1;
    const pinned = pins.some((pin) => pin.cwd === saved.cwd && pin.source === source);
    const error = errors[source];
    return {
      cwd: saved.cwd,
      busy: busy.has(source),
      pinned,
      refresh: () => void genui.refresh(threadKey, source),
      pin: (what) => {
        if (pinned) openGenUIBoard(environmentId);
        else void genui.pin(threadKey, { ...what, source });
      },
      ...(error === undefined ? {} : { error }),
      ...(refreshed === undefined
        ? {}
        : {
            at: refreshed.at,
            props: refreshed.props,
            later: collectPatches(facts.replies.slice(last + 1).map((reply) => reply.text)),
          }),
    };
  };

  const value: GenUIContextValue = {
    ...sender,
    patches: facts.patches,
    ids: facts.ids,
    live,
    ...(saved === null
      ? {}
      : {
          ui: saved.ui,
          custom: Object.fromEntries(saved.components.map((c) => [c.name, c])),
          setUI: (id, next, summary, component) =>
            void genui.setUI(threadKey, id, { value: next, summary, component }),
          approve: (component) => genui.approve(threadKey, component),
          forget: (name) => genui.forget(threadKey, name),
        }),
  };

  const save = () => {
    if (root.current && confirm(`${m(EXPORT_NOTICE)}\n\n${gt`Save this reply as a file?`}`))
      exportReply(root.current, document.title || gt`T3 Code reply`);
  };

  return (
    <GenUIContext value={value}>
      <div ref={root}>
        <GenUI source={text} streaming={streaming} />
      </div>
      {!streaming && (
        <div className="genui g-reply-tools">
          <button
            type="button"
            className="g-copy"
            onClick={save}
            // oxlint-disable-next-line t3code/no-native-title-tooltip -- short hint on a button; exported replies have no tooltip provider
            title={gt`Save this reply as one file that opens in any browser`}
          >
            <T context="verb, saves the reply as a file">Export</T>
          </button>
        </div>
      )}
    </GenUIContext>
  );
}
