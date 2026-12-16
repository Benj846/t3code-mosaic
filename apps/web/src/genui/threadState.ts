// Mosaic: what GenUI replies keep between turns, as this window knows it. The server holds it
// (apps/server/src/genui); every request answers with the state after it, so there is no second copy
// to merge.
import {
  resolveDeviceHubAccess,
  withDeviceHubQuery,
} from "@t3tools/client-runtime/state/deviceHubAccess";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts";
import {
  GENUI_STATE_PATH,
  type GenUIRequest,
  type GenUIResponse,
  type Pin,
  type ThreadGenUIState,
  type UIStateEntry,
} from "@t3tools/genui/state";
import { msg } from "gt-react";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { useSyncExternalStore } from "react";
import { Atom, AtomRegistry } from "effect/reactivity";

import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { m } from "../i18n/messages";
import { environmentSession } from "../state/session";
import type { Patches } from "./patches.ts";

/** What the thread's own items say: finished replies and the commands that ran. */
export interface ThreadFacts {
  readonly replies: ReadonlyArray<{ readonly id: string; readonly text: string }>;
  readonly commands: ReadonlySet<string>;
  readonly patches: Patches;
  readonly ids: ReadonlySet<string>;
}

export interface GenUIThread {
  readonly saved: ThreadGenUIState | null;
  readonly facts: ThreadFacts;
  /** Commands being refreshed, and why the last refresh of one failed. */
  readonly busy: ReadonlySet<string>;
  readonly errors: Readonly<Record<string, string>>;
}

const NO_FACTS: ThreadFacts = { replies: [], commands: new Set(), patches: {}, ids: new Set() };
const EMPTY: GenUIThread = { saved: null, facts: NO_FACTS, busy: new Set(), errors: {} };
const NO_PINS: ReadonlyArray<Pin> = [];

const threads = new Map<string, GenUIThread>();
const boards = new Map<string, ReadonlyArray<Pin>>();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const emit = () => {
  for (const listener of listeners) listener();
};

export const readGenUIThread = (threadKey: string) => threads.get(threadKey) ?? EMPTY;

function patchThread(threadKey: string, patch: Partial<GenUIThread>) {
  threads.set(threadKey, { ...readGenUIThread(threadKey), ...patch });
  emit();
}

export function useGenUIThread(threadKey: string): GenUIThread {
  return useSyncExternalStore(
    subscribe,
    () => readGenUIThread(threadKey),
    () => EMPTY,
  );
}

export function useGenUIPins(environmentId: EnvironmentId | null): ReadonlyArray<Pin> {
  return useSyncExternalStore(
    subscribe,
    () => (environmentId && boards.get(environmentId)) || NO_PINS,
    () => NO_PINS,
  );
}

export function setGenUIFacts(threadKey: string, facts: ThreadFacts) {
  patchThread(threadKey, { facts });
}

// ── Requests ────────────────────────────────────────────────────────────────

const accessAtom = Atom.family((environmentId: EnvironmentId) =>
  connectionAtomRuntime
    .atom((get) => {
      const prepared = Option.getOrNull(
        get(environmentSession.preparedConnectionValueAtom(environmentId)),
      );
      if (prepared === null) return Effect.never;
      return resolveDeviceHubAccess({ prepared, hubBasePath: GENUI_STATE_PATH });
    })
    .pipe(Atom.setIdleTTL(60_000), Atom.withLabel(`genui-access:${environmentId}`)),
);

const readAccess = (environmentId: EnvironmentId) =>
  Effect.runPromise(
    AtomRegistry.getResult(appAtomRegistry, accessAtom(environmentId), {
      suspendOnWaiting: true,
    }).pipe(
      Effect.timeout("10 seconds"),
      Effect.orElseSucceed(() => null),
    ),
  );

async function request(
  environmentId: EnvironmentId,
  body: GenUIRequest,
  renewed = false,
): Promise<GenUIResponse> {
  try {
    const access = await readAccess(environmentId);
    if (!access) return { error: m(msg("T3 Code is not connected to this environment.")) };
    const response = await fetch(withDeviceHubQuery(access.httpBase, access), {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: access.credentials ? "include" : "same-origin",
      body: JSON.stringify(body),
    });
    // The ticket a remote connection signs its requests with is short-lived.
    if (response.status === 401 && !renewed) {
      appAtomRegistry.refresh(accessAtom(environmentId));
      return request(environmentId, body, true);
    }
    const answer = (await response.json()) as GenUIResponse;
    if (!response.ok && !answer.error)
      return {
        error:
          response.status === 403
            ? m(msg("This connection is not allowed to do that."))
            : m(msg("The request failed.")),
      };
    if (answer.pins) {
      boards.set(environmentId, answer.pins);
      emit();
    }
    return answer;
  } catch {
    return { error: m(msg("T3 Code could not reach this environment.")) };
  }
}

/** Sends a request about a thread and keeps the state it answers with. Returns why it failed, if it did. */
async function threadRequest(
  threadKey: string,
  make: (threadId: string) => GenUIRequest,
): Promise<string | undefined> {
  const ref = parseScopedThreadKey(threadKey);
  if (!ref) return m(msg("This thread has not started yet."));
  const answer = await request(ref.environmentId, make(ref.threadId));
  if (answer.thread) patchThread(threadKey, { saved: answer.thread });
  return answer.error;
}

export const genui = {
  /** Tries again for a while: a thread is often opened while its server is still starting or reconnecting. */
  async load(threadKey: string) {
    for (const wait of [1_000, 3_000, 10_000, 30_000, 0]) {
      const error = await threadRequest(threadKey, (threadId) => ({ op: "thread", threadId }));
      if (error === undefined || wait === 0) return;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  },

  setUI(threadKey: string, id: string, entry: UIStateEntry) {
    const { saved } = readGenUIThread(threadKey);
    if (saved) patchThread(threadKey, { saved: { ...saved, ui: { ...saved.ui, [id]: entry } } });
    return threadRequest(threadKey, (threadId) => ({ op: "ui", threadId, id, entry }));
  },

  async refresh(threadKey: string, source: string) {
    const before = readGenUIThread(threadKey);
    if (before.busy.has(source)) return;
    patchThread(threadKey, { busy: new Set([...before.busy, source]) });
    const after = before.facts.replies.at(-1)?.id ?? "";
    const error = await threadRequest(threadKey, (threadId) => ({
      op: "refresh",
      threadId,
      source,
      after,
    }));
    const now = readGenUIThread(threadKey);
    const { [source]: _old, ...errors } = now.errors;
    patchThread(threadKey, {
      busy: new Set([...now.busy].filter((s) => s !== source)),
      errors: error === undefined ? errors : { ...errors, [source]: error },
    });
  },

  pin: (threadKey: string, pin: Extract<GenUIRequest, { op: "pin" }>["pin"]) =>
    threadRequest(threadKey, (threadId) => ({ op: "pin", threadId, pin })),

  approve: (threadKey: string, component: Extract<GenUIRequest, { op: "approve" }>["component"]) =>
    threadRequest(threadKey, (threadId) => ({ op: "approve", threadId, component })),

  forget: (threadKey: string, name: string) =>
    threadRequest(threadKey, (threadId) => ({ op: "forget", threadId, name })),

  loadBoard: (environmentId: EnvironmentId) => request(environmentId, { op: "board" }),
  unpin: (environmentId: EnvironmentId, id: string) => request(environmentId, { op: "unpin", id }),
  refreshPin: (environmentId: EnvironmentId, id: string) =>
    request(environmentId, { op: "refreshPin", id }),
};
