// Mosaic: the board. Components pinned from a thread; each keeps its own props, so it stays after
// the thread is gone.
import type { EnvironmentId } from "@t3tools/contracts";
import type { Pin } from "@t3tools/genui/state";
import { T, useGT } from "gt-react";
import { LayoutDashboardIcon } from "lucide-react";
import { useEffect, useState } from "react";

import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../components/ui/dialog";
import { usePrimaryEnvironmentId } from "../state/environments";
import { closeGenUIBoard, openGenUIBoard, useOpenGenUIBoard } from "./boardStore";
import { GenUIContext, type GenUIContextValue } from "./context";
import { LiveBar } from "./live";
import { renderNodes } from "./render";
import { genui, useGenUIPins } from "./threadState";

const READ_ONLY: GenUIContextValue = { send: () => {}, disabled: true };

function PinCard({
  pin,
  environmentId,
  onError,
}: {
  readonly pin: Pin;
  readonly environmentId: EnvironmentId;
  readonly onError: (error: string | undefined) => void;
}) {
  const gt = useGT();
  const [busy, setBusy] = useState(false);
  const node = {
    type: "element" as const,
    name: pin.name,
    props: pin.props,
    children: [],
    streaming: false,
    pending: false,
    ...(pin.raw === undefined ? {} : { raw: pin.raw }),
  };
  const run = async (request: Promise<{ error?: string }>) => {
    setBusy(true);
    onError((await request).error);
    setBusy(false);
  };
  return (
    <section className="g-card g-pin">
      <header className="g-pin-head">
        <div>
          <div className="g-card-title">{pin.title}</div>
          <div className="g-live-time">{pin.cwd}</div>
        </div>
        <button
          type="button"
          className="g-btn g-btn-ghost"
          disabled={busy}
          onClick={() => {
            if (confirm(gt`Remove “${{ title: pin.title }}” from the board?`))
              void run(genui.unpin(environmentId, pin.id));
          }}
        >
          <T context="verb, takes a component off the board">Remove</T>
        </button>
      </header>
      <div className="g-flow">{renderNodes([node])}</div>
      {pin.source === undefined ? null : (
        <LiveBar
          source={pin.source}
          canPin={false}
          what={{ title: pin.title, name: pin.name, props: pin.props }}
          live={{
            cwd: pin.cwd,
            busy,
            at: pin.updatedAt,
            pinned: true,
            refresh: () => void run(genui.refreshPin(environmentId, pin.id)),
            pin: () => {},
            ...(pin.error === undefined ? {} : { error: pin.error }),
          }}
        />
      )}
    </section>
  );
}

function BoardContent({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const pins = useGenUIPins(environmentId);
  const [error, setError] = useState<string>();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- another window may have pinned something since
  useEffect(() => {
    void genui.loadBoard(environmentId).then((answer) => setError(answer.error));
  }, [environmentId]);
  return (
    <GenUIContext value={READ_ONLY}>
      <div className="genui">
        {error === undefined ? null : (
          <p className="g-live-error" role="alert">
            {error}
          </p>
        )}
        {pins.length === 0 ? (
          <p className="g-live-time">
            <T>
              Nothing is pinned yet. When a reply has a table or chart with a Refresh button, Pin
              keeps it here.
            </T>
          </p>
        ) : (
          <div className="g-board-pins">
            {pins.map((pin) => (
              <PinCard key={pin.id} pin={pin} environmentId={environmentId} onError={setError} />
            ))}
          </div>
        )}
      </div>
    </GenUIContext>
  );
}

/** Mounted once, at the root. */
export function GenUIBoard() {
  const environmentId = useOpenGenUIBoard();
  return (
    <Dialog
      open={environmentId !== null}
      onOpenChange={(open) => {
        if (!open) closeGenUIBoard();
      }}
    >
      <DialogPopup className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>
            <T context="noun, the page of pinned tables and charts">Board</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              Tables and charts you pinned from a thread. Refresh runs the command the agent ran, in
              its project folder.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {environmentId === null ? null : <BoardContent environmentId={environmentId} />}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}

/** What the sidebar's entry needs; it draws the button itself, like its other entries. */
export function useGenUIBoardEntry() {
  const gt = useGT();
  const environmentId = usePrimaryEnvironmentId();
  return environmentId === null
    ? null
    : {
        icon: <LayoutDashboardIcon />,
        label: gt({ context: "noun, the page of pinned tables and charts" })`Board`,
        open: () => openGenUIBoard(environmentId),
      };
}
