# Mosaic (generative UI) on T3 Code

Replies that contain Mosaic component tags (`<Stat />`, `<Chart />`, `<Choices>` …) render as
interactive widgets in the T3 Code chat. Plain replies keep T3's markdown renderer.

What a reply can do beyond drawing:

- **It remembers.** Ticks, form values and slider positions are saved with the thread and told to the
  agent with the next message. The agent changes an earlier component with `<Update id="…" />`.
- **It stays current.** A component with a `source` command offers Refresh. The server only runs a
  command the agent already ran in that thread, and the window asks the first time.
- **It can be pinned.** Pin puts it on the Board (sidebar, bottom).
- **It can leave.** Export saves a reply as one HTML file.
- **It can grow.** `<NewComponent>` proposes a component for the project; it exists once the user adds it.

## What is where

New files (no merge conflicts possible):

| Path                     | Role                                                                                                                                                            |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/genui/`        | Component catalog, express-mode signatures, and the prompt builder (shared by server and web)                                                                   |
| `apps/web/src/genui/`    | Streaming parser, renderers for every catalog component, scoped CSS, `GenUIMarkdown`, the send bridge, saved state (`threadState.ts`), the Board, export, tests |
| `apps/server/src/genui/` | `GenUIStore.ts` (JSON files under `<state dir>/genui`, running a `source`, the note for the agent) and `http.ts` (`POST /api/genui`)                            |
| `mosaic/`                | This file, `update.sh`, and the widgets' translations (`translations.json`, `apply-translations.mjs`)                                                           |

Edits to upstream files (the only places a core update can conflict). Each is a few lines:

| File                                                                  | Change                                                                                                                                                                              |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web/src/components/chat/TimelineAssistantRows.tsx`              | Assistant replies use `<GenUIMarkdown threadKey=…>` instead of `<ChatMarkdown>`                                                                                                     |
| `apps/web/src/components/ChatView.tsx`                                | One `useGenUISendBridge({ … })` call right after `onSend` is created; `turnItems` gives it the thread's items                                                                       |
| `apps/web/src/components/sidebar/SidebarChrome.tsx`                   | The Board item (`useGenUIBoardEntry`)                                                                                                                                               |
| `apps/web/src/routes/__root.tsx`                                      | `<GenUIBoard />`, the Board's dialog                                                                                                                                                |
| `apps/server/src/server.ts`                                           | `GenUIHttp.layer` in the route list                                                                                                                                                 |
| `vite.config.ts`                                                      | `apps/web/src/genui/**` is left out of `shadcn/no-unknown-classes` (one `excludeFiles` line): the widgets use their own `g-*` classes                                               |
| `apps/web/src/i18n/translations/*.json`                               | The widgets' strings in every language, appended at the end of each catalog; `mosaic/translations.json` keeps a copy and `mosaic/apply-translations.mjs` puts them back             |
| `apps/web/src/components/chat/useComposerSend.ts`                     | `keepDraft` option so a widget's button does not clear or overwrite the user's draft                                                                                                |
| `apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts`        | Adds `buildGenUIPrompt("express")` to Claude's appended system prompt, and wraps both `appContext` values in `withGenUIContext` (what the reader set, the project's own components) |
| `apps/web/package.json`, `apps/server/package.json`, `pnpm-lock.yaml` | `@t3tools/genui` workspace dependency (web also `highlight.js`)                                                                                                                     |

Only the **Claude** provider receives the prompt. Codex threads keep working but show no widgets.

## Branches

- `main` mirrors `upstream/main` and only ever fast-forwards.
- `mosaic-genui` is two commits on top of it: (1) new files and dependencies, (2) wiring into upstream files.

Add your own fork as `origin` if you want to push: `git remote add origin <your fork URL>`,
then `git push --force-with-lease origin mosaic-genui` after each update (the rebase rewrites it).

## Updating T3 core

```sh
mosaic/update.sh
```

It tags a backup, fast-forwards `main`, rebases `mosaic-genui`, regenerates a conflicting
`pnpm-lock.yaml` by itself, then verifies: patch anchors exist, no type errors in Mosaic-owned files,
GenUI unit tests, every catalog sample rendered in a real browser, and the Claude prompt test.
`mosaic/update.sh --check` runs only the verification.

Undo an update: `git checkout mosaic-genui && git reset --hard <backup tag the script printed>`.

### If the rebase stops on a conflict

Almost always one of the small edits above. Re-apply the intent, not the text:

- `TimelineAssistantRows.tsx`: the assistant reply must render through `GenUIMarkdown`
  (pass `threadKey={ctx.routeThreadKey}`); the user's own messages stay on `ChatMarkdown`.
- `ChatView.tsx`: call `useGenUISendBridge({ routeThreadKey, isWorking, onSend, composerRef, turnItems })`
  after `onSend` exists; `turnItems` is `serverVisibleTurnItems`.
- `SidebarChrome.tsx`, `__root.tsx`, `server.ts`: one import and one element each; put them back next to
  their neighbours.
- `vite.config.ts`: keep the `excludeFiles` entry for `apps/web/src/genui/**` on `shadcn/no-unknown-classes`, or the commit hook fails on the widgets' own `g-*` classes.
- `apps/web/src/i18n/translations/*.json`: take upstream's files, then run `vp run i18n:generate` in `apps/web`, `node mosaic/apply-translations.mjs` and `vp fmt apps/web/src/i18n`. `vp run i18n:check` must pass.
- `useComposerSend.ts`: `detachedOverride.keepDraft === true` must skip the three draft-clearing or
  restoring places (`sendsDraft`, the clear after dispatch, the restore on failure).
- `ClaudeAdapterV2.ts`: keep `buildGenUIPrompt("express")` in the `append` array, and
  `withGenUIContext(turnInput.appContext, …)` where a new turn and a steer read their app context.

Then `git add <files> && git rebase --continue && mosaic/update.sh --check`.

If `check` reports type errors in `apps/web/src/genui/`, upstream changed something these files use
(`ChatMarkdown` props, `useComposerSend`'s `onSend` signature, `ChatComposerHandle`). The bridge,
`GenUIMarkdown`, `threadState.ts` and `GenUIBoard.tsx` are the non-test genui files that import T3 internals.

## Known gaps

- `apps/web/src/genui/*` carries `// @ts-nocheck` (ported from a project without
  `noUncheckedIndexedAccess`). The files that touch T3 internals are fully typed.
- The widgets keep their own CSS (`genui.css`) instead of Tailwind classes, so `shadcn/no-unknown-classes` skips them. Hover text on chart marks is the native `title`, not T3's `Tooltip`.
- Only Claude is told what the reader set, like the prompt.
- Refresh, pin and approve need a connection allowed to run commands; a read-only guest sees the values only.
- The Board and saved state belong to one environment; they do not move with a thread handed to another machine.
