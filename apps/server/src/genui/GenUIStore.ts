// Mosaic: what GenUI replies keep between turns, as small JSON files under <state>/genui.
// Plain synchronous files on purpose: the Claude adapter reads them while it builds a message, and
// nothing here belongs in T3's event log or database.
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- see above; no Effect service is involved
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import {
  checkComponent,
  stateDigest,
  type CustomComponent,
  type Pin,
  type RefreshEntry,
  type UIStateEntry,
} from "@t3tools/genui/state";
import * as Schema from "effect/Schema";

const REFRESH_TIMEOUT_MS = 30_000;
const REFRESH_MAX_OUTPUT = 1024 * 1024;
const MAX_STATE_BYTES = 64 * 1024;
const MAX_PIN_BYTES = 256 * 1024;
const MAX_PINS = 200;
const MAX_COMPONENTS = 40;

/** Why a request was refused, in a sentence the reader sees as it is. */
export class GenUIRefusal extends Schema.TaggedError<GenUIRefusal>()("GenUIRefusal", {
  message: Schema.String,
}) {}

const refusal = (message: string) => new GenUIRefusal({ message });

interface ThreadFile {
  ui: Record<string, UIStateEntry>;
  refreshed: Record<string, RefreshEntry>;
}

type Props = Record<string, unknown>;
const isProps = (v: unknown): v is Props =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export class GenUIStore {
  private readonly dir: string;

  constructor(stateDir: string) {
    this.dir = NodePath.join(stateDir, "genui");
  }

  // Ids come from clients, so a file name is a hash of one and never the id itself.
  private file(kind: string, id: string) {
    const name = NodeCrypto.createHash("sha256").update(id).digest("hex").slice(0, 24);
    return NodePath.join(this.dir, kind, `${name}.json`);
  }

  private read<T>(file: string, empty: T): T {
    try {
      return JSON.parse(NodeFS.readFileSync(file, "utf8")) as T;
    } catch {
      return empty;
    }
  }

  private write(file: string, value: unknown) {
    NodeFS.mkdirSync(NodePath.dirname(file), { recursive: true });
    NodeFS.writeFileSync(`${file}.tmp`, JSON.stringify(value));
    NodeFS.renameSync(`${file}.tmp`, file);
  }

  thread(threadId: string): ThreadFile {
    const saved = this.read<Partial<ThreadFile>>(this.file("threads", threadId), {});
    return { ui: saved.ui ?? {}, refreshed: saved.refreshed ?? {} };
  }

  setUI(threadId: string, id: string, entry: UIStateEntry) {
    const state = this.thread(threadId);
    state.ui[id.slice(0, 80)] = {
      value: entry.value,
      summary: String(entry.summary ?? "").slice(0, 2000),
      component: String(entry.component ?? "").slice(0, 40),
    };
    if (JSON.stringify(state.ui).length > MAX_STATE_BYTES)
      throw refusal("This thread already keeps too much component state.");
    this.write(this.file("threads", threadId), state);
  }

  setRefreshed(threadId: string, source: string, props: Props, after: string) {
    const state = this.thread(threadId);
    state.refreshed[source] = { props, at: Date.now(), after };
    this.write(this.file("threads", threadId), state);
  }

  components(projectId: string): CustomComponent[] {
    const saved = this.read<CustomComponent[]>(this.file("components", projectId), []);
    return saved.filter((c) => checkComponent(c) === null);
  }

  approve(projectId: string, def: CustomComponent) {
    const problem = checkComponent(def);
    if (problem) throw refusal(problem);
    const rest = this.components(projectId).filter((c) => c.name !== def.name);
    if (rest.length >= MAX_COMPONENTS)
      throw refusal(`This project already has ${MAX_COMPONENTS} components.`);
    const { name, props, brief, template } = def;
    this.write(this.file("components", projectId), [...rest, { name, props, brief, template }]);
  }

  forget(projectId: string, name: string) {
    this.write(
      this.file("components", projectId),
      this.components(projectId).filter((c) => c.name !== name),
    );
  }

  private get pinsFile() {
    return NodePath.join(this.dir, "pins.json");
  }

  pins(): Pin[] {
    return this.read<Pin[]>(this.pinsFile, []);
  }

  pin(cwd: string, init: Pick<Pin, "title" | "name" | "props" | "raw" | "source">) {
    const pins = this.pins();
    if (pins.length >= MAX_PINS)
      throw refusal(`The board holds at most ${MAX_PINS} pins. Remove one first.`);
    if (!isProps(init.props) || typeof init.name !== "string")
      throw refusal("There is nothing to pin.");
    if (JSON.stringify(init.props).length + (init.raw?.length ?? 0) > MAX_PIN_BYTES)
      throw refusal("This component is too large to pin.");
    const { name, props, raw, source } = init;
    this.write(this.pinsFile, [
      {
        id: NodeCrypto.randomUUID(),
        title: String(init.title || name).slice(0, 120),
        cwd,
        name,
        props,
        ...(raw === undefined ? {} : { raw }),
        ...(source === undefined ? {} : { source }),
        updatedAt: Date.now(),
      } satisfies Pin,
      ...pins,
    ]);
  }

  unpin(id: string) {
    this.write(
      this.pinsFile,
      this.pins().filter((p) => p.id !== id),
    );
  }

  /** Runs a pin's command again. A failure is kept on the pin, so every window shows it. */
  async refreshPin(id: string) {
    const pin = this.pins().find((p) => p.id === id);
    if (!pin?.source) throw refusal("This pin has no command to run again.");
    const result = await runSource(pin.cwd, pin.source);
    // Read again: another pin may have changed while the command ran.
    this.write(
      this.pinsFile,
      this.pins().map((p): Pin => {
        if (p.id !== id) return p;
        const { error: _error, ...rest } = p;
        return typeof result === "string"
          ? { ...rest, error: result }
          : { ...rest, props: { ...p.props, ...result }, updatedAt: Date.now() };
      }),
    );
  }
}

/** Reads what a source command printed: one JSON object of props, or a sentence saying what is wrong. */
export function parseSourceOutput(stdout: string): Props | string {
  const text = stdout.trim();
  if (!text) return "The command printed nothing. It must print one JSON object of props.";
  try {
    const value: unknown = JSON.parse(text);
    if (isProps(value)) return value;
  } catch {
    return `The command did not print JSON. It printed: ${text.slice(0, 200)}`;
  }
  return 'The command must print a JSON object such as {"rows": [...]}.';
}

/**
 * Runs a component's `source` command. Callers must have checked that it is a command the agent
 * already ran in the thread, and that a person asked for this run.
 */
export function runSource(cwd: string, source: string): Promise<Props | string> {
  return new Promise((resolve) => {
    NodeChildProcess.exec(
      source,
      { cwd, timeout: REFRESH_TIMEOUT_MS, maxBuffer: REFRESH_MAX_OUTPUT, windowsHide: true },
      (error, stdout, stderr) => {
        if (!error) return resolve(parseSourceOutput(stdout));
        resolve(
          error.killed
            ? `The command took longer than ${REFRESH_TIMEOUT_MS / 1000} seconds and was stopped.`
            : `The command failed: ${(stderr || error.message).trim().slice(0, 300)}`,
        );
      },
    );
  });
}

type AppContext = ReadonlyArray<{ readonly key: string; readonly text: string }>;

/**
 * Adds what the reader set, and the project's components, to the notes the Claude adapter sends with
 * a message. The adapter leaves out a note the agent has already seen and sends it again after
 * compaction, so this always gives the full current state.
 */
export function withGenUIContext<T extends AppContext[number]>(
  appContext: ReadonlyArray<T> | undefined,
  input: {
    readonly attachmentsDir: string;
    readonly threadId: string;
    readonly projectId: string | null | undefined;
  },
): ReadonlyArray<T | AppContext[number]> {
  const notes = appContext ?? [];
  const store = new GenUIStore(NodePath.dirname(input.attachmentsDir));
  const text = stateDigest({
    ...store.thread(input.threadId),
    components: input.projectId ? store.components(input.projectId) : [],
  });
  return text ? [...notes, { key: "t3_code_components", text }] : notes;
}
