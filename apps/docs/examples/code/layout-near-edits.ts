// Edits drawn near the drawing before them. `at(p, width, previous)` is `Diagram.draw(diagram, model, { width,
// previous })` measured with the bundled tables: given the scene drawn before, the graph engines start from it, so
// the nodes an edit leaves alone stay about where they were. Each text is drawn both ways at each width, and the
// moves of the nodes an edit leaves alone are measured on screen (each scene's points, times its fit's scale).
import type * as Scene from "effect-diagram/Scene"
import * as Transition from "effect-diagram/Transition"
import type { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import { at, prepare } from "../../src/draw.ts"
import reuse from "../flowchart-http-cache-reuse.ts"
import { edits } from "../layout-near-edits.ts"

const texts = Array.map(
  [reuse.text, ...Array.map(edits, (e) => e.text)],
  (text) => prepare("mermaid", text, "flowchart")
)

/** The six texts at a width: each drawn fresh, and each drawn from the drawing before it. */
const drawn = (width: number) => {
  const fresh = Array.map(texts, (p) => at(p, width).scene)
  const near = Array.reduce(texts.slice(1), fresh.slice(0, 1), (done, p) => [...done, at(p, width, done.at(-1)).scene])
  return { width, fresh, near }
}
export const wide = drawn(1440)
export const narrow = drawn(390)

/** The nodes edit `k` (1 to 5) leaves alone: in the text before it and after, with the same label and shape. */
export const untouched = (k: number): ReadonlyArray<string> => {
  const nodes = (i: number) => (texts[i]?.checked as Flowchart | undefined)?.nodes ?? []
  const before = new Map(Array.map(nodes(k - 1), (n) => [n.id, n]))
  const same = (n: Flowchart["nodes"][number]) => {
    const was = before.get(n.id)
    return was !== undefined && was.label === n.label && was.shape === n.shape
  }
  return Array.map(Array.filter(nodes(k), same), (n) => `nodes/${n.id}`)
}

/** How far a node moved on screen from one scene to the next. */
const moved = (a: Scene.Scene | undefined, b: Scene.Scene | undefined, part: string): number => {
  const p = a?.points[part]
  const q = b?.points[part]
  if (a === undefined || b === undefined || p === undefined || q === undefined) return NaN
  return Math.hypot(q.x * b.fit.scale - p.x * a.fit.scale, q.y * b.fit.scale - p.y * a.fit.scale)
}

const median = (xs: ReadonlyArray<number>): number => {
  const s = Array.sort(xs, Number.Order)
  const h = s.length >> 1
  return s.length % 2 === 1 ? s[h] ?? NaN : ((s[h - 1] ?? NaN) + (s[h] ?? NaN)) / 2
}

/** The moves of the nodes each edit leaves alone, over the five edits: drawn fresh, and drawn near. */
export const moves = (d: typeof wide) => {
  const way = (scenes: ReadonlyArray<Scene.Scene>) => {
    const ds = Array.flatMap(
      edits,
      (_, i) => Array.map(untouched(i + 1), (part) => moved(scenes[i], scenes[i + 1], part))
    )
    return { median: median(ds), largest: Number.ReducerMax.combineAll(ds), count: ds.length }
  }
  return { fresh: way(d.fresh), near: way(d.near) }
}

const [before, first] = wide.near
if (before === undefined || first === undefined) throw new Error("the texts drew no scenes")
/** The first edit played from the drawing before it: what it leaves alone barely moves. */
export const played = Transition.between(before, first, { duration: 600 })
