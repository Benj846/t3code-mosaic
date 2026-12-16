// @ts-nocheck -- ported from Mosaic, which is not built with noUncheckedIndexedAccess; strict typing is a follow-up.
/**
 * Canvas: model-written HTML in a sandboxed frame with no network and no access to the app. The only
 * way out is postMessage; a message from it is held above the frame until a click on Send, which the
 * untrusted frame cannot make.
 */

import { T, part, plural, useGT } from "gt-react";
import { useEffect, useRef, useState } from "react";
import { useGenUI } from "./context.tsx";

const THEME_VARS = [
  "--bg",
  "--surface",
  "--surface-2",
  "--border",
  "--text",
  "--muted",
  "--accent",
  "--success",
  "--warning",
  "--danger",
  "--info",
  "--font",
  "--mono",
];

const FONT_VARS = new Set(["--font", "--mono"]);

function buildDocument(body: string, theme: "light" | "dark"): string {
  // Colour tokens are light/dark pairs; the frame gets the colour in use now, as
  // a plain value its own scripts can read (for drawing on a <canvas>, say).
  // They are defined on .genui, so that is where they have to be read.
  const host = document.createElement("div");
  host.className = "genui";
  host.style.display = "none";
  const probe = host.appendChild(document.createElement("i"));
  document.body.appendChild(host);
  const cs = getComputedStyle(host);
  const vars = THEME_VARS.map((v) => {
    if (FONT_VARS.has(v)) return `${v}:${cs.getPropertyValue(v).trim()};`;
    probe.style.color = `var(${v})`;
    return `${v}:${getComputedStyle(probe).color};`;
  }).join("");
  host.remove();
  // oxlint-disable-next-line t3code/no-untranslated-copy -- the frame's own document, not copy
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:;">
<style>
:root{${vars}color-scheme:${theme};}
*{box-sizing:border-box}
html,body{margin:0;background:transparent;color:var(--text);font:14px/1.5 var(--font);}
body{padding:14px;}
svg{max-width:100%;}
button{font:inherit;color:var(--text);background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:6px 12px;cursor:pointer}
button:hover{border-color:var(--accent)}
</style>
<script>
window.mosaic={send:function(t){if(navigator.userActivation&&!navigator.userActivation.isActive)return;parent.postMessage({__mosaic:'send',text:String(t)},'*')}};
addEventListener('load',function(){var post=function(){parent.postMessage({__mosaic:'height',height:document.body.offsetHeight},'*')};new ResizeObserver(post).observe(document.body);post()});
</script></head><body>${body}</body></html>`;
}

/** @param bare  The template draws its own title, so it is only used to name the frame. */
export function CanvasView({
  html,
  title,
  bare,
  height,
  streaming,
}: {
  html: string;
  title?: string;
  bare?: boolean;
  height?: number;
  streaming: boolean;
}) {
  const gt = useGT();
  const frame = useRef<HTMLIFrameElement>(null);
  const { send, disabled } = useGenUI();
  const [measured, setMeasured] = useState<number | null>(null);
  /** What the frame asked to send, held until the reader confirms it. */
  const [proposed, setProposed] = useState<string | null>(null);
  // Re-rendering a frame on every token would reload it constantly, so the
  // document is built once the closing tag has arrived.
  const theme = document.documentElement.classList.contains("dark") ? "dark" : "light";
  const srcDoc = streaming ? null : buildDocument(html, theme);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pairs with something outside React: a listener, a timer or the start of a turn
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const data = e.data as { __mosaic?: string; height?: number; text?: string } | null;
      if (data?.__mosaic === "height" && typeof data.height === "number")
        setMeasured(Math.min(Math.max(data.height, 60), 900));
      else if (
        data?.__mosaic === "send" &&
        typeof data.text === "string" &&
        data.text.trim() &&
        !disabled
      )
        setProposed(data.text.slice(0, 4000));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [disabled]);

  // A turn that starts meanwhile makes the held message stale.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pairs with something outside React: a listener, a timer or the start of a turn
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- clears a held message when a turn starts
    if (disabled) setProposed(null);
  }, [disabled]);

  const h = measured ?? height ?? 320;
  const size = html.length.toLocaleString();
  return (
    <div className="g-panel g-canvas">
      {title && !bare && (
        <div className="g-panel-head">
          <span className="g-panel-label">{title}</span>
        </div>
      )}
      {proposed != null && (
        <div
          className="g-canvas-send"
          role="group"
          aria-label={gt`This canvas wants to send a message`}
        >
          <span className="g-canvas-send-label">
            <T>This canvas wants to send:</T>
          </span>
          <q className="g-canvas-send-text">{proposed}</q>
          <button
            type="button"
            className="g-btn g-btn-primary"
            onClick={() => {
              send(proposed);
              setProposed(null);
            }}
          >
            <T context="verb, sends the message to the agent">Send</T>
          </button>
          <button type="button" className="g-btn g-btn-ghost" onClick={() => setProposed(null)}>
            <T>Dismiss</T>
          </button>
        </div>
      )}
      {srcDoc == null ? (
        <div className="g-skeleton g-canvas-wait" style={{ height: height ?? 160 }}>
          {gt`${plural(
            { count: html.length },
            {
              one: part`Drawing… ${{ size }} character`,
              other: part`Drawing… ${{ size }} characters`,
            },
          )}`}
        </div>
      ) : (
        <iframe
          ref={frame}
          title={title || gt`Canvas`}
          sandbox="allow-scripts"
          srcDoc={srcDoc}
          style={{ height: h }}
        />
      )}
    </div>
  );
}
