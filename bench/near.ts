// What Arrange.Options' `near` keeps still, measured with Diff, and what it costs. Each flowchart of the corpus, kace's
// flow and three of the bench's random graphs are drawn, then drawn again two ways, afresh and near the first drawing:
//
// - with one node more, joined by a line from one of its nodes, once for each of its first eight nodes in turn;
// - with its nodes written in the other order, which says the same diagram.
//
// A mark moved is one Diff.changes says moved, and a part whose own marks moved with it counts once. A box turned is
// a pair of boxes whose order across or down the drawing is the other way round. The times are a layout of a random
// graph with one node added, afresh and near the graph's own drawing, medians taken in turn.
//
//   bun bench/near.ts
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, FileSystem, Path, Result } from "effect"
import * as Arrange from "../src/internal/draw/Arrange.ts"
import { Diff, Mark, Motion } from "../src/index.ts"
import type * as Diagram from "../src/model/Diagram.ts"
import * as Measure from "../src/internal/text/Measure.ts"
import * as Flowchart from "../src/types/Flowchart.ts"
import * as LabelsBank from "../examples/labelsBank.ts"
import { random } from "./graphs.ts"
import { renderMermaid } from "./mermaid.ts"

const EACH = 8

const STILL: Motion.Transition = { duration: 0, easing: "linear" }

type Input = Readonly<{ name: string; diagram: Diagram.Diagram }>

const corpus = Effect.fnUntraced(function*() {
  const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
  const file = yield* path.fromFileUrl(new URL("../test/corpus/flowchart-docs.json", import.meta.url))
  const texts: ReadonlyArray<string> = JSON.parse(yield* fs.readFileString(file))
  return texts.flatMap((text, index): ReadonlyArray<Input> => {
    const read = renderMermaid(text)
    if (Result.isFailure(read) || read.success.type.name !== "flowchart") return []
    const diagram = read.success.model as Diagram.Diagram
    return diagram.nodes.length < 2 ? [] : [{ name: `flowchart-docs ${index}`, diagram }]
  })
})

/**
 * The diagrams measured: the corpus's flowcharts of two nodes or more, kace's flow, and three random graphs. kace's
 * other diagrams are laid in columns or pinned, which place each box where it's written and take no notice of `near`.
 */
export const inputs = Effect.fnUntraced(function*() {
  return [
    ...(yield* corpus()),
    { name: "labelsBank flowing", diagram: LabelsBank.flowing },
    ...[8, 20, 50].map((nodes) => ({ name: `random ${nodes}`, diagram: random(nodes, nodes >= 20 ? 2 : 0) }))
  ] satisfies ReadonlyArray<Input>
})

/** The diagram with a node more, joined by a line from the node given. */
export const added = (diagram: Diagram.Diagram, from: string): Diagram.Diagram => ({
  ...diagram,
  nodes: [...diagram.nodes, { id: "added", label: "Added" }],
  edges: [...diagram.edges, { from, to: "added" }]
})

/** The diagram with its nodes written in the other order. */
export const reversed = (diagram: Diagram.Diagram): Diagram.Diagram => ({ ...diagram, nodes: [...diagram.nodes].reverse() })

export const draw = (diagram: Diagram.Diagram, near?: Mark.Picture): Mark.Picture =>
  Flowchart.type.draw(diagram, { measure: Measure.DEFAULT, ...(near === undefined ? {} : { near: Arrange.near(near) }) })

/** How many marks of the first picture the second moves. */
export const moved = (before: Mark.Picture, after: Mark.Picture): number => Diff.changes(Motion.plan(before, after, STILL)).moved.length

const sign = (value: number): number => Math.sign(Math.round(value))

/** How many pairs of boxes in both pictures stand the other way round, across or down. */
export const turned = (before: Mark.Picture, after: Mark.Picture): number => {
  const middles = (picture: Mark.Picture) => new Map(picture.marks.filter((mark) => mark.role === "node").map((mark) => [mark.id, Mark.middle(mark)]))
  const was = middles(before)
  const is = middles(after)
  const ids = [...was.keys()].filter((id) => is.has(id))
  let count = 0
  ids.forEach((a, i) =>
    ids.slice(0, i).forEach((b) => {
      const [p, q, r, s] = [was.get(a), was.get(b), is.get(a), is.get(b)]
      if (p === undefined || q === undefined || r === undefined || s === undefined) return
      if (sign(p.x - q.x) * sign(r.x - s.x) < 0 || sign(p.y - q.y) * sign(r.y - s.y) < 0) count++
    })
  )
  return count
}

type Counts = { marks: number; turned: number; still: number }

const counted = (all: ReadonlyArray<Input>): Readonly<{ additions: number; reorders: number; added: Record<"fresh" | "near", Counts>; rewritten: Record<"fresh" | "near", Counts> }> => {
  const zero = (): Counts => ({ marks: 0, turned: 0, still: 0 })
  const result = { additions: 0, reorders: 0, added: { fresh: zero(), near: zero() }, rewritten: { fresh: zero(), near: zero() } }
  const add = (into: Counts, before: Mark.Picture, after: Mark.Picture): void => {
    const marks = moved(before, after)
    into.marks += marks
    into.turned += turned(before, after)
    if (marks === 0) into.still++
  }
  for (const { diagram } of all) {
    const before = draw(diagram)
    for (const node of diagram.nodes.slice(0, EACH)) {
      const next = added(diagram, node.id)
      result.additions++
      add(result.added.fresh, before, draw(next))
      add(result.added.near, before, draw(next, before))
    }
    result.reorders++
    add(result.rewritten.fresh, before, draw(reversed(diagram)))
    add(result.rewritten.near, before, draw(reversed(diagram), before))
  }
  return result
}

const median = (values: ReadonlyArray<number>): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0

/** A layout of a random graph with one node added, afresh and near the graph's drawing, timed in turn. */
const times = (): ReadonlyArray<Readonly<{ nodes: number; fresh: number; near: number }>> =>
  ([[20, 2], [50, 4], [100, 6], [200, 8]] as const).map(([nodes, groups]) => {
    const diagram = random(nodes, groups)
    const before = draw(diagram)
    const next = added(diagram, `n${Math.floor(nodes / 2)}`)
    const runs = nodes >= 100 ? 15 : 40
    const fresh: Array<number> = []
    const near: Array<number> = []
    for (let run = 0; run < runs + 3; run++) {
      const a = performance.now()
      draw(next)
      const b = performance.now()
      draw(next, before)
      const c = performance.now()
      if (run >= 3) fresh.push(b - a)
      if (run >= 3) near.push(c - b)
    }
    return { nodes, fresh: median(fresh), near: median(near) }
  })

if (import.meta.main) {
  Effect.gen(function*() {
    const all = yield* inputs()
    const { additions, reorders, added: one, rewritten } = counted(all)
    const line = (name: string, counts: Counts, of: number): string =>
      `  ${name.padEnd(8)} ${String(counts.marks).padStart(6)} marks moved (${(counts.marks / of).toFixed(2)} each), ${String(counts.turned).padStart(5)} pairs of boxes turned, nothing moved in ${counts.still}`
    yield* Console.log(`${all.length} diagrams`)
    yield* Console.log(`${additions} drawn with one node more:`)
    yield* Console.log(line("afresh", one.fresh, additions))
    yield* Console.log(line("near", one.near, additions))
    yield* Console.log(`${reorders} drawn with their nodes written in the other order:`)
    yield* Console.log(line("afresh", rewritten.fresh, reorders))
    yield* Console.log(line("near", rewritten.near, reorders))
    yield* Console.log("A layout with one node added, median ms:")
    for (const row of times()) yield* Console.log(`  ${String(row.nodes).padStart(3)} nodes  afresh ${row.fresh.toFixed(2)}  near ${row.near.toFixed(2)}`)
  }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
}
