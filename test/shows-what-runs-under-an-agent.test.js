// What an agent started and no signature names.
//
// An agent's MCP servers, build tools and scripts are processes it started, and none of them is in
// the registry, so the list used to say nothing about them. They are shown here by executable name,
// under what a stop would do to them, because "a stop would signal this" is the one fact about them
// a person acting on the list needs.
//
// The line that matters: `stop` signals everything beneath a non-application agent, named or not,
// and leaves everything beneath an application alone. The section is derived from the same function
// `stop` uses, and one test below holds the two together, because a display that says "left alone"
// about a process that is then signalled is the worst sentence this tool could print.

import test from "node:test";
import assert from "node:assert/strict";

import { attribute } from "../src/attribute.js";
import { formatList } from "../src/report.js";
import { stopTargets, underAgents } from "../src/stop.js";

const gaps = { total: 9, noPath: [], noComm: [] };
const APP = "/Applications/Claude.app/Contents/MacOS/Claude";
const OLLAMA = "/opt/homebrew/bin/ollama";
const SELF = 900;

const rows = [
  { pid: 100, ppid: 1, comm: APP, args: "Claude" },
  { pid: 110, ppid: 100, comm: "/usr/local/bin/node", args: "node server.js" }, // under an application
  { pid: 111, ppid: 100, comm: "/usr/local/bin/node", args: "node other.js" },
  { pid: 112, ppid: 100, comm: "/usr/bin/git", args: "git status" },
  { pid: 300, ppid: 1, comm: OLLAMA, args: "ollama serve" }, // a non-application agent
  { pid: 310, ppid: 300, comm: "/usr/bin/python3", args: "python3 tool.py" }, // under it
  { pid: 400, ppid: 1, comm: "/usr/local/bin/node", args: "node mine.js" }, // under nothing named
  { pid: 410, ppid: 1, comm: "/bin/zsh", args: "zsh" }, // a shell somebody opened
  { pid: 411, ppid: 410, comm: "/usr/bin/vim", args: "vim notes.txt" }, // under that shell
];

const named = (list) => list.map((u) => `${u.name}${u.count > 1 ? `×${u.count}` : ""}`);

test("what an application started is shown, and shown as left running by a stop", () => {
  const { wouldLeave } = underAgents(attribute(rows, { self: SELF }), { self: SELF });
  assert.deepEqual(named(wouldLeave), ["node×2", "git"]);
});

test("what a non-application agent started is shown, and shown as signalled by a stop", () => {
  const { wouldSignal } = underAgents(attribute(rows, { self: SELF }), { self: SELF });
  assert.deepEqual(named(wouldSignal), ["python3"]);
});

test("a process under nothing an agent started is not listed, nor is anything under a shell somebody opened", () => {
  const { wouldSignal, wouldLeave } = underAgents(attribute(rows, { self: SELF }), { self: SELF });
  const all = [...wouldSignal, ...wouldLeave].map((u) => u.name);
  assert.ok(!all.includes("vim"), "listed something under a shell the person opened");
  assert.equal(all.filter((n) => n === "node").length, 1, "node under no agent was counted with the ones that are");
  assert.equal(wouldLeave.find((u) => u.name === "node").count, 2);
});

test("the display and the stop plan agree about every process they both mention", () => {
  // The section is only true if it is derived from what stop does. Held here against the real
  // plan: every row the section files under "signalled" is a target, and none under "left" is.
  const attributed = attribute(rows, { self: SELF });
  const { targets } = stopTargets(attributed, { self: SELF });
  const { signalPids, leavePids } = underAgents(attributed, { self: SELF });

  assert.ok(signalPids.length > 0 && leavePids.length > 0, "both groups should be present in this fixture");
  for (const pid of signalPids) assert.ok(targets.has(pid), `pid ${pid} shown as signalled is not a stop target`);
  for (const pid of leavePids) assert.ok(!targets.has(pid), `pid ${pid} shown as left alone is a stop target`);
});

test("this command's own children are not listed as something an agent started", () => {
  const withMe = [
    { pid: 100, ppid: 1, comm: APP, args: "Claude" },
    { pid: SELF, ppid: 100, comm: "/usr/local/bin/node", args: "node cli.js" },
    { pid: SELF + 1, ppid: SELF, comm: "/bin/ps", args: "ps -axo" },
  ];
  const { wouldLeave, wouldSignal } = underAgents(attribute(withMe, { self: SELF }), { self: SELF });
  assert.deepEqual([...wouldLeave, ...wouldSignal], [], "rollcall listed itself and its own ps");
});

test("only an executable name is printed, never the words somebody typed after it", () => {
  // Some systems rewrite a process title to its command line, `npm exec some-package@1.2.3 mcp`.
  // That is text a person typed, and this tool states that it never reads one.
  const titled = [
    { pid: 100, ppid: 1, comm: APP, args: "Claude" },
    { pid: 120, ppid: 100, comm: "npm exec sekrit-package@9.9.9 mcp", args: "npm exec sekrit-package@9.9.9 mcp" },
  ];
  const text = formatList(attribute(titled, { self: SELF }), gaps, undefined, { self: SELF });
  assert.match(text, /\bnpm\b/);
  assert.ok(!text.includes("sekrit-package"), "printed the typed text of a process title");
});

test("the list prints the section, with the stop and leave groups named, and says which it could not tell apart", () => {
  const text = formatList(attribute(rows, { self: SELF }), gaps, undefined, { self: SELF });
  assert.match(text, /a stop would signal: python3/);
  assert.match(text, /a stop would leave running: node ×2, git/);
  assert.match(text, /MCP servers/, "the section does not say that MCP servers may be among these");
  assert.match(text, /command lines/, "the section does not say why it cannot tell which ones");
});

test("with nothing running under an agent there is no section", () => {
  const quiet = [{ pid: 100, ppid: 1, comm: APP, args: "Claude" }];
  const text = formatList(attribute(quiet, { self: SELF }), gaps, undefined, { self: SELF });
  assert.ok(!/Also running beneath these/.test(text), "printed an empty section");
  assert.match(text, /Commands:/, "the rest of the list went missing with it");
});

test("a stop labels what it would signal beneath an agent, rather than printing a blank", () => {
  const { targets } = stopTargets(attribute(rows, { self: SELF }), { self: SELF });
  assert.equal(targets.get(310).label, "python3");
});

const BANNED = ["safe", "unsafe", "malicious", "suspicious", "threat", "secure", "sandbox", "clean", "danger", "risk"];
test("the section says what is running and nothing about whether it should be", () => {
  const text = formatList(attribute(rows, { self: SELF }), gaps, undefined, { self: SELF }).toLowerCase();
  for (const word of BANNED) assert.ok(!text.includes(word), `contains "${word}"`);
});
