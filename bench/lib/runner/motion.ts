/**
 * motion: s4's morph-bench.ts (research/spikes/s4-charts-morph) on flowchart morphs: the fixture re-formed and edited,
 * and graphs.json's 20-node graph re-formed (73 marks or so, the size of s4's chart morphs); and, once pie and xychart
 * are exported, s4's first chart morph: xychart-docs #0's bars to a pie of the same rows at 768 px. Per case, the
 * setup (the median of the transition made `setups` times), then `warm` and `passes` timed passes of `frames` frames
 * spread over the duration, each pass's mean frame time, and the median of the passes: the frame alone, then written
 * as SVG (BUDGETS `motion`). Plain: it runs inside the runner's measured process.
 */
// pattern-exception: PAT-04 — the motion measure's setups and frame passes, inside the runner's measured process (bench: measure.ts motion; no harness code inside a measurement)
/* oxlint-disable effecttsgo/async-function, effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-string */
import type { Graph } from "../../probe.ts"
import { probeOf } from "../context.ts"
import { median, spread } from "../stats.ts"
import { loadCorpus, type RandomGraph, type Run, timedLoad } from "./run.ts"

/** s4's morph bench: the transition made 30 times (the median: setup), then passes of 120 frames over 600 ms. */
const MORPH = { duration: 600, frames: 120, setups: 30, warm: 5, passes: 15 }
const QUICK_MORPH = { duration: 600, frames: 120, setups: 10, warm: 2, passes: 5 }

/** A graphs.json graph as Mermaid flowchart text: each group a subgraph holding its nodes and its child groups. */
const mermaidOf = (graph: Graph): string => {
  const inside = (parent: string | undefined, indent: string): Array<string> => [
    ...(graph.groups ?? []).filter((g) => g.group === parent).flatMap((g) => [
      `${indent}subgraph ${g.id}[${g.label ?? g.id}]`,
      ...inside(g.id, `${indent}  `),
      `${indent}end`
    ]),
    ...graph.nodes.filter((n) => n.group === parent).map((n) => `${indent}${n.id}[${n.label}]`)
  ]
  const edges = graph.edges.map((e) => `  ${e.from} -->${e.label === undefined ? "" : `|${e.label}|`} ${e.to}`)
  return ["flowchart TB", ...inside(undefined, "  "), ...edges].join("\n")
}

export const measureMotion = async ({ ctx, fixture, spec }: Run) => {
  const probe = probeOf(await import(spec.probe))
  if (probe.motion === undefined) return { status: "unsupported" }
  const { value: morph, ms: loadMs } = await timedLoad(() => probe.motion!(ctx))
  const types = fixture("types.json").types as ReadonlyArray<{ name: string; fixture: { mermaid: string } }>
  const flowchart = types.find((t) => t.name === "flowchart")!.fixture.mermaid
  const edited = flowchart.replace("  Orders --> DB", "  Orders --> Queue[Message queue]\n  Queue --> DB")
  if (edited === flowchart) throw new Error("the flowchart fixture has no `Orders --> DB` line to edit")
  const random = fixture("graphs.json").random as ReadonlyArray<RandomGraph>
  const twenty = mermaidOf(random.find((g) => g.nodes === 20)!.diagram)
  // s4's first chart morph: the corpus's first XY chart (12 months, bars and a line) to a pie of its bars.
  const sales: string = loadCorpus().files["xychart-docs.json"]?.[0] ?? ""
  const [months, values] = [/x-axis \[([^\]]*)\]/, /bar \[([^\]]*)\]/].map((re) =>
    (re.exec(sales)?.[1] ?? "").split(",").map((s) => s.trim())
  )
  const slices = `pie title Sales Revenue\n${(months ?? []).map((m, i) => `  "${m}" : ${values?.[i]}`).join("\n")}`
  const charts = ctx.has("./types/pie/mermaid") && ctx.has("./types/xychart/mermaid") && sales !== ""
  const cases: ReadonlyArray<{ name: string; from: readonly [string, number]; to: readonly [string, number] }> = [
    { name: "flowchart fixture, wide to rail (1440 to 390 px)", from: [flowchart, 1440], to: [flowchart, 390] },
    { name: "flowchart fixture at 768 px, a queue put before DB", from: [flowchart, 768], to: [edited, 768] },
    { name: "graphs.json's 20-node graph, wide to rail (1440 to 390 px)", from: [twenty, 1440], to: [twenty, 390] },
    ...(charts
      ? [{ name: "xychart-docs #0's bars to their pie at 768 px", from: [sales, 768], to: [slices, 768] }] as const
      : [])
  ]
  const plan = spec.quick ? QUICK_MORPH : MORPH
  const rows = cases.map((c) => {
    const m = morph({ mermaid: c.from[0], width: c.from[1] }, { mermaid: c.to[0], width: c.to[1] })
    const setup = Array.from({ length: plan.setups }, () => {
      const started = performance.now()
      m.make(plan.duration)
      return performance.now() - started
    })
    const at = m.make(plan.duration)
    const times = Array.from({ length: plan.frames }, (_, i) => ((i + 0.5) * plan.duration) / plan.frames)
    const pass = (write: boolean): number => {
      let sink = 0
      const started = performance.now()
      for (const t of times) sink += write ? m.write(at(t)).length : m.marks(at(t))
      const ms = (performance.now() - started) / plan.frames
      if (sink === 0) throw new Error("the morph drew no frames")
      return ms
    }
    const passes = (write: boolean): Array<number> => {
      for (let i = 0; i < plan.warm; i++) pass(write)
      return Array.from({ length: plan.passes }, () => pass(write))
    }
    const [alone, written] = [passes(false), passes(true)]
    const mid = at(plan.duration / 2)
    return {
      case: c.name,
      marks: { from: m.marks(at(0)), to: m.marks(at(plan.duration)), mid: m.marks(mid) },
      setupMs: median(setup),
      atMs: median(alone),
      atSpreadMs: spread(alone),
      withWriteMs: median(written),
      withWriteSpreadMs: spread(written),
      svgBytesMid: m.write(mid).length
    }
  })
  return { status: "ok", loadMs, ...plan, rows, note: probe.notes?.motion }
}
