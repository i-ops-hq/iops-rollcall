// The README pins the version in every example on purpose: a bare `npx iops-rollcall` resolves
// whatever was published most recently, at run time, which is the attack shape the page is about.
// Eight of those pins were maintained by hand and one was checked (issue #3), so a release bumped
// package.json and left seven examples naming a version that was no longer the current one.
//
// This reads every `iops-rollcall@<version>` in the README and holds each to package.json. It
// asserts it found some, because a pattern that selects nothing agrees with everything.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

// SECURITY.md pins one too, and it is the page a reader checks the claim against.
for (const [file, atLeast] of [["README.md", 5], ["SECURITY.md", 1]]) {
  test(`every version pin in ${file} is the version in package.json`, () => {
    const { version } = JSON.parse(read("../package.json"));
    const pins = [...read(`../${file}`).matchAll(/iops-rollcall@(\d+\.\d+\.\d+)/g)].map((m) => m[1]);

    assert.ok(pins.length >= atLeast, `found ${pins.length} pins in ${file}; the pattern is selecting wrong`);
    const stale = pins.filter((p) => p !== version);
    assert.deepEqual(stale, [], `${file} pins ${[...new Set(stale)].join(", ")} but package.json is ${version}`);
  });
}

test("the pin check sees a stale pin when there is one", () => {
  // A known-answer input for the selection itself, not for the README: the same pattern, handed a
  // line with one wrong pin, must return it.
  const sample = "npx iops-rollcall@0.1.4 and npx iops-rollcall@0.1.3 stop";
  const pins = [...sample.matchAll(/iops-rollcall@(\d+\.\d+\.\d+)/g)].map((m) => m[1]);
  assert.deepEqual(pins, ["0.1.4", "0.1.3"]);
});
