// Signalling, and the verification that makes the report true.
//
// `process.kill(pid, 0)` sends no signal and throws ESRCH when the pid is gone, which is the only
// honest way to know. **A delivered signal is not a death.** A kill switch that reports a stop it
// did not achieve is worse than no kill switch, because the person reads the line, believes the
// machine is quiet, and stops looking.

import { ancestryOf, exeName } from "./attribute.js";

/** Grace between SIGTERM and SIGKILL. A process gets a chance to close its files. */
export const DEFAULT_GRACE_MS = 2000;

/** Does this pid still exist? Signal 0 checks without signalling. */
export function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM means it exists and belongs to somebody else, which is still alive.
    return err && err.code === "EPERM";
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * What a stop would do, without doing any of it.
 *
 * Apps are never signalled: the application is the evidence, and quitting it destroys the
 * conversation, the diff and the tool calls at the moment those are what matter. They are reported,
 * with the fact that they may restart what was stopped.
 */
export function plan(attributed, { self = process.pid } = {}) {
  const signal = [];
  const reportOnly = [];
  const excluded = [];
  for (const proc of attributed) {
    if (!proc.matched) continue;
    if (proc.isSelf) excluded.push(proc);
    else if (proc.isApp) reportOnly.push(proc);
    else signal.push(proc);
  }
  return { signal, reportOnly, excluded };
}

/**
 * SIGTERM, wait, SIGKILL what survived, then check every pid individually.
 *
 * `escalate: false` exists so the second positive control can prove the tool reports a survivor
 * rather than assuming a signal worked.
 */
export async function stopPids(pids, { escalateAfterMs = DEFAULT_GRACE_MS, escalate = true } = {}) {
  const alreadyGone = [];
  const targets = [];
  for (const pid of pids) {
    (isAlive(pid) ? targets : alreadyGone).push(pid);
  }

  const refused = [];
  for (const pid of targets) {
    try {
      process.kill(pid, "SIGTERM");
    } catch (err) {
      // Owned by another user. Reported and left alone: a switch that tells you to escalate
      // privilege in order to kill things is the omnipotent switch this tool exists not to be.
      if (err && err.code === "EPERM") refused.push(pid);
    }
  }

  if (targets.length) await sleep(Math.max(0, escalateAfterMs));

  if (escalate) {
    for (const pid of targets) {
      if (!refused.includes(pid) && isAlive(pid)) {
        try {
          process.kill(pid, "SIGKILL");
        } catch (err) {
          if (err && err.code === "EPERM" && !refused.includes(pid)) refused.push(pid);
        }
      }
    }
    if (targets.length) await sleep(200);
  }

  const stopped = [];
  const survived = [];
  for (const pid of targets) {
    if (refused.includes(pid)) continue;
    (isAlive(pid) ? survived : stopped).push(pid);
  }
  return { stopped, survived, refused, alreadyGone };
}

/** Descendants of a pid, so stopping an agent stops the work it started. */
export function descendantsOf(pid, rows) {
  const byPid = new Map(rows.map((r) => [r.pid, r]));
  return rows.filter((row) => row.pid !== pid && ancestryOf(row.pid, byPid).some((a) => a.pid === pid));
}

/**
 * Everything `stop` would signal: the agents it names, and what each of them started.
 *
 * One function, used by the stop verb and by the list's account of what runs beneath an agent, so
 * the two cannot disagree. An application is reported and never signalled, and so is everything
 * beneath it; a non-application agent takes what it started down with it, named or not. A child no
 * signature names gets its executable as a label, because a blank one prints as "·  — pid 4121".
 */
export function stopTargets(attributed, { self = process.pid } = {}) {
  const { signal, reportOnly, excluded } = plan(attributed, { self });
  const targets = new Map();
  for (const proc of signal) {
    targets.set(proc.pid, proc);
    for (const child of descendantsOf(proc.pid, attributed)) {
      if (child.isSelf || child.isApp) continue;
      targets.set(child.pid, child.matched ? child : { ...child, label: exeName(child.comm) });
    }
  }
  return { signal, reportOnly, excluded, targets };
}

/**
 * Processes an agent started that no signature names, grouped by executable and by what a stop
 * would do to them.
 *
 * An agent's MCP servers, build tools and scripts live here. They are not recognised, so they were
 * invisible; they are shown by executable name only, because telling an MCP server from any other
 * node process takes the command line, which this never reads. This command's own children are
 * excluded, since `ps` is a descendant of an agent when rollcall runs inside one.
 */
export function underAgents(attributed, { self = process.pid } = {}) {
  const byPid = new Map(attributed.map((r) => [r.pid, r]));
  const { targets } = stopTargets(attributed, { self });
  const signalPids = [];
  const leavePids = [];
  const signalNames = new Map();
  const leaveNames = new Map();

  for (const proc of attributed) {
    if (proc.matched || proc.isSelf) continue;
    const ancestors = ancestryOf(proc.pid, byPid);
    if (ancestors.some((a) => a.pid === self)) continue;
    if (!ancestors.some((a) => a.matched)) continue;

    const name = exeName(proc.comm);
    const wouldSignal = targets.has(proc.pid);
    (wouldSignal ? signalPids : leavePids).push(proc.pid);
    const counts = wouldSignal ? signalNames : leaveNames;
    counts.set(name, (counts.get(name) || 0) + 1);
  }

  const ranked = (counts) =>
    [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return { wouldSignal: ranked(signalNames), wouldLeave: ranked(leaveNames), signalPids, leavePids };
}
