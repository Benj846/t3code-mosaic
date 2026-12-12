// Mosaic: drop-in for ChatMarkdown on assistant replies. A reply that contains GenUI component
// tags renders as generative UI; everything else keeps T3's markdown renderer untouched.
import type { ComponentProps } from "react";
import ChatMarkdown from "../components/ChatMarkdown";
import { GenUIContext } from "./context";
import { hasGenUI } from "./detect";
import { GenUI } from "./render";
import { useGenUISender } from "./senderStore";

export function GenUIMarkdown({
  threadKey,
  ...props
}: ComponentProps<typeof ChatMarkdown> & { readonly threadKey: string }) {
  const sender = useGenUISender(threadKey);
  if (!hasGenUI(props.text)) return <ChatMarkdown {...props} />;
  return (
    <GenUIContext value={sender}>
      <GenUI source={props.text} streaming={Boolean(props.isStreaming)} />
    </GenUIContext>
  );
}
