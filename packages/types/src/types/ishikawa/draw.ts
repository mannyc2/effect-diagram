/**
 * Ishikawa, part 2 of 4: the drawing, Schema-free. Forms, widest first:
 * - `fish`: the effect at the head, the spine running to it, the categories on slanted bones alternating above and
 *   below in pairs, each cause on a twig off its parent's bone, the twigs turning at each level (Pele's fish).
 * - `list`: an indented outline on the tree engine, the effect first and each cause under the one it explains.
 *
 * A model that names an engine (`layout.engine`) is drawn as the list on that engine. In the fish, `Nudge` moves a
 * cause with its words, its bone bending from where it leaves its parent's, and every other rule is `unhonored`; the
 * look's rules paint a cause's box, words and bone.
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as D from "@effect-diagram/core/kit/Draw"
import * as Kit from "@effect-diagram/core/kit/Graph"
import { kidsOf } from "@effect-diagram/core/kit/Tree"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as String from "effect/String"
import type { Ishikawa } from "./model.ts"

type Cause = Ishikawa["causes"][number]
type Anchor = "start" | "middle" | "end"
type Kids = ReadonlyMap<string | undefined, ReadonlyArray<Cause>>
interface Bone {
  readonly c: Cause
  readonly depth: number
  readonly parent: number
  readonly slot: number
  readonly kids: number
  readonly box: Text.Box
  rise: number
  at: number
  end: number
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
const ARROW = 8
const LEN = 1.118033988749895

/** The effect stressed in the list, and each category bold, under the author's rules. */
const EFFECT: Look.Style = { fill: "accentTint", stroke: "accentLine", weight: 600 }
const CATEGORY: Look.Style = { weight: 600 }
// pattern-exception: PAT-04 — the categories' ids (bench: ishikawa draw 1.020 with Effect's map here and in withCategory, 0.991 native)
// oxlint-disable-next-line effecttsgo/prefer-effect-array
const rootIds = (kids: Kids) => new Set((kids.get(undefined) ?? []).map((c) => c.id))
const withCategory = (model: Ishikawa, kids: Kids = kidsOf(model.causes)): ReadonlyArray<Cause> => {
  const top = rootIds(kids)
  // pattern-exception: PAT-04 — every cause, marked a category or not (bench: ishikawa draw 1.020 with Effect's map here and in rootIds, 0.991 native)
  // oxlint-disable-next-line effecttsgo/prefer-effect-array
  return model.causes.map((c) => (top.has(c.id) ? { ...c, category: true } : c))
}
const derive = (model: Ishikawa): Ishikawa => ({ ...model, causes: withCategory(model) })

/** Alt text: the effect, the counts, and the categories. */
export const describe = (model: Ishikawa): string => {
  const cats = kidsOf(model.causes).get(undefined) ?? []
  return D.says({
    title: model.title,
    kind: "Ishikawa diagram",
    counts: [[model.causes.length - cats.length, "cause", "causes"]],
    within: [cats.length, "category", "categories"],
    detail: model.effect === undefined ? "" : `, for the effect ${model.effect}`,
    items: D.namesOf(cats)
  })
}

type Measure = (text: string, f: Text.Font, maxWidth: number) => Text.Box
const arrange = (cat: Cause, up: boolean, kids: Kids, measure: Measure, body: Text.Font, small: Text.Font) => {
  const label = measure(cat.label ?? cat.id, body, 180)
  const bones: Array<Bone> = []
  const rows: Array<number> = []
  const stack: Array<{ c: Cause; depth: number; parent: number; slot: number; bone: number }> = []
  const seen = new Set<string>([cat.id])
  const push = (list: ReadonlyArray<Cause>, depth: number, parent: number) => {
    for (let slot = list.length - 1; slot >= 0; slot--) {
      const c = list[up ? list.length - 1 - slot : slot]
      if (c === undefined || seen.has(c.id)) continue
      seen.add(c.id)
      stack.push({ c, depth, parent, slot, bone: -1 })
    }
  }
  push(kids.get(cat.id) ?? [], 2, -1)
  for (let f = stack.pop(); f !== undefined; f = stack.pop()) {
    if (f.bone !== -1) {
      rows.push(f.bone)
      continue
    }
    const index = bones.length
    const list = kids.get(f.c.id) ?? []
    const box = measure(f.c.label ?? f.c.id, small, 200)
    const { c, depth, parent, slot } = f
    bones.push({ c, depth, parent, slot, kids: list.length, box, rise: 0, at: 0, end: 0 })
    if (f.depth % 2 === 0) rows.push(index)
    else stack.push({ ...f, bone: index })
    push(list, f.depth + 1, index)
  }
  let rise = FIRST
  for (const i of rows) {
    const b = bones[i]
    if (b === undefined) continue
    const h = Math.max(b.box.height, small.size * 1.5) + GAP
    b.rise = rise + h / 2
    rise += h
  }
  const boxW = label.width + 20
  let reach = boxW / 2
  for (const b of bones) {
    const p = bones[b.parent]
    b.at = b.depth % 2 === 0 ? (p?.at ?? 0) : (p?.at ?? 0) - ((p?.kids ?? 0) - b.slot) * STEP
    b.end = b.at - (b.depth % 2 === 1 ? 0 : b.kids > 0 ? (b.kids + 1) * STEP : STUB) - TEXT
    reach = Math.max(reach, b.box.width - b.end)
  }
  return { cat, label, boxW, boxH: label.height + 10, bones, rise: rise + END, reach }
}

const fish = (model: Ishikawa, context: Diagram.DrawEnv, kids: Kids): Scene.Scene => {
  const m = context.look.metrics
  const body = D.fontOf(m, "body")
  const small = D.fontOf(m, "label")
  const bold = D.fontOf(m, "body", { weight: 600 })
  const measure = (text: string, f: Text.Font, maxWidth: number) => context.measure({ text, font: f, maxWidth })
  const marks: Array<Scene.Mark> = []
  const ink = { fill: "none", stroke: "edge", strokeWidth: m.stroke.edge }
  const stroke = (id: string, part: string | undefined, ...xy: Array<number>) =>
    marks.push(D.path(id, "edge", part, D.poly(xy), ink))
  const arrow = (id: string, part: string | undefined, x: number, y: number, dx: number, dy: number) =>
    marks.push(D.arrowHead(id, part, "decoration", x, y, dx, dy, ARROW, "edge"))
  const text = (id: string, box: Text.Box, font: Text.Font, x: number, mid: number, anchor: Anchor, fill = "text") => {
    const part = String.startsWith(id, "causes/") ? String.split(id, "#")[0] : undefined
    marks.push(D.text(id, part, "label", box, font, [x, mid - box.height / 2], fill, anchor))
  }
  const head = measure(model.effect ?? "", bold, 200)
  const headH = Math.max(head.height + 24, 48)
  const headW = head.width + 24 + headH / 2
  const cats = Array.map(kids.get(undefined) ?? [], (c, i) => arrange(c, i % 2 === 0, kids, measure, body, small))
  for (const c of cats) c.rise = Math.max(c.rise, headH / 2 + 14)
  const xs: Array<number> = []
  let x = -HEAD
  for (let i = 0; i < cats.length; i += 2) {
    const gap = (s: number) => (cats[i - 2 + s]?.reach ?? 0) + (cats[i + s]?.boxW ?? 0) / 2
    if (i > 0) x -= Math.max(gap(0), gap(1)) + PAIR
    xs.push(x, x)
  }
  stroke("spine", undefined, cats.length > 0 ? x - TAIL : -HEAD, 0, 1 - ARROW, 0)
  arrow("spine#head", undefined, 0, 0, 1, 0)
  const boxPaint = { fill: "surface", stroke: "border", strokeWidth: m.stroke.border }
  const headPaint = { fill: "accentTint", stroke: "accentLine", strokeWidth: m.stroke.border }
  Array.forEach(cats, (cat, i) => {
    const sign = i % 2 === 0 ? -1 : 1
    const ax = xs[i] ?? 0
    const key = `causes/${cat.cat.id}`
    const px = (at: number, rise: number) => ax + at - rise * SLANT
    const endX = px(0, cat.rise)
    const endY = sign * cat.rise
    const trim = ARROW - 1
    stroke(key, key, ax - (SLANT / LEN) * trim, (sign * trim) / LEN, endX, endY)
    arrow(`${key}#head`, key, ax, 0, SLANT / LEN, -sign / LEN)
    for (const b of cat.bones) {
      const y = sign * b.rise
      const part = `causes/${b.c.id}`
      const from = cat.bones[b.parent]?.rise ?? 0
      if (b.depth % 2 === 0) stroke(part, part, px(b.at, b.rise), y, px(b.end + TEXT, b.rise), y)
      else stroke(part, part, px(b.at, from), sign * from, px(b.at, b.rise), y)
      text(`${part}#label`, b.box, small, px(b.end, b.rise), y, "end", b.depth > 2 ? "text2" : "text")
    }
    const boxY = endY + (sign * cat.boxH) / 2
    marks.push(
      D.rect(`${key}#box`, "node", key, [endX - cat.boxW / 2, boxY - cat.boxH / 2, cat.boxW, cat.boxH], boxPaint, 4)
    )
    text(`${key}#label`, cat.label, body, endX, boxY, "middle")
  })
  marks.push(D.rect("effect", "node", undefined, [0, -headH / 2, headW, headH], headPaint, headH / 2))
  text("effect#label", head, bold, headW / 2, 0, "middle")
  const up = new Map(
    Array.flatMap([...kids], ([p, cs]) => (p === undefined ? [] : Array.map(cs, (c) => [c.id, `causes/${p}`])))
  )
  const keyed = Array.map(withCategory(model, kids), (c) => ["causes", c.id, c, `causes/${c.id}`] as const)
  const moved = D.nudge("ishikawa", context, { marks, points: {} }, {
    parts: keyed,
    ends: (k) => (k.id === k.part ? [up.get(String.slice(k.id, 7)) ?? "", k.id] : undefined),
    fixed: (k) => String.endsWith(k.id, "#head")
  })
  const margin = D.marginOf(m, context.width)
  return D.frameScene(
    "ishikawa",
    m,
    context.measure,
    context.width,
    margin,
    Scene.bounds(moved.marks),
    moved.marks,
    {
      title: model.title,
      description: model.description ?? describe(model),
      titleMaxWidth: 4000,
      layout: moved.problems
    }
  )
}

/** The list: the effect as the root of an outline, each category under it, each cause under its own. */
const list = (model: Ishikawa, context: Diagram.DrawEnv, kids: Kids) => {
  const head = {
    key: "effect",
    id: "effect",
    element: undefined,
    label: model.effect ?? "",
    shape: "stadium"
  }
  const top = model.effect === undefined ? [] : [head]
  const nodes = Array.map(withCategory(model, kids), (c) => ({
    key: `causes/${c.id}`,
    id: c.id,
    element: c,
    label: c.label ?? c.id,
    shape: "text"
  }))
  const line = { line: "solid" as const, head: "none", tail: "none", element: undefined }
  const edges = Array.flatMap(
    globalThis.Array.from(kids),
    ([p, cs]) =>
      p === undefined && top.length === 0 ? [] : Array.map(cs, (c) => ({
        ...line,
        key: `lines/${c.id}`,
        part: `causes/${c.id}`,
        id: c.id,
        from: p === undefined ? "effect" : `causes/${p}`,
        to: `causes/${c.id}`
      }))
  )
  const m = context.look.metrics
  const look = {
    ...context.look,
    metrics: { ...m, space: { ...m.space, nodePadding: [2, 6] as const } }
  }
  const spec = {
    type: "ishikawa",
    title: model.title,
    description: model.description ?? describe(model),
    nodes: [...top, ...nodes],
    edges,
    groups: []
  }
  return Kernel.map(Kit.draw(spec, { ...context, look }), (scene) => ({
    ...scene,
    marks: Array.map(scene.marks, (k) => (k.part === "effect" ? { ...k, part: undefined } : k))
  }))
}

export const drawing: Diagram.Drawing<Ishikawa> = (model, context) => {
  const kids = kidsOf(model.causes)
  return context.settings.engine === undefined ? Kernel.done(fish(model, context, kids)) : list(model, context, kids)
}

export const forms: ReadonlyArray<Fit.Form<Ishikawa>> = [
  { name: "fish", settings: () => ({}), tight: false },
  { name: "list", settings: () => ({ engine: "tree", spacing: { node: 3, rank: 20 } }), tight: false }
]

/** The tree engine for the list (the default), then layered and manual, for a model that names one. */
export const engines: ReadonlyArray<Layout.Engine> = [Layout.tree, Layout.layered, Layout.manual]

export const drawable: Diagram.Drawable<Ishikawa> = {
  name: "ishikawa",
  describe,
  drawing,
  forms,
  engines,
  draws: (scene) => (scene.engine === "none" ? [] : Kit.DRAWS),
  derive,
  styles: (model) => [
    ["effect", EFFECT],
    ...Array.map(kidsOf(model.causes).get(undefined) ?? [], (c) => [`causes/${c.id}`, CATEGORY] as const)
  ]
}
