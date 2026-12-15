// Mosaic: the one route GenUI replies talk to (see packages/genui/src/state.ts for the requests).
import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthTerminalOperateScope,
  ThreadId,
} from "@t3tools/contracts";
import {
  commandKey,
  commandKeys,
  GENUI_STATE_PATH,
  type GenUIRequest,
  type GenUIResponse,
} from "@t3tools/genui/state";
import * as ByteSize from "effect/ByteSize";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";

import { authenticateMediaRequest } from "../auth/http.ts";
import * as ServerConfig from "../config.ts";
import * as ProjectionStoreV2 from "../orchestration-v2/ProjectionStore.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import { GenUIRefusal, GenUIStore, runSource } from "./GenUIStore.ts";

const MAX_BODY_BYTES = 512 * 1024;

const isRefusal = Schema.is(GenUIRefusal);
const refuse = (message: string) => new GenUIRefusal({ message });

/** Runs a store call; its refusals are sentences for the reader, anything else is a fault. */
const attempt = <A>(run: () => A) =>
  Effect.try({
    try: run,
    catch: (cause) => (isRefusal(cause) ? cause : refuse("The change could not be saved.")),
  });

const respond = (body: GenUIResponse, status = 200) =>
  HttpServerResponse.jsonUnsafe(body, { status, headers: { "cache-control": "no-store" } });

/** A refresh runs a shell command as this user, so it needs what a terminal needs. */
const scopeFor = (op: GenUIRequest["op"]) =>
  op === "thread" || op === "board"
    ? AuthOrchestrationReadScope
    : op === "refresh" || op === "refreshPin"
      ? AuthTerminalOperateScope
      : AuthOrchestrationOperateScope;

const readThread = Effect.fn("genui.readThread")(function* (threadId: string) {
  const threads = yield* ProjectionStoreV2.ProjectionStoreV2;
  const projects = yield* ProjectStore.ProjectStoreV2;
  const thread = yield* threads.findThread(ThreadId.make(threadId));
  if (!thread) return yield* refuse("That thread no longer exists.");
  const project = Option.getOrNull(yield* projects.getShell(thread.projectId));
  const cwd = thread.worktreePath ?? project?.workspaceRoot;
  if (!cwd) return yield* refuse("This thread has no project folder.");
  return { threadId: thread.id, projectId: thread.projectId, cwd };
});

/** Only a command the agent already ran and finished in this thread runs again. */
const requireRan = Effect.fn("genui.requireRan")(function* (
  { threadId, cwd }: { readonly threadId: ThreadId; readonly cwd: string },
  source: string,
) {
  const threads = yield* ProjectionStoreV2.ProjectionStoreV2;
  const { turnItems } = yield* threads.getThreadRecords(threadId, ["turnItems"]);
  const ran = turnItems.some(
    (item) =>
      item.type === "command_execution" &&
      item.status === "completed" &&
      commandKeys(item.input, cwd).includes(commandKey(source)),
  );
  if (!ran) return yield* refuse("Only a command the agent already ran in this thread can be run.");
});

const handle = Effect.fn("genui.handle")(function* (request: GenUIRequest, store: GenUIStore) {
  switch (request.op) {
    case "board":
      return { pins: store.pins() } satisfies GenUIResponse;
    case "unpin":
      yield* attempt(() => store.unpin(request.id));
      return { pins: store.pins() } satisfies GenUIResponse;
    case "refreshPin":
      yield* Effect.tryPromise({
        try: () => store.refreshPin(request.id),
        catch: (cause) => (isRefusal(cause) ? cause : refuse("The refresh could not be saved.")),
      });
      return { pins: store.pins() } satisfies GenUIResponse;
  }

  const thread = yield* readThread(String(request.threadId));
  let error: string | undefined;
  switch (request.op) {
    case "thread":
      break;
    case "ui":
      yield* attempt(() => store.setUI(thread.threadId, String(request.id), request.entry));
      break;
    case "approve":
      yield* attempt(() => store.approve(thread.projectId, request.component));
      break;
    case "forget":
      yield* attempt(() => store.forget(thread.projectId, String(request.name)));
      break;
    case "pin":
      if (request.pin.source) yield* requireRan(thread, request.pin.source);
      yield* attempt(() => store.pin(thread.cwd, request.pin));
      break;
    case "refresh": {
      yield* requireRan(thread, request.source);
      const result = yield* Effect.promise(() => runSource(thread.cwd, request.source));
      if (typeof result === "string") error = result;
      else
        yield* attempt(() =>
          store.setRefreshed(
            thread.threadId,
            request.source,
            result,
            String(request.after ?? "").slice(0, 200),
          ),
        );
      break;
    }
    default:
      return yield* refuse("Unknown request.");
  }
  return {
    ...(error === undefined ? {} : { error }),
    thread: {
      cwd: thread.cwd,
      ...store.thread(thread.threadId),
      components: store.components(thread.projectId),
    },
    pins: store.pins(),
  } satisfies GenUIResponse;
});

export const layer = HttpRouter.add(
  "POST",
  GENUI_STATE_PATH,
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    // The session cookie rides along on a form post from any page; a JSON body needs a CORS preflight.
    if (!request.headers["content-type"]?.startsWith("application/json"))
      return respond({ error: "The request must be JSON." }, 415);
    const body = (yield* request.json.pipe(
      Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(MAX_BODY_BYTES)),
    )) as unknown as GenUIRequest;
    yield* authenticateMediaRequest(scopeFor(body?.op));
    const config = yield* ServerConfig.ServerConfig;
    return respond(yield* handle(body, new GenUIStore(config.stateDir)));
  }).pipe(
    Effect.catchTags({
      GenUIRefusal: (error) => Effect.succeed(respond({ error: error.message }, 400)),
      HttpServerError: () => Effect.succeed(respond({ error: "The request was not valid." }, 400)),
    }),
  ),
);
