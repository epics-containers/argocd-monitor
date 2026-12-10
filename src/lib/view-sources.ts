// Turning a view's exec sources into one terminal command, and its output
// back into records. Everything here is pure, so it is tested against output
// captured from real pods.

import { stripAnsi } from "@/lib/ansi";

/** A field value of a parsed record. */
export type FieldValue = string | number | boolean | string[] | undefined;
export type ViewRecord = Record<string, FieldValue>;

export const PARSERS = ["json", "kv", "lines", "git-status"] as const;
export type ParserName = (typeof PARSERS)[number];

export interface ExecSpec {
  name: string;
  /** The command with its placeholders already resolved. */
  command: string;
}

/**
 * Per-repo snippet behind the `{git-status}` placeholder. It expects `$r` to
 * hold a directory with a trailing slash (from `for r in <dir>/*\/`) and skips
 * directories that are not git repos. Read-only: `safe.directory` avoids the
 * dubious-ownership refusal without writing git config, core.fsmonitor=false
 * stops a repo's own config from running an fsmonitor hook, and the wrapper
 * sets GIT_OPTIONAL_LOCKS=0 so `git status` does not even refresh the index.
 */
export const GIT_STATUS_SNIPPET =
  `[ -e "$r.git" ] || continue; printf '@@%s %s\\n' REPO "$r"; ` +
  `git -c safe.directory='*' -c core.fsmonitor=false -C "$r" status --porcelain=v2 --branch 2>&1; ` +
  `git -c safe.directory='*' -c core.fsmonitor=false -C "$r" log -1 --format='@@HEAD %H %cI %s' 2>&1; ` +
  `git -c safe.directory='*' -c core.fsmonitor=false -C "$r" remote get-url origin 2>&1 | sed 's/^/@@REMOTE /'`;

/**
 * The single line sent to the pod's shell: every exec source, each between its own
 * markers, then a DONE marker and `exit`. Markers are printed with
 * `printf '%s'` so the terminal's echo of this line never contains them.
 */
export function wrapExecSources(sources: ExecSpec[]): string {
  // No history file: nothing of the session is written to the pod.
  const parts = ["unset HISTFILE", "export GIT_OPTIONAL_LOCKS=0"];
  for (const s of sources) {
    parts.push(
      `printf '@@%s %s\\n' BEGIN ${s.name}`,
      `( ${s.command} ) 2>&1`,
      `printf '\\n@@%s %s\\n' END ${s.name}`,
    );
  }
  parts.push("printf '@@%s\\n' DONE", "exit");
  return parts.join("; ") + "\n";
}

/** Terminal output as plain lines: escape sequences and carriage returns gone. */
export function stripTerminal(raw: string): string {
  return stripAnsi(raw).replace(/\r/g, "");
}

/** True once the wrapped command has printed its DONE marker. */
export function isComplete(raw: string): boolean {
  return /(^|\n)@@DONE(\n|$)/.test(stripTerminal(raw));
}

/** Each exec source's output lines, between its BEGIN and END markers. A source
 *  whose markers are missing maps to an Error. */
export function splitExecOutputs(
  raw: string,
  names: string[],
): Record<string, string[] | Error> {
  const lines = stripTerminal(raw).split("\n");
  const out: Record<string, string[] | Error> = {};
  for (const name of names) {
    const begin = lines.indexOf(`@@BEGIN ${name}`);
    const end = begin < 0 ? -1 : lines.indexOf(`@@END ${name}`, begin);
    out[name] =
      begin < 0 || end < 0
        ? new Error(`no output from source "${name}"`)
        : lines.slice(begin + 1, end);
  }
  return out;
}

function parseJson(lines: string[]): ViewRecord[] {
  const text = lines.join("\n").trim();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`not JSON: ${firstLine(text)}`);
  }
  const items = Array.isArray(data) ? data : [data];
  if (!items.every((i) => i && typeof i === "object" && !Array.isArray(i))) {
    throw new Error("JSON is not an object or an array of objects");
  }
  return (items as Record<string, unknown>[]).map((i) => {
    const r: ViewRecord = {};
    for (const [k, v] of Object.entries(i)) r[k] = toField(v);
    return r;
  });
}

function toField(v: unknown): FieldValue {
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  if (Array.isArray(v)) return v.map((x) => (typeof x === "string" ? x : JSON.stringify(x)));
  if (v === null || v === undefined) return undefined;
  return JSON.stringify(v);
}

function parseKv(lines: string[]): ViewRecord[] {
  const r: ViewRecord = {};
  for (const line of lines) {
    const i = line.indexOf("=");
    if (i > 0) r[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return [r];
}

function parseLines(lines: string[]): ViewRecord[] {
  return lines.filter((l) => l.trim()).map((value) => ({ value }));
}

function firstLine(s: string): string {
  return s.split("\n")[0].slice(0, 120);
}

interface GitRepo {
  name: string;
  path: string;
  branch?: string;
  detached: boolean;
  oid?: string;
  commit?: string;
  commitDate?: string;
  subject?: string;
  upstream?: string;
  ahead?: number;
  behind?: number;
  remote?: string;
  changed: string[];
  untracked: string[];
  errors: string[];
}

// `git status --porcelain=v2` changed-entry lines: the path follows a fixed
// number of space-separated fields, and may itself contain spaces.
const FIELDS_BEFORE_PATH: Record<string, number> = { "1": 8, "2": 9, u: 10 };

function changedPath(line: string): string {
  const n = FIELDS_BEFORE_PATH[line[0]];
  let i = 0;
  for (let k = 0; k < n && i >= 0; k++) i = line.indexOf(" ", i + 1);
  const path = i < 0 ? line : line.slice(i + 1);
  // Renames: "<path>\t<origPath>"
  return path.split("\t")[0];
}

/** A URL without its `user:password@` part. */
export function stripUserinfo(url: string): string {
  return url.replace(/^(\w[\w+.-]*:\/\/)[^@/]+@/, "$1");
}

/** Records from the `{git-status}` snippet's output, one per repo. */
export function parseGitStatus(lines: string[]): ViewRecord[] {
  const repos: GitRepo[] = [];
  let cur: GitRepo | undefined;
  const addError = (e: string) => {
    if (cur && e.trim() && !cur.errors.includes(e.trim())) cur.errors.push(e.trim());
  };
  for (const line of lines) {
    if (line.startsWith("@@REPO ")) {
      const path = line.slice(7);
      cur = {
        name: path.replace(/\/+$/, "").split("/").pop() ?? path,
        path,
        detached: false,
        changed: [],
        untracked: [],
        errors: [],
      };
      repos.push(cur);
    } else if (!cur) {
      continue;
    } else if (line.startsWith("@@HEAD ")) {
      const [sha, date, ...subject] = line.slice(7).split(" ");
      Object.assign(cur, { commit: sha, commitDate: date, subject: subject.join(" ") });
    } else if (line.startsWith("@@REMOTE ")) {
      const v = line.slice(9).trim();
      // A missing origin is normal for a local repo, not an error.
      if (/^error: No such remote/.test(v)) continue;
      // Drop credentials from URLs such as https://user:token@host/repo.
      if (!cur.remote && v && !/\s/.test(v) && !/^(fatal|error):/.test(v)) cur.remote = stripUserinfo(v);
      else addError(v);
    } else if (line.startsWith("# branch.oid ")) {
      cur.oid = line.slice(13);
    } else if (line.startsWith("# branch.head ")) {
      const head = line.slice(14);
      cur.detached = head === "(detached)";
      cur.branch = cur.detached ? undefined : head;
    } else if (line.startsWith("# branch.upstream ")) {
      cur.upstream = line.slice(18);
    } else if (line.startsWith("# branch.ab ")) {
      const [a, b] = line.slice(12).split(" ");
      cur.ahead = Math.abs(Number(a));
      cur.behind = Math.abs(Number(b));
    } else if (line.startsWith("# ")) {
      continue; // other headers, e.g. # stash
    } else if (line.startsWith("? ")) {
      cur.untracked.push(line.slice(2));
    } else if (line[0] in FIELDS_BEFORE_PATH && line[1] === " ") {
      cur.changed.push(changedPath(line));
    } else if (!line.startsWith("! ")) {
      addError(line);
    }
  }
  return repos.map((r) => {
    const commit = r.commit ?? (r.oid && r.oid !== "(initial)" ? r.oid : undefined);
    return {
      name: r.name,
      path: r.path,
      branch: r.detached ? `detached at ${commit?.slice(0, 7) ?? "?"}` : r.branch,
      detached: r.detached,
      commit,
      commitDate: r.commitDate,
      subject: r.subject,
      upstream: r.upstream,
      ahead: r.ahead,
      behind: r.behind,
      // An upstream with no ahead/behind counts is a deleted remote branch.
      aheadBehind:
        r.ahead !== undefined
          ? `+${r.ahead} -${r.behind ?? 0}`
          : r.upstream
            ? "upstream gone"
            : "no upstream",
      dirty: r.changed.length > 0,
      // Every successful `git status --branch` prints branch.oid.
      state: !r.oid ? "error" : r.changed.length ? "dirty" : "clean",
      changed: r.changed,
      untracked: r.untracked,
      remote: r.remote,
      errors: r.errors.length ? r.errors : undefined,
    };
  });
}

const PARSER_FNS: Record<ParserName, (lines: string[]) => ViewRecord[]> = {
  json: parseJson,
  kv: parseKv,
  lines: parseLines,
  "git-status": parseGitStatus,
};

export function parseSourceOutput(parser: ParserName, lines: string[]): ViewRecord[] {
  return PARSER_FNS[parser](lines);
}
