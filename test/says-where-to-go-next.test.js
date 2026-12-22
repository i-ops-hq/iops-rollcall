// A capability nobody can see does not exist for them.
//
// `rollcall stop` shipped in 0.1.0 and a careful reader still suggested adding a stop button,
// because the list ended without a word about it. And the list folded two different things into
// "helper processes": the app's own processes, and the shells the app started. This pins both.
//
// The hint is a map of the commands, not advice about what is running. The vocabulary ban in
// says-what-it-found-not-what-to-do.test.js covers the whole list output, hint included.

import test from "node:test";
import assert from "node:assert/strict";

import { attribute } from "../src/attribute.js";
import { formatList } from "../src/report.js";

const gaps = { total: 4, noPath: [], noComm: [] };
const APP = "/Applications/Claude.app/Contents/MacOS/Claude";
const HELPER = "/Applications/Claude.app/Contents/Frameworks/Claude Helper.app/Contents/MacOS/Claude Helper";

const rows = [
  { pid: 100, ppid: 1, comm: APP, args: "Claude" },
  { pid: 101, ppid: 100, comm: HELPER, args: "Claude Helper" },
  { pid: 102, ppid: 100, comm: "/bin/zsh", args: "zsh" },
  { pid: 103, ppid: 100, comm: "/bin/zsh", args: "zsh" },
  { pid: 200, ppid: 1, comm: "/bin/zsh", args: "zsh" }, // a shell somebody opened: out of scope
];

test("the list ends by naming the verb that stops what it listed", () => {
  const text = formatList(attribute(rows, { self: 999 }), gaps);
  assert.match(text, /rollcall stop --dry-run/, "the stop verb is not visible from the list");
  assert.match(text, /rollcall --help/, "the full list of verbs is not visible from the list");
});

test("with nothing matched, the list does not point at a stop that would have nothing to do", () => {
  const text = formatList(attribute([{ pid: 200, ppid: 1, comm: "/bin/zsh", args: "zsh" }], { self: 999 }), gaps);
  assert.ok(!/rollcall stop/.test(text), "pointed at stop when there was nothing for it to signal");
  assert.match(text, /rollcall --help/);
});

test("an app's own processes and the shells it started are counted apart", () => {
  const text = formatList(attribute(rows, { self: 999 }), gaps);
  assert.match(text, /plus 1 process from inside the app/, `own processes not counted on their own:\n${text}`);
  assert.match(text, /2 shells it started/, `shells not counted on their own:\n${text}`);
  assert.ok(!/helper process/.test(text), "the word helper folds shells in with the app's own processes");
});

test("a shell the person opened is still not counted under anything", () => {
  const text = formatList(attribute(rows, { self: 999 }), gaps);
  assert.match(text, /4 processes matched/, "the shell somebody opened was counted");
});

test("the app is the app even when a shell it started has a lower pid, as after a pid wraparound", () => {
  const wrapped = [
    { pid: 98000, ppid: 1, comm: APP, args: "Claude" },
    { pid: 412, ppid: 98000, comm: "/bin/zsh", args: "zsh" },
  ];
  const text = formatList(attribute(wrapped, { self: 999 }), gaps);
  assert.match(text, /Claude — pid 98000, plus 1 shell it started/, `a shell was named as the app:\n${text}`);
});
