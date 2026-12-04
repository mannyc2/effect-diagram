// Edits drawn near the drawing before them. `at(p, width, previous)` is `Diagram.draw(diagram)(model, { width,
// previous })` measured with the bundled tables: given the scene drawn before, the graph engines start from it, so
// the nodes an edit leaves alone stay about where they were. Each text is drawn both ways at each width, and the
// moves of the nodes an edit leaves alone are measured on screen (each scene's points, times its fit's scale).
import * as Motion from "effect-diagram/Motion"
import type * as Scene from "effect-diagram/Scene"
import type { Model_ } from "effect-diagram/types/flowchart"
import { at, prepare } from "../../src/draw.ts"
import reuse from "../flowchart-http-cache-reuse.ts"
import { edits } from "../layout-near-edits.ts"

const texts = [reuse.text, ...edits.map((e) => e.text)].map((text) => prepare("mermaid", text, "flowchart"))

/** The six texts at a width: each drawn fresh, and each drawn from the drawing before it. */
const drawn = (width: number) => {
  const fresh = texts.map((p) => at(p, width).scene)
  const near = texts.slice(1).reduce((done, p) => [...done, at(p, width, done.at(-1)).scene], fresh.slice(0, 1))
  return { width, fresh, near }
}
export const wide = drawn(1440)
export const narrow = drawn(390)

/** The nodes edit `k` (1 to 5) leaves alone: in the text before it and after, with the same label and shape. */
export const untouched = (k: number): ReadonlyArray<string> => {
  const nodes = (i: number) => (texts[i]?.checked as Model_ | undefined)?.nodes ?? []
  const before = new Map(nodes(k - 1).map((n) => [n.id, n]))
  const same = (n: Model_["nodes"][number]) => {
    const was = before.get(n.id)
    return was !== undefined && was.label === n.label && was.shape === n.shape
  }
  return nodes(k).filter(same).map((n) => `nodes/${n.id}`)
}

/** How far a node moved on screen from one scene to the next. */
const moved = (a: Scene.Scene | undefined, b: Scene.Scene | undefined, part: string): number => {
  const [p, q] = [a?.points[part], b?.points[part]]
  if (a === undefined || b === undefined || p === undefined || q === undefined) return NaN
  return Math.hypot(q.x * b.fit.scale - p.x * a.fit.scale, q.y * b.fit.scale - p.y * a.fit.scale)
}

const median = (xs: ReadonlyArray<number>): number => {
  const s = [...xs].sort((x, y) => x - y)
  const h = s.length >> 1
  return s.length % 2 === 1 ? s[h] ?? NaN : ((s[h - 1] ?? NaN) + (s[h] ?? NaN)) / 2
}

/** The moves of the nodes each edit leaves alone, over the five edits: drawn fresh, and drawn near. */
export const moves = (d: typeof wide) => {
  const way = (scenes: ReadonlyArray<Scene.Scene>) => {
    const ds = edits.flatMap((_, i) => untouched(i + 1).map((part) => moved(scenes[i], scenes[i + 1], part)))
    return { median: median(ds), largest: Math.max(...ds), count: ds.length }
  }
  return { fresh: way(d.fresh), near: way(d.near) }
}

const [before, first] = wide.near
if (before === undefined || first === undefined) throw new Error("the texts drew no scenes")
/** The first edit played from the drawing before it: what it leaves alone barely moves. */
export const played = Motion.between(before, first, { duration: 600 })
