import { describe, it, expect } from "vitest";
import {
  GIT_STATUS_SNIPPET,
  isComplete,
  parseGitStatus,
  parseSourceOutput,
  splitExecOutputs,
  stripTerminal,
  stripUserinfo,
  wrapExecSources,
} from "@/lib/view-sources";
import i151 from "./fixtures/terminal-i15-1.json";
import i22 from "./fixtures/terminal-i22.json";
import p47 from "./fixtures/terminal-p47.json";

const raw = (f: { chunks: string[] }) => f.chunks.join("");

/** Output of the wrapped command as the terminal would show it, built around
 *  the real p47 session (prompt, echo, bracketed-paste codes, CRLF) with the
 *  repo section replaced by `lines`. */
function session(lines: string[]): string {
  const real = raw(p47);
  const head = real.slice(0, real.indexOf("@@BEGIN repos"));
  return `${head}@@BEGIN repos\r\n${lines.join("\r\n")}\r\n@@END repos\r\n@@DONE\r\nexit\r\n`;
}

describe("wrapExecSources", () => {
  const cmd = wrapExecSources([
    { name: "repos", command: "for r in /workspace/*/; do {x}; done" },
    { name: "uptime", command: "cat /proc/uptime" },
  ]);

  it("puts each source between its own markers, then DONE and exit", () => {
    expect(cmd).toBe(
      "unset HISTFILE; export GIT_OPTIONAL_LOCKS=0; " +
        "printf '@@%s %s\\n' BEGIN repos; ( for r in /workspace/*/; do {x}; done ) 2>&1; printf '\\n@@%s %s\\n' END repos; " +
        "printf '@@%s %s\\n' BEGIN uptime; ( cat /proc/uptime ) 2>&1; printf '\\n@@%s %s\\n' END uptime; " +
        "printf '@@%s\\n' DONE; exit\n",
    );
  });

  it("never contains a marker literally, so the terminal echo cannot match", () => {
    expect(cmd).not.toMatch(/@@(BEGIN|END|DONE)/);
    expect(isComplete(cmd)).toBe(false);
  });

  it("disables fsmonitor hooks in every git call of the snippet", () => {
    const calls = GIT_STATUS_SNIPPET.match(/\bgit -c/g) ?? [];
    expect(calls).toHaveLength(3);
    expect(GIT_STATUS_SNIPPET.match(/-c core\.fsmonitor=false -C/g)).toHaveLength(3);
  });
});

describe("terminal output framing", () => {
  it("strips ANSI codes, the window title and carriage returns", () => {
    const text = stripTerminal(raw(p47));
    // eslint-disable-next-line no-control-regex
    expect(text).not.toMatch(/[\x1b\r\x07]/);
    expect(text).toContain("ubuntu@p47-blueapi-0:/app/.venv/lib$ export GIT_OPTIONAL_LOCKS=0");
    expect(text.split("\n")).toContain("@@BEGIN repos");
  });

  it("is complete only once DONE has arrived, even when split across chunks", () => {
    const chunks = p47.chunks;
    const all = chunks.join("");
    expect(isComplete(all)).toBe(true);
    const cut = all.indexOf("@@DONE") + 3;
    expect(isComplete(all.slice(0, cut))).toBe(false);
    for (let i = 1; i < chunks.length; i++) {
      const prefix = chunks.slice(0, i).join("");
      expect(isComplete(prefix)).toBe(prefix.includes("@@DONE\r\n"));
    }
  });

  it("reports a source whose markers are missing", () => {
    const out = splitExecOutputs(raw(p47), ["repos", "other"]);
    expect(Array.isArray(out.repos)).toBe(true);
    expect(out.other).toBeInstanceOf(Error);
  });

  it("finds the END marker after output with no trailing newline", () => {
    // What the terminal shows for `printf '{"ok":true}'` under the wrapper.
    const out = splitExecOutputs('@@BEGIN s\r\n{"ok":true}\r\n@@END s\r\n@@DONE\r\n', ["s"]);
    expect(out.s).toEqual(['{"ok":true}']);
  });

  it("does not take the echoed command for output", () => {
    const echoOnly = raw(p47).slice(0, raw(p47).indexOf("@@BEGIN repos"));
    expect(splitExecOutputs(echoOnly, ["repos"]).repos).toBeInstanceOf(Error);
  });
});

function reposOf(text: string) {
  const lines = splitExecOutputs(text, ["repos"]).repos;
  if (lines instanceof Error) throw lines;
  return parseGitStatus(lines);
}

describe("git-status parser on captured output", () => {
  it("i15-1: dirty repos, untracked file, a branch with no upstream", () => {
    const repos = reposOf(raw(i151));
    expect(repos.map((r) => r.name)).toEqual(["crystallography-bluesky", "dodal", "ophyd-async"]);
    const [cb, dodal] = repos;
    expect(cb).toMatchObject({
      path: "/workspace/crystallography-bluesky/",
      branch: "hotfix_branch",
      detached: false,
      commit: "61b610115568718bfdc15e6fff83c15a5f5c94e2",
      commitDate: "2026-11-27T16:25:51Z",
      subject: "Dont raise error if centring fails (#227)",
      upstream: undefined,
      ahead: undefined,
      aheadBehind: "no upstream",
      dirty: true,
      state: "dirty",
      untracked: ["src/crystallography_bluesky/i15_1/plans/eiger_utils.py"],
      remote: "https://github.com/DiamondLightSource/crystallography-bluesky.git",
      errors: undefined,
    });
    expect(cb.changed).toHaveLength(5);
    expect(cb.changed).toContain("src/crystallography_bluesky/i15_1/plans/robot.py");
    expect(dodal).toMatchObject({
      branch: "xtal_bluesky_180_robot_program_fix",
      upstream: "origin/xtal_bluesky_180_robot_program_fix",
      ahead: 0,
      behind: 0,
      aheadBehind: "+0 -0",
    });
  });

  it("i22: clean and dirty repos, a +01:00 commit date", () => {
    const repos = reposOf(raw(i22));
    expect(repos.map((r) => [r.name, r.state])).toEqual([
      ["daq-config-server", "clean"],
      ["dodal", "clean"],
      ["ophyd_async", "clean"],
      ["saxs_bluesky", "dirty"],
    ]);
    expect(repos[3].commitDate).toBe("2026-09-03T15:43:02+01:00");
    expect(repos[3].subject).toBe("Merge pull request #108 from DiamondLightSource/unpin_dodal");
  });

  it("p47: the /workspaces scratch root", () => {
    const repos = reposOf(raw(p47));
    expect(repos.map((r) => r.path)).toEqual(["/workspaces/dodal/", "/workspaces/htss-rig-bluesky/"]);
    expect(repos.every((r) => r.state === "clean" && r.untracked instanceof Array)).toBe(true);
  });
});

describe("git-status parser edge cases", () => {
  it("detached HEAD, a rename, paths with spaces, no origin (real git 2.53 output)", () => {
    const [r] = reposOf(
      session([
        "@@REPO /workspace/r/",
        "# branch.oid 0a425b718372661d89f3b1e35d100ee531173a5e",
        "# branch.head (detached)",
        "1 .M N... 100644 100644 100644 61780798228d17af2d34fce4cfbdf35556832472 61780798228d17af2d34fce4cfbdf35556832472 my file.txt",
        "2 R. N... 100644 100644 100644 78981922613b2afb6025042ff6bd878ac1994e85 78981922613b2afb6025042ff6bd878ac1994e85 R100 renamed.txt\ta.txt",
        "? new thing.txt",
        "@@HEAD 0a425b718372661d89f3b1e35d100ee531173a5e 2026-12-09T20:19:34Z first commit",
        "@@REMOTE error: No such remote 'origin'",
      ]),
    );
    expect(r).toMatchObject({
      branch: "detached at 0a425b7",
      detached: true,
      changed: ["my file.txt", "renamed.txt"],
      untracked: ["new thing.txt"],
      remote: undefined,
      errors: undefined,
      state: "dirty",
    });
  });

  it("ahead and behind", () => {
    const [r] = reposOf(
      session([
        "@@REPO /workspace/r/",
        "# branch.oid 0a425b718372661d89f3b1e35d100ee531173a5e",
        "# branch.head main",
        "# branch.upstream origin/main",
        "# branch.ab +2 -13",
      ]),
    );
    expect(r).toMatchObject({ ahead: 2, behind: 13, aheadBehind: "+2 -13", state: "clean" });
  });

  it("dubious ownership: an error state, messages kept once each", () => {
    const fatal = "fatal: detected dubious ownership in repository at '/workspace/dodal'";
    const hint = [fatal, "To add an exception for this directory, call:", "", "\tgit config --global --add safe.directory /workspace/dodal"];
    const [r, ok] = reposOf(
      session([
        "@@REPO /workspace/dodal/",
        ...hint,
        ...hint,
        ...hint.map((l) => `@@REMOTE ${l}`),
        "@@REPO /workspace/ok/",
        "# branch.oid 61b610115568718bfdc15e6fff83c15a5f5c94e2",
        "# branch.head main",
      ]),
    );
    expect(r.state).toBe("error");
    expect(r.remote).toBeUndefined();
    expect(r.errors).toEqual([
      fatal,
      "To add an exception for this directory, call:",
      "git config --global --add safe.directory /workspace/dodal",
    ]);
    expect(ok.state).toBe("clean");
  });

  it("a failed status read is an error even when log finds a commit", () => {
    const [r] = reposOf(
      session([
        "@@REPO /workspace/broken/",
        "fatal: index file smaller than expected",
        "@@HEAD 61b610115568718bfdc15e6fff83c15a5f5c94e2 2026-12-01T00:00:00+00:00 a commit",
      ]),
    );
    expect(r.commit).toBe("61b610115568718bfdc15e6fff83c15a5f5c94e2");
    expect(r.state).toBe("error");
  });

  it("an upstream branch that was deleted, and an unmerged file", () => {
    const [r] = reposOf(
      session([
        "@@REPO /workspace/r/",
        "# branch.oid 0a425b718372661d89f3b1e35d100ee531173a5e",
        "# branch.head feature",
        "# branch.upstream origin/feature",
        "u UU N... 100644 100644 100644 100644 1111111111111111111111111111111111111111 2222222222222222222222222222222222222222 3333333333333333333333333333333333333333 src/conflicted file.py",
      ]),
    );
    expect(r).toMatchObject({
      upstream: "origin/feature",
      aheadBehind: "upstream gone",
      changed: ["src/conflicted file.py"],
      state: "dirty",
    });
  });

  it("drops credentials from the remote URL", () => {
    const [r] = reposOf(
      session([
        "@@REPO /workspace/r/",
        "# branch.oid 0a425b718372661d89f3b1e35d100ee531173a5e",
        "# branch.head main",
        "@@REMOTE https://someone:ghp_secret@github.com/org/repo.git",
      ]),
    );
    expect(r.remote).toBe("https://github.com/org/repo.git");
    expect(stripUserinfo("ssh://git@github.com/org/repo.git")).toBe("ssh://github.com/org/repo.git");
    expect(stripUserinfo("git@github.com:org/repo.git")).toBe("git@github.com:org/repo.git");
  });

  it("no repos in the scratch area", () => {
    expect(reposOf(session([]))).toEqual([]);
  });
});

describe("other built-in parsers", () => {
  it("json: an object or an array of objects", () => {
    expect(parseSourceOutput("json", ['{"a": 1, "b": [1, "x"], "c": {"d": true}, "e": null}'])).toEqual([
      { a: 1, b: ["1", "x"], c: '{"d":true}', e: undefined },
    ]);
    expect(parseSourceOutput("json", ["[", '{"a":"x"},', '{"a":"y"}', "]"])).toEqual([{ a: "x" }, { a: "y" }]);
  });

  it("json: rejects text and non-objects", () => {
    expect(() => parseSourceOutput("json", ["bash: jq: command not found"])).toThrow(/not JSON: bash: jq/);
    expect(() => parseSourceOutput("json", ["[1, 2]"])).toThrow(/not an object/);
  });

  it("kv: key=value lines into one record", () => {
    expect(parseSourceOutput("kv", ["VERSION=1.2.3", "noise", "URL=http://x/?a=b", ""])).toEqual([
      { VERSION: "1.2.3", URL: "http://x/?a=b" },
    ]);
  });

  it("lines: one record per non-empty line", () => {
    expect(parseSourceOutput("lines", ["a", "", "b c"])).toEqual([{ value: "a" }, { value: "b c" }]);
  });
});
