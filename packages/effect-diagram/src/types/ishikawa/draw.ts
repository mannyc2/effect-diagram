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
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import * as Compose from "../../internal/compose.ts"
import * as Kit from "../../internal/graph.ts"
import { counted } from "../../internal/keys.ts"
import * as Order from "../../internal/order.ts"
import * as Run from "../../internal/run.ts"
import * as Scenes from "../../internal/scene.ts"
import { kidsOf } from "../../internal/treeReader.ts"
import { nudge } from "../../internal/unhonored.ts"
import type * as Layout from "../../Layout.ts"
import type * as Look from "../../Look.ts"
import type * as Scene from "../../Scene.ts"
import type * as Text from "../../Text.ts"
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

const [SLANT, FIRST, GAP, END, STEP, STUB, TEXT, PAIR, HEAD, TAIL, ARROW] = [0.5, 14, 6, 8, 22, 18, 5, 26, 34, 28, 8]
const LEN = 1.118033988749895

/** The list's head in the accent tint and its categories bold; an author's rule on the same causes wins. */
const RULES: ReadonlyArray<Look.Rule> = [
  { when: { where: { effect: { is: true } } }, set: { fill: "accentTint", stroke: "accentLine", weight: 600 } },
  { when: { where: { category: { is: true } } }, set: { weight: 600 } }
]

/** Alt text: the effect, the counts, and the categories. */
export const describe = (model: Ishikawa): string => {
  const cats = kidsOf(model.causes).get(undefined) ?? []
  const head = `${model.title ?? "An Ishikawa diagram"}: ${model.effect ?? "an effect"}`
  const list = cats.slice(0, 6).map((c) => c.label ?? c.id).join("; ")
  const causes = counted(model.causes.length - cats.length, "cause", "causes")
  return `${head}, from ${causes} in ${counted(cats.length, "category", "categories")}${list ? `: ${list}` : ""}.`
}

type Measure = (text: string, f: Text.Font, maxWidth: number) => Text.Box
const arrange = (cat: Cause, up: boolean, kids: Kids, measure: Measure, body: Text.Font, small: Text.Font) => {
  const label = measure(cat.label ?? cat.id, body, 180)
  const [bones, rows]: [Array<Bone>, Array<number>] = [[], []]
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
    const [index, list] = [bones.length, kids.get(f.c.id) ?? []]
    const box = measure(f.c.label ?? f.c.id, small, 200)
    bones.push({
      c: f.c,
      depth: f.depth,
      parent: f.parent,
      slot: f.slot,
      kids: list.length,
      box,
      rise: 0,
      at: 0,
      end: 0
    })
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

const fish = (model: Ishikawa, context: Diagram.Context, kids: Kids): Scene.Scene => {
  const m = context.look.metrics
  const [body, small, bold, titleFont] = [
    Order.fontOf(m, "body"),
    Order.fontOf(m, "label"),
    Order.fontOf(m, "body", 600),
    Order.fontOf(m, "title")
  ]
  const measure = (text: string, f: Text.Font, maxWidth: number) => context.measure({ text, font: f, maxWidth })
  const marks: Array<Scene.Mark> = []
  const ink = { fill: "none", stroke: "edge", strokeWidth: m.stroke.edge }
  const stroke = (id: string, part: string | undefined, ...xy: Array<number>) =>
    marks.push(Order.path(id, "edge", part, Order.poly(xy), ink))
  const arrow = (id: string, part: string | undefined, x: number, y: number, dx: number, dy: number) => {
    const [bx, by] = [x - dx * ARROW, y - dy * ARROW]
    marks.push(
      Order.path(id, "decoration", part, Order.poly([x, y, bx - dy * 4, by + dx * 4, bx + dy * 4, by - dx * 4, x, y]), {
        fill: "edge"
      }, true)
    )
  }
  const text = (id: string, box: Text.Box, font: Text.Font, x: number, mid: number, anchor: Anchor, fill = "text") => {
    const part = id.startsWith("causes/") ? id.split("#")[0] : undefined
    marks.push(
      Order.text(id, part, id === "title" ? "title" : "label", { box, font }, [x, mid - box.height / 2], fill, anchor)
    )
  }
  const head = measure(model.effect ?? "", bold, 200)
  const headH = Math.max(head.height + 24, 48)
  const headW = head.width + 24 + headH / 2
  const cats = (kids.get(undefined) ?? []).map((c, i) => arrange(c, i % 2 === 0, kids, measure, body, small))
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
  cats.forEach((cat, i) => {
    const [sign, ax, key] = [i % 2 === 0 ? -1 : 1, xs[i] ?? 0, `causes/${cat.cat.id}`]
    const px = (at: number, rise: number) => ax + at - rise * SLANT
    const [endX, endY, trim] = [px(0, cat.rise), sign * cat.rise, ARROW - 1]
    stroke(key, key, ax - (SLANT / LEN) * trim, (sign * trim) / LEN, endX, endY)
    arrow(`${key}#head`, key, ax, 0, SLANT / LEN, -sign / LEN)
    for (const b of cat.bones) {
      const [y, part, from] = [sign * b.rise, `causes/${b.c.id}`, cat.bones[b.parent]?.rise ?? 0]
      if (b.depth % 2 === 0) stroke(part, part, px(b.at, b.rise), y, px(b.end + TEXT, b.rise), y)
      else stroke(part, part, px(b.at, from), sign * from, px(b.at, b.rise), y)
      text(`${part}#label`, b.box, small, px(b.end, b.rise), y, "end", b.depth > 2 ? "text2" : "text")
    }
    const boxY = endY + (sign * cat.boxH) / 2
    marks.push(
      Order.rect(`${key}#box`, "node", key, [endX - cat.boxW / 2, boxY - cat.boxH / 2, cat.boxW, cat.boxH], {
        fill: "surface",
        stroke: "border",
        strokeWidth: m.stroke.border
      }, 4)
    )
    text(`${key}#label`, cat.label, body, endX, boxY, "middle")
  })
  marks.push(
    Order.rect("effect", "node", undefined, [0, -headH / 2, headW, headH], {
      fill: "accentTint",
      stroke: "accentLine",
      strokeWidth: m.stroke.border
    }, headH / 2)
  )
  text("effect#label", head, bold, headW / 2, 0, "middle")
  const margin = context.width !== undefined && context.width < 480 ? m.space.margin.narrow : m.space.margin.wide / 2
  const title = model.title === undefined || model.title === "" ? undefined : measure(model.title, titleFont, 4000)
  const top = margin + (title === undefined ? 0 : title.height + 12)
  const up = new Map([...kids].flatMap(([p, cs]) => (p === undefined ? [] : cs.map((c) => [c.id, `causes/${p}`]))))
  const keyed = model.causes.map((c) =>
    ["causes", c.id, up.has(c.id) ? c : { ...c, category: true }, `causes/${c.id}`] as const
  )
  const moved = nudge("ishikawa", context, { marks, points: {} }, {
    parts: keyed,
    ends: (k) => (k.id === k.part ? [up.get(k.id.slice(7)) ?? "", k.id] : undefined),
    fixed: (k) => k.id.endsWith("#head")
  })
  const look = Order.styled(context.look, "ishikawa", () => keyed, model.look?.rules, /^#box$/)
  const painted = look.paint(moved.marks)
  const b = Scenes.bounds(painted)
  const shifted = painted.map((k) => Scenes.move(k, margin - b.x, top - b.y))
  if (title !== undefined) {
    shifted.push(Order.text("title", undefined, "title", { box: title, font: titleFont }, [margin, margin]))
  }
  const base = Scenes.empty(Math.max(b.width, title?.width ?? 0) + 2 * margin, top + b.height + margin)
  return {
    ...base,
    type: "ishikawa",
    title: model.title ?? "",
    description: model.description ?? describe(model),
    marks: shifted,
    layout: moved.problems,
    fit: { ...base.fit, problems: look.problems }
  }
}

/** The list: the effect as the root of an outline, each category under it, each cause under its own. */
const list = (model: Ishikawa, context: Diagram.Context, kids: Kids) => {
  const head = { key: "effect", id: "effect", element: { effect: true }, label: model.effect ?? "", shape: "stadium" }
  const top = model.effect === undefined ? [] : [head]
  const cats = new Set(kids.get(undefined))
  const nodes = model.causes.map((c) => ({
    key: `causes/${c.id}`,
    id: c.id,
    element: cats.has(c) ? { ...c, category: true } : c,
    label: c.label ?? c.id,
    shape: "text"
  }))
  const line = { line: "solid" as const, head: "none", tail: "none", element: undefined }
  const edges = Array.from(kids).flatMap(([p, cs]) =>
    p === undefined && top.length === 0 ? [] : cs.map((c) => ({
      ...line,
      key: `lines/${c.id}`,
      id: c.id,
      from: p === undefined ? "effect" : `causes/${p}`,
      to: `causes/${c.id}`
    }))
  )
  const m = context.look.metrics
  const look = {
    ...context.look,
    metrics: { ...m, space: { ...m.space, nodePadding: [2, 6] as const } },
    rules: [...RULES, ...context.look.rules]
  }
  const spec = {
    type: "ishikawa",
    title: model.title,
    description: model.description ?? describe(model),
    nodes: [...top, ...nodes],
    edges,
    groups: []
  }
  return Run.map(Kit.draw(spec, { ...context, look }), (scene) => ({
    ...scene,
    marks: scene.marks.map((k) =>
      k.part?.startsWith("lines/")
        ? { ...k, part: `causes/${k.part.slice(6)}` }
        : k.part === "effect"
        ? { ...k, part: undefined }
        : k
    )
  }))
}

export const drawing: Diagram.Drawing<Ishikawa> = (model, context) => {
  const kids = kidsOf(model.causes)
  return context.settings.engine === undefined ? Run.done(fish(model, context, kids)) : list(model, context, kids)
}

export const forms: ReadonlyArray<Fit.Form<Ishikawa>> = [
  { name: "fish", settings: () => ({}), tight: false },
  { name: "list", settings: () => ({ engine: "tree", spacing: { node: 3, rank: 20 } }), tight: false }
]

/** The tree engine for the list (the default), then layered and manual, for a model that names one. */
export const engines: ReadonlyArray<Layout.Engine> = [Compose.tree, Compose.layered, Compose.manual]

export const drawable: Diagram.Drawable<Ishikawa> = { name: "ishikawa", drawing, forms, engines }
