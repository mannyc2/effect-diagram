/** The report's head: the run's worktree, machine and inputs, then the headline numbers against any other run. */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { formatHeadline, type Headline, headline } from "../lib/headline.ts"
import { type Loose, n, pct, table } from "./format.ts"

/** Another run read for the report: its file's name and its JSON. */
export interface Other {
  readonly name: string
  readonly run: Loose
}

/** A commit's first eight characters, or `fallback` when the run names none. */
const short = (sha: Loose, fallback: string): string => (Predicate.isString(sha) ? String.slice(sha, 0, 8) : fallback)

/** The title, where the run came from, and the table of its worktree and machine. */
export const header = (run: Loose, inName: string): ReadonlyArray<string> => {
  const mc = run.machine
  return [
    `# Baseline measures: ${run.worktree.name ?? "?"} ${run.worktree.version ?? ""} at ${short(run.worktree.sha, "?")}`,
    "",
    `Written by bench/report.ts from \`${inName}\` (measure.ts v${run.tool.version}, ${
      run.args.quick ? "--quick" : "full run"
    }${run.args.only ? `, --only ${run.args.only}` : ""}).`,
    "",
    table(["", "value"], [
      [
        "worktree",
        `\`${run.worktree.path}\`${run.worktree.packageDir !== "." ? ` (package ${run.worktree.packageDir})` : ""}`
      ],
      [
        "commit",
        `${run.worktree.sha ?? "n/a"} (${run.worktree.branch ?? "?"}), ${
          run.worktree.dirty ? `**dirty**: ${run.worktree.changed.length} tracked files changed` : "clean"
        }; ${run.worktree.untracked} untracked; changed by the run: ${run.worktree.changedByRun ? "**yes**" : "no"}`
      ],
      ["when", `${run.startedAt} to ${run.finishedAt} (${n(run.wallSeconds, 1)} s)`],
      [
        "machine",
        `${mc.hostname}: ${mc.cpu}, ${mc.cores.logical} cores (${mc.cores.performance} performance + ${mc.cores.efficiency} efficiency), ${
          n(mc.memoryBytes / 2 ** 30, 0)
        } GiB, ${mc.os}, ${mc.arch}`
      ],
      ["runtimes", `bun ${mc.bun}; node ${mc.node}`],
      [
        "power",
        mc.power ? `${mc.power.source}${mc.power.onBattery ? " (**on battery**)" : ""}; ${mc.power.battery}` : "n/a"
      ],
      [
        "load average (1, 5, 15 min)",
        `start ${Array.join(mc.loadAverageStart, ", ")}; end ${
          Array.join(mc.loadAverageEnd, ", ")
        }. Other agents shared this Mac: timings carry that noise.`
      ],
      ["fixtures", `${run.fixtures.ok ? "match" : "**DO NOT match**"} manifest.json (from ${run.fixtures.from})`],
      ["probe", run.tool.probe ? `\`${run.tool.probe.file}\` (sha256 ${run.tool.probe.sha256})` : "none"]
    ]),
    ""
  ]
}

/** A run's headline numbers by key. */
const byKey = (run: Loose): ReadonlyMap<string, Headline> =>
  new Map(Array.map(headline(run), (h) => [h.key, h] as const))

/** The headline numbers, with a repeat's run-to-run change and another run's change when given, then what failed. */
export const headlines = (run: Loose, repeat: Option.Option<Other>, against: Option.Option<Other>) => {
  const repeatMap = Option.map(repeat, (r) => byKey(r.run))
  const againstMap = Option.map(against, (a) => byKey(a.run))
  const lines: Array<string> = ["## Headline numbers", ""]
  if (Option.isSome(repeat)) {
    lines.push(
      `Repeat: a second full run (\`${repeat.value.name}\`, started ${repeat.value.run.startedAt}, load average ${
        Array.join(repeat.value.run.machine.loadAverageStart, ", ")
      }) of the same tree on the same machine; run-to-run = repeat / this - 1, the noise of each number between two runs.`,
      ""
    )
  }
  if (Option.isSome(against)) {
    lines.push(
      `Against: \`${against.value.name}\` (${against.value.run.worktree.name ?? "?"} at ${
        short(against.value.run.worktree.sha, "?")
      }); change = this run / that run - 1.`,
      ""
    )
  }
  const head = [
    "measure",
    "value",
    ...(Option.isSome(repeatMap) ? ["repeat", "run-to-run"] : []),
    ...(Option.isSome(againstMap) ? ["against", "change"] : [])
  ]
  lines.push(table(
    head,
    Array.map(headline(run), (h) => [
      h.label,
      formatHeadline(h, h.value),
      ...Option.match(repeatMap, {
        onNone: () => [],
        onSome: (map) => {
          const r = map.get(h.key)
          return [formatHeadline(h, r?.value), pct(r?.value, h.value)]
        }
      }),
      ...Option.match(againstMap, {
        onNone: () => [],
        onSome: (map) => {
          const a = map.get(h.key)
          return [formatHeadline(h, a?.value), pct(h.value, a?.value)]
        }
      })
    ])
  ))
  lines.push("")
  const failed = Array.filter(Record.toEntries(run.measures as Record<string, Loose>), ([, v]) => v.status !== "ok")
  if (failed.length > 0) {
    const said = Array.map(failed, ([k, v]) => `${k} (${v.status}${v.reason ? `: ${v.reason}` : ""})`)
    lines.push(`Not ok: ${Array.join(said, "; ")}.`, "")
  }
  return lines
}
