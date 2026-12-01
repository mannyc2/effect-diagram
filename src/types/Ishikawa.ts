/**
 * An ishikawa diagram, also called a fishbone: an effect at the head, the categories of its causes as bones
 * that meet the spine, and the causes of each category along its bone, nested as deep as the outline goes.
 * Categories alternate above and below the spine. A diagram too wide for its room is drawn as an indented list.
 *
 * A part's marks are named by the words from its category down, never by its place: `category:<words>` for a
 * category and `cause:<category>/<cause>/...` for a cause, each name numbered `#2` and on among its siblings where
 * two say the same, and the effect is `head`. The fish and the list use the same names.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/ishikawa/db.ts, render.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Entities from "../internal/text/Entities.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import * as Geometry from "../internal/model/Geometry.ts"
import type { Mark, Of, Picture, Segment, Words } from "../model/Mark.ts"
import { Path, r } from "../model/Mark.ts"
import * as Parts from "../internal/picture/Parts.ts"
import * as Frame from "../internal/kit/Frame.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Problem from "../model/Problem.ts"
import * as Type from "../draw/Type.ts"
import * as Forming from "../internal/draw/Forming.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * A category or a cause: its words, and the causes under it, in order.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Cause = Readonly<{ text: string; children: ReadonlyArray<Cause> }>

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const CauseSchema: Schema.Codec<Cause, Cause> = Schema.Struct({
    text: Schema.String.annotate({ description: "The cause's words" }),
    children: Schema.Array(Schema.suspend((): Schema.Codec<Cause, Cause> => CauseSchema)).annotate({ description: "The causes under this one, in order" })
  }).annotate({ ...Part.named("cause", { steps: true }), title: "Cause", description: "A category or a cause, and the causes under it" })
  return Schema.Struct({
    title: Schema.String.annotate({ description: "The diagram's name. Empty for none" }),
    effect: Schema.optionalKey(CauseSchema.annotate({ ...Part.named("effect"), description: "The effect at the head. Its children are the categories of causes. A diagram with none draws nothing" }))
  }).annotate({ title: "Ishikawa", description: "A fishbone diagram: an effect and the categories and causes behind it" })
})()
export type Model = typeof Model.Type

type Spec = Readonly<{ text: string; children?: ReadonlyArray<Spec> }>

const causeOf = (spec: Spec): Cause => ({ text: spec.text, children: (spec.children ?? []).map(causeOf) })

/**
 * A diagram from its effect, each cause with the causes under it.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = (spec: Readonly<{ title?: string | undefined; effect?: Spec | undefined }>): Model => ({
  title: spec.title ?? "",
  ...(spec.effect === undefined ? {} : { effect: causeOf(spec.effect) })
})

const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const found: Array<Problem.Problem> = []
  if (model.effect === undefined) {
    found.push(Problem.make({
      code: "ishikawa-empty",
      severity: "warning",
      path: "effect",
      what: "The diagram has no effect",
      why: "There is nothing to draw",
      fix: "Add the effect, with its categories of causes under it"
    }))
    return found
  }
  const visit = (cause: Cause, path: string): void => {
    if (cause.text.trim() === "") {
      found.push(Problem.make({
        code: "ishikawa-text",
        severity: "warning",
        path: `${path}.text`,
        what: path === "effect" ? "The effect has no words" : "A cause has no words",
        why: "It is drawn as an empty space",
        fix: "Give it its words, or take it out"
      }))
    }
    cause.children.forEach((child, index) => visit(child, `${path}.children[${index}]`))
  }
  visit(model.effect, "effect")
  return found
}

// ------------------------------------------------------------------------------------------------ draw

const SLANT = 0.5
const LENGTH = Math.hypot(SLANT, 1)
const FIRST_ROW = 14
const ROW_GAP = 6
const BONE_END = 8
const TWIG_STEP = 22
const STUB = 18
const TEXT_GAP = 5
const PAIR_GAP = 26
const HEAD_GAP = 34
const TAIL = 28
const BOX_PAD_X = 10
const BOX_PAD_Y = 5
const ARROW = 8

type Bone = {
  label: Words
  of: Of
  depth: number
  parent: number
  slot: number
  kids: number
  rise: number
  at: number
  textEnd: number
}

type Category = {
  of: Of
  label: Words
  boxW: number
  boxH: number
  bones: Array<Bone>
  rise: number
  reach: number
}

type Frame = { node: Cause; of: Of; depth: number; parent: number; slot: number; bone: number }

/**
 * Each category's and cause's name in its marks' ids, by its path into the model: the words of each cause from its
 * category down, joined by `/`. Each is escaped, with a `/` in it written `%2F`, and numbered among its siblings
 * where two say the same.
 */
const namesOf = (model: Model): ReadonlyMap<string, string> => {
  const names = new Map<string, string>()
  const walk = (children: ReadonlyArray<Cause>, of: Of, above: string | undefined): void => {
    const own = Parts.named(children.map((child) => child.text)).map((name) => name.replace(/\//g, "%2F"))
    children.forEach((child, i) => {
      const at = [...of, "children", i]
      const name = above === undefined ? (own[i] ?? String(i)) : `${above}/${own[i] ?? i}`
      names.set(at.join("."), name)
      walk(child.children, at, name)
    })
  }
  if (model.effect !== undefined) walk(model.effect.children, ["effect"], undefined)
  return names
}

type Measure = Type.Drawing["measure"]

const words = (text: string, size: number, measure: Measure, maxWidth: number, weight?: number): Words =>
  Label.layout(Parts.plain(text), { size, measure, maxWidth, align: "middle", ...(weight === undefined ? {} : { weight }) })

const arrange = (node: Cause, of: Of, up: boolean, measure: Measure, size: number, small: number): Category => {
  const label = words(node.text, size, measure, 180)
  const lineHeight = Math.round(small * 1.5)
  const bones: Array<Bone> = []
  const rows: Array<number> = []
  const stack: Array<Frame> = []
  const push = (children: ReadonlyArray<Cause>, parentOf: Of, depth: number, parent: number): void => {
    const n = children.length
    for (let slot = n - 1; slot >= 0; slot--) {
      const child = children[up ? n - 1 - slot : slot]
      if (child !== undefined) stack.push({ node: child, of: [...parentOf, "children", up ? n - 1 - slot : slot], depth, parent, slot, bone: -1 })
    }
  }
  push(node.children, of, 2, -1)
  for (let frame = stack.pop(); frame !== undefined; frame = stack.pop()) {
    if (frame.bone !== -1) {
      rows.push(frame.bone)
      continue
    }
    const index = bones.length
    bones.push({ label: words(frame.node.text, small, measure, 200), of: frame.of, depth: frame.depth, parent: frame.parent, slot: frame.slot, kids: frame.node.children.length, rise: 0, at: 0, textEnd: 0 })
    if (frame.depth % 2 === 0) rows.push(index)
    else {
      frame.bone = index
      stack.push(frame)
    }
    push(frame.node.children, frame.of, frame.depth + 1, index)
  }
  let rise = FIRST_ROW
  for (const index of rows) {
    const bone = bones[index]
    if (bone === undefined) continue
    const height = Math.max(bone.label.height, lineHeight) + ROW_GAP
    bone.rise = rise + height / 2
    rise += height
  }
  const boxW = label.width + 2 * BOX_PAD_X
  let reach = boxW / 2
  for (const bone of bones) {
    const parent = bone.parent === -1 ? undefined : bones[bone.parent]
    if (bone.depth % 2 === 0) {
      bone.at = parent === undefined ? 0 : parent.at
      bone.textEnd = bone.at - (bone.kids > 0 ? (bone.kids + 1) * TWIG_STEP : STUB) - TEXT_GAP
    } else {
      bone.at = (parent?.at ?? 0) - ((parent?.kids ?? 0) - bone.slot) * TWIG_STEP
      bone.textEnd = bone.at - TEXT_GAP
    }
    reach = Math.max(reach, bone.label.width - bone.textEnd)
  }
  return { of, label, boxW, boxH: label.height + 2 * BOX_PAD_Y, bones, rise: rise + BONE_END, reach }
}

type Laid = Readonly<{ marks: ReadonlyArray<Mark>; width: number; height: number }>

const line = (id: string, role: string, of: Of, segments: ReadonlyArray<Segment>, stroke = "line"): Mark => ({ id, role, of, shape: { type: "path", segments }, stroke, strokeWidth: 1.5 })

const layFish = (model: Model, size: number, measure: Measure, room: number | undefined): Laid => {
  const small = Math.max(10, Math.round(size * 0.9))
  const marks: Array<Mark> = []
  const title = Frame.title(model.title, { size, measure, width: Math.max(room === undefined ? 4000 : room - 2 * Frame.PAD, 160), plain: true })
  const titleH = title?.height ?? 0
  let minX = 0
  let maxX = 0
  let minY = 0
  let maxY = 0
  const body: Array<Mark> = []
  const names = namesOf(model)
  const root = model.effect
  if (root !== undefined) {
    const head = words(root.text, size, measure, 200, 600)
    const headH = Math.max(head.height + 24, 48)
    const headW = head.width + 24 + headH / 2
    const categories = root.children.map((node, i) => arrange(node, ["effect", "children", i], i % 2 === 0, measure, size, small))
    for (const category of categories) category.rise = Math.max(category.rise, headH / 2 + 14)
    const xs: Array<number> = []
    let x = -HEAD_GAP
    for (let i = 0; i < categories.length; i += 2) {
      if (i > 0) {
        let space = 0
        for (let side = 0; side < 2; side++) {
          const before = categories[i - 2 + side]
          const next = categories[i + side]
          if (before !== undefined) space = Math.max(space, before.reach + (next === undefined ? 0 : next.boxW / 2))
        }
        x -= space + PAIR_GAP
      }
      xs.push(x, x)
    }
    const tail = categories.length > 0 ? x - TAIL : -HEAD_GAP
    maxX = headW
    minX = tail
    minY = -headH / 2
    maxY = headH / 2
    body.push(line("spine", "spine", ["effect"], [["M", r(tail), 0], ["L", r(-(ARROW - 1)), 0]]))
    body.push({ id: "spine:arrow", role: "arrow", of: ["effect"], shape: Path.polygon(Geometry.arrowhead({ x: 0, y: 0 }, 1, 0, ARROW, 4)), fill: "line" })
    categories.forEach((category, i) => {
      const name = names.get(category.of.join(".")) ?? String(i)
      const sign = i % 2 === 0 ? -1 : 1
      const ax = xs[i] ?? 0
      const px = (at: number, rise: number): number => ax + at - rise * SLANT
      const endX = px(0, category.rise)
      const endY = sign * category.rise
      const trim = ARROW - 1
      const bones: Array<Segment> = [["M", r(ax - (SLANT / LENGTH) * trim), r((sign * trim) / LENGTH)], ["L", r(endX), r(endY)]]
      const texts: Array<Mark> = []
      category.bones.forEach((bone, b) => {
        const y = sign * bone.rise
        if (bone.depth % 2 === 0) bones.push(["M", r(px(bone.at, bone.rise)), r(y)], ["L", r(px(bone.textEnd + TEXT_GAP, bone.rise)), r(y)])
        else {
          const from = category.bones[bone.parent]?.rise ?? 0
          bones.push(["M", r(px(bone.at, from)), r(sign * from)], ["L", r(px(bone.at, bone.rise)), r(y)])
        }
        const right = px(bone.textEnd, bone.rise)
        texts.push(Text.mark(`cause:${names.get(bone.of.join(".")) ?? `${name}/${b}`}`, "cause", [...bone.of, "text"], { ...bone.label, align: "end" }, { x: right, middle: y, ink: bone.depth > 2 ? "muted" : undefined }))
        minX = Math.min(minX, right - bone.label.width)
      })
      const boxY = endY + sign * (category.boxH / 2)
      minX = Math.min(minX, endX - category.boxW / 2)
      maxX = Math.max(maxX, endX + category.boxW / 2)
      minY = Math.min(minY, boxY - category.boxH / 2)
      maxY = Math.max(maxY, boxY + category.boxH / 2)
      body.push(line(`category:${name}:bones`, "bone", category.of, bones))
      // The arrowhead points along the bone to the spine.
      const dx = SLANT / LENGTH
      const dy = -sign / LENGTH
      body.push({
        id: `category:${name}:arrow`,
        role: "arrow",
        of: category.of,
        shape: Path.polygon(Geometry.arrowhead({ x: ax, y: 0 }, dx, dy, ARROW, 4).map((p) => ({ x: r(p.x), y: r(p.y) }))),
        fill: "line"
      })
      body.push({ id: `category:${name}`, role: "category", of: category.of, shape: { type: "box", x: r(endX - category.boxW / 2), y: r(boxY - category.boxH / 2), width: r(category.boxW), height: r(category.boxH), radius: 4 }, fill: "raised", stroke: "divider" })
      body.push(Text.mark(`category:${name}:label`, "category-label", [...category.of, "text"], category.label, { x: endX, middle: boxY }))
      body.push(...texts)
    })
    const rad = headH / 2
    body.push({
      id: "head",
      role: "head",
      of: ["effect"],
      shape: { type: "path", segments: [["M", 0, r(-rad)], ["L", r(headW - rad), r(-rad)], ["C", r(headW - rad + rad * 0.5523), r(-rad), r(headW), r(-rad * 0.5523), r(headW), 0], ["C", r(headW), r(rad * 0.5523), r(headW - rad + rad * 0.5523), r(rad), r(headW - rad), r(rad)], ["L", 0, r(rad)], ["Z"]] },
      fill: "raised",
      stroke: "divider"
    })
    body.push(Text.mark("head:label", "head-label", ["effect", "text"], head, { x: 12 + head.width / 2, top: -head.height / 2 }))
  }
  const inner = Math.max(maxX - minX, title?.words.width ?? 0)
  const width = Math.ceil(inner + 2 * Frame.PAD)
  const height = Math.ceil(maxY - minY + titleH + 2 * Frame.PAD)
  const ox = Frame.PAD + (inner - (maxX - minX)) / 2 - minX
  const oy = Frame.PAD + titleH - minY
  marks.push(...Frame.marks(title, width))
  marks.push(...body.map((mark) => Parts.moved(mark, ox, oy)))
  return { marks, width, height }
}

const layList = (model: Model, size: number, measure: Measure, room: number | undefined): Laid => {
  const small = Math.max(10, Math.round(size * 0.9))
  const space = Math.max(140, (room ?? 320) - 2 * Frame.PAD)
  const title = Frame.title(model.title, { size, measure, width: space, plain: true })
  type Entry = { node: Cause; of: Of; depth: number; parent: number; x: number; y: number; w: number; h: number; label: Words }
  const order: Array<Entry> = []
  const pending: Array<{ node: Cause; of: Of; depth: number; parent: number }> = model.effect === undefined ? [] : [{ node: model.effect, of: ["effect"], depth: 0, parent: -1 }]
  let depth = 0
  for (let entry = pending.pop(); entry !== undefined; entry = pending.pop()) {
    const index = order.length
    order.push({ ...entry, x: 0, y: 0, w: 0, h: 0, label: words("", small, measure, 10) })
    depth = Math.max(depth, entry.depth)
    for (let i = entry.node.children.length - 1; i >= 0; i--) {
      const child = entry.node.children[i]
      if (child !== undefined) pending.push({ node: child, of: [...entry.of, "children", i], depth: entry.depth + 1, parent: index })
    }
  }
  const indent = Math.min(20, Math.max(2, (space - 120) / Math.max(1, depth)))
  let y = Frame.PAD + (title?.height ?? 0)
  let width = title?.words.width ?? 0
  const marks: Array<Mark> = []
  const names = namesOf(model)
  order.forEach((entry, index) => {
    // The effect is the head, a category its words, and a cause its words from its category down, as in the fish.
    const name = names.get(entry.of.join(".")) ?? String(index)
    const id = entry.depth === 0 ? "head" : entry.depth === 1 ? `category:${name}` : `cause:${name}`
    entry.x = Frame.PAD + entry.depth * indent
    const labelRoom = Math.max(60, space - entry.depth * indent - 20)
    entry.label = words(entry.node.text, entry.depth < 2 ? size : small, measure, labelRoom, entry.depth < 2 ? 600 : undefined)
    entry.w = entry.label.width + 20
    entry.h = entry.label.height + 12
    entry.y = y
    y += entry.h + 12
    width = Math.max(width, entry.x - Frame.PAD + entry.w)
    const parent = entry.parent >= 0 ? order[entry.parent] : undefined
    if (parent !== undefined) {
      const gx = parent.x + indent / 2
      marks.push(line(`${id}:edge`, "edge", entry.of, [["M", r(gx), r(parent.y + parent.h)], ["L", r(gx), r(entry.y + entry.h / 2)], ["L", r(entry.x), r(entry.y + entry.h / 2)]], "divider"))
    }
    if (entry.depth < 2) {
      marks.push({ id, role: entry.depth === 0 ? "head" : "category", of: entry.of, shape: { type: "box", x: r(entry.x), y: r(entry.y), width: r(entry.w), height: r(entry.h), radius: entry.depth === 0 ? 12 : 4 }, fill: "raised", stroke: "divider" })
    }
    marks.push(Text.mark(entry.depth < 2 ? `${id}:label` : id, entry.depth === 0 ? "head-label" : entry.depth === 1 ? "category-label" : "cause", [...entry.of, "text"], entry.label, { x: entry.x + entry.w / 2, top: entry.y + (entry.h - entry.label.height) / 2, ink: entry.depth > 2 ? "muted" : undefined }))
  })
  const total = Math.ceil(width + 2 * Frame.PAD)
  const height = Math.ceil(Math.max(Frame.PAD + (title?.words.height ?? 0), y - 12) + Frame.PAD)
  marks.unshift(...Frame.marks(title, total))
  return { marks, width: total, height }
}

/** The ishikawa diagram's forms by room: the fish, its bones off the spine, and an indented list. */
const FORMS: ReadonlyArray<Forming.Form> = [{ name: "fish", set: {} }, { name: "list", set: {} }]

const draw = (model: Model, options: Type.Drawing = {}): Picture => {
  const size = options.size ?? 14
  const chosen = options.form === "list" ? layList(model, size, options.measure, options.room) : layFish(model, size, options.measure, options.room)
  const picture: Picture = { title: titleOf(model), width: chosen.width, height: chosen.height, marks: chosen.marks }
  return { ...picture, description: describe(model) }
}

/** The diagram's title as words say it, or "Ishikawa diagram" where it has none or only spaces. */
const titleOf = (model: Model): string => (model.title.trim() === "" ? "Ishikawa diagram" : Entities.decode(model.title))

const describe = (model: Model): string => {
  const lines = [Prose.heading(titleOf(model)), ""]
  const root = model.effect
  if (root === undefined) return `${lines.join("\n")}A diagram with no effect.\n`
  const count = (cause: Cause): number => 1 + cause.children.reduce((sum, child) => sum + count(child), 0)
  lines.push(`The causes of ${Parts.said(root.text)}: ${root.children.length} ${root.children.length === 1 ? "category" : "categories"}, ${count(root) - 1 - root.children.length} causes under them.`, "")
  const visit = (cause: Cause, depth: number): void => {
    lines.push(`${"  ".repeat(depth)}- ${Parts.said(cause.text)}`)
    cause.children.forEach((child) => visit(child, depth + 1))
  }
  root.children.forEach((child) => visit(child, 0))
  return `${lines.join("\n")}\n`
}

/**
 * The ishikawa diagram as a type: its name, and the functions over its model that title, check, draw and describe it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "ishikawa",
  title: titleOf,
  check,
  draw,
  forms: () => FORMS,
  describe
})
