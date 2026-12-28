/**
 * Ishikawa. In a wide room a fish: the effect at the head, the spine running to it, the categories on slanted bones
 * above and below it in pairs, each cause on a twig off its parent's bone, the twigs turning at each level (Pele's
 * fish). In a narrow one, or for a model that names an engine, an indented outline on that engine: the effect, then
 * each cause under the one it explains. In the fish, `Nudge` moves a cause with its words, its bone bending from where
 * it leaves its parent's.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as Kit from "@effect-diagram/core/kit/Graph"
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Tree from "@effect-diagram/core/kit/Tree"
import type * as Part from "@effect-diagram/doc/Part"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import type { Ishikawa } from "./model.ts"

type Cause = Ishikawa["causes"][number]
type Kids = ReturnType<typeof Tree.kidsOf<Cause>>
/** A twig: how far back along the category's bone it starts, where its words end, and how far off the spine it is. */
interface Bone {
  readonly cause: Cause
  readonly from: Bone | undefined
  readonly flat: boolean
  readonly words: S.Words
  readonly at: number
  readonly end: number
  rise: number
}

const SLANT = 0.5
const FIRST = 14
const GAP = 6
const END = 8
const STEP = 22
const STUB = 18
const TEXT = 5
const PAIR = 26
const HEAD = 34
const TAIL = 28

const collections: ReadonlyArray<Part.Keying> = [{ key: "causes", id: "id" }]
const partOf = (c: Cause) => `causes/${c.id}`
const nameOf = (c: Cause) => c.label ?? c.id
const roots = (model: Ishikawa) => Tree.kidsOf(model.causes).get(undefined) ?? []

/** The effect stressed in the list, and each category bold, under the author's rules. */
const EFFECT: Look.Style = { fill: "accentTint", stroke: "accentLine", weight: 600 }
const CATEGORY: Look.Style = { weight: 600 }

/** Each cause, a category marked one, for look rules to test. */
const derive = (model: Ishikawa): Ishikawa => {
  const top = new Set(roots(model))
  return { ...model, causes: Array.map(model.causes, (c) => (top.has(c) ? { ...c, category: true } : c)) }
}

const describe = (model: Ishikawa): string => {
  const cats = roots(model)
  return D.says({
    title: model.title,
    kind: "Ishikawa diagram",
    counts: [[model.causes.length - cats.length, "cause", "causes"]],
    within: [cats.length, "category", "categories"],
    detail: model.effect === undefined ? "" : `, for the effect ${model.effect}`,
    items: D.namesOf(cats)
  })
}

/** A category's twigs: level ones, and between them ones along the slant, each a row further off the spine. */
const grow = (s: S.Sheet, kids: Kids, category: Cause, up: boolean) => {
  const label = s.words(nameOf(category), "body", { width: 180 })
  const width = label.width + 20
  const bones: Array<Bone> = []
  let rise = FIRST
  let reach = width / 2
  const walk = (parent: Cause, depth: number, from?: Bone) => {
    const list = kids.get(parent.id) ?? []
    const flat = depth % 2 === 0
    Array.forEach(up ? Array.reverse(list) : list, (cause, slot) => {
      const fill = depth > 2 ? "text2" : "text"
      const words = s.words(nameOf(cause), "label", { width: 200, fill })
      const under = kids.get(cause.id)?.length ?? 0
      const at = (from?.at ?? 0) - (flat ? 0 : (list.length - slot) * STEP)
      const end = at - (!flat ? 0 : under > 0 ? (under + 1) * STEP : STUB) - TEXT
      const bone: Bone = { cause, from, flat, words, at, end, rise: 0 }
      const row = () => {
        const tall = Math.max(words.height, words.font.size * 1.5) + GAP
        bone.rise = rise + tall / 2
        rise += tall
      }
      bones.push(bone)
      reach = Math.max(reach, words.width - end)
      if (flat) row()
      walk(cause, depth + 1, bone)
      if (!flat) row()
    })
  }
  walk(category, 2)
  return { part: partOf(category), label, width, height: label.height + 10, bones, rise: rise + END, reach }
}

const fish = (model: Ishikawa, attempt: Diagram.DrawAttempt, kids: Kids) => {
  const s = S.sheet("ishikawa", model, attempt, { collections, compact: true })
  const { stroke } = s.m
  const line = { stroke: "edge", strokeWidth: stroke.edge }
  const head = s.words(model.effect, "body", { weight: 600, width: 200 })
  const tall = Math.max(head.height + 24, 48)
  const wide = head.width + 24 + tall / 2
  const cats = Array.map(kids.get(undefined) ?? [], (c, i) => grow(s, kids, c, i % 2 === 0))
  // Each pair clear of the pair before it.
  let x = -HEAD
  const xs = Array.map(cats, (_, i) => {
    const gap = (k: number) => (cats[k - 2]?.reach ?? 0) + (cats[k]?.width ?? 0) / 2
    if (i > 0 && i % 2 === 0) x -= Math.max(gap(i), gap(i + 1)) + PAIR
    return x
  })
  s.arrow(undefined, "spine", [[cats.length > 0 ? x - TAIL : x, 0], [0, 0]])
  Array.forEach(cats, ({ bones, height, label, part, rise: own, width }, i) => {
    const sign = i % 2 === 0 ? -1 : 1
    const spot = (at: number, rise: number, moved?: string): S.At => {
      const [dx, dy] = moved === undefined ? [0, 0] : s.nudge(moved)
      return [(xs[i] ?? 0) + at - rise * SLANT + dx, sign * rise + dy]
    }
    const [endX, endY] = spot(0, Math.max(own, tall / 2 + 14), part)
    s.arrow(part, "", [[endX, endY], spot(0, 0)])
    for (const { at, cause, end, flat, from, rise, words } of bones) {
      const twig = partOf(cause)
      const start = spot(at, flat ? rise : from?.rise ?? 0, from && partOf(from.cause))
      const [toX, toY] = spot(end, rise, twig)
      s.path(twig, "", D.poly([...start, toX + TEXT, toY]), line)
      s.text(twig, "label", words, [toX, toY - words.height / 2], { anchor: "end" })
    }
    const y = endY + (sign * height) / 2
    const paint = { fill: "surface", stroke: "border", strokeWidth: stroke.border }
    s.rect(part, "box", [endX - width / 2, y - height / 2, width, height], paint, { radius: 4 })
    s.text(part, "label", label, [endX, y - label.height / 2], { anchor: "middle" })
  })
  const paint = { fill: "accentTint", stroke: "accentLine", strokeWidth: stroke.border }
  s.rect(undefined, "effect", [0, -tall / 2, wide, tall], paint, { radius: tall / 2 })
  s.text(undefined, "effect#label", head, [wide / 2, -head.height / 2], { anchor: "middle" })
  return s.done(describe(model))
}

const list = (model: Ishikawa, attempt: Diagram.DrawAttempt) => {
  const top = model.effect === undefined ? undefined : "effect"
  const { edges, nodes } = Tree.spec("causes", derive(model).causes, (c) => ({ label: nameOf(c), shape: "text" }), top)
  const effect = { key: "effect", id: "effect", element: undefined, label: model.effect ?? "", shape: "stadium" }
  const { look } = attempt
  const { metrics } = look
  const tight = { ...metrics, space: { ...metrics.space, nodePadding: [2, 6] as const } }
  const spec = {
    type: "ishikawa",
    title: model.title,
    description: model.description ?? describe(model),
    nodes: top === undefined ? nodes : [effect, ...nodes],
    edges,
    groups: []
  }
  return Effect.map(Kit.draw(spec, { ...attempt, look: { ...look, metrics: tight } }), (scene) => ({
    ...scene,
    marks: Array.map(scene.marks, (mark) => {
      const { part, ...rest } = mark
      return part === "effect" ? rest : mark
    })
  }))
}

export const drawable: Diagram.Drawable<Ishikawa> = {
  name: "ishikawa",
  describe,
  drawing: (model, attempt) =>
    attempt.settings.engine === undefined
      ? fish(model, attempt, Tree.kidsOf(derive(model).causes))
      : list(model, attempt),
  forms: [
    { name: "fish", settings: () => ({}), tight: false },
    { name: "list", settings: () => ({ engine: "tree", spacing: { node: 3, rank: 20 } }), tight: false }
  ],
  engines: Tree.engines,
  draws: (scene) => (scene.engine === "ishikawa" ? [] : Kit.DRAWS),
  derive,
  styles: (model) => [["effect", EFFECT], ...Array.map(roots(model), (c) => [partOf(c), CATEGORY] as const)]
}
