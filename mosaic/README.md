# Mosaic (generative UI) on T3 Code

Replies that contain Mosaic component tags (`<Stat />`, `<Chart />`, `<Choices>` …) render as
interactive widgets in the T3 Code chat. Plain replies keep T3's markdown renderer.

## What is where

New files (no merge conflicts possible):

| Path | Role |
|---|---|
| `packages/genui/` | Component catalog, express-mode signatures, and the prompt builder (shared by server and web) |
| `apps/web/src/genui/` | Streaming parser, renderers for every catalog component, scoped CSS, `GenUIMarkdown`, the send bridge, tests |
| `mosaic/` | This file and `update.sh` |

Edits to upstream files (the only places a core update can conflict). Each is a few lines:

| File | Change |
|---|---|
| `apps/web/src/components/chat/TimelineAssistantRows.tsx` | Assistant replies use `<GenUIMarkdown threadKey=…>` instead of `<ChatMarkdown>` |
| `apps/web/src/components/ChatView.tsx` | One `useGenUISendBridge({ … })` call right after `onSend` is created |
| `apps/web/src/components/chat/useComposerSend.ts` | `keepDraft` option so a widget's button does not clear or overwrite the user's draft |
| `apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts` | Adds `buildGenUIPrompt("express")` to Claude's appended system prompt |
| `apps/web/package.json`, `apps/server/package.json`, `pnpm-lock.yaml` | `@t3tools/genui` workspace dependency (web also `highlight.js`) |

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

Almost always one of the four small edits above. Re-apply the intent, not the text:

- `TimelineAssistantRows.tsx`: the assistant reply must render through `GenUIMarkdown`
  (pass `threadKey={ctx.routeThreadKey}`); the user's own messages stay on `ChatMarkdown`.
- `ChatView.tsx`: call `useGenUISendBridge({ routeThreadKey, isWorking, onSend, composerRef })`
  after `onSend` exists.
- `useComposerSend.ts`: `detachedOverride.keepDraft === true` must skip the three draft-clearing or
  restoring places (`sendsDraft`, the clear after dispatch, the restore on failure).
- `ClaudeAdapterV2.ts`: keep `buildGenUIPrompt("express")` in the `append` array.

Then `git add <files> && git rebase --continue && mosaic/update.sh --check`.

If `check` reports type errors in `apps/web/src/genui/`, upstream changed something these files use
(`ChatMarkdown` props, `useComposerSend`'s `onSend` signature, `ChatComposerHandle`). The bridge and
`GenUIMarkdown` are the only non-test genui files that import T3 internals (the browser test imports `test/render`).

## Known gaps

- `apps/web/src/genui/*` carries `// @ts-nocheck` (ported from a project without
  `noUncheckedIndexedAccess`). The files that touch T3 internals are fully typed.
- Lint (`vp lint`) was not run on this customization.
