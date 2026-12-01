/**
 * A user journey: tasks in order, each scored from 1 to 5 for how it felt and with the people who take part,
 * gathered under named sections. The tasks are cards in a row over a chart of the scores, a face at each one,
 * and the people are dots in a colour each. With less room than that takes, the tasks are listed down the page.
 *
 * A task's marks are named by its label (`task:<label>`, its face `face:<label>`), a section's by its name and a
 * person's on a task by theirs, each numbered `#2` and on where two would share a name, so a task keeps its marks'
 * ids when the tasks are written in another order.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/journey/db.ts, src/diagrams/journey/render.ts), Copyright (c)
 * 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Number as Num, Schema } from "effect"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Entities from "../internal/text/Entities.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import type { Mark, Picture, Words } from "../model/Mark.ts"
import { r } from "../model/Mark.ts"
import * as Paint from "../picture/Paint.ts"
import * as Parts from "../internal/picture/Parts.ts"
import * as Frame from "../internal/kit/Frame.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Problem from "../model/Problem.ts"
import * as Type from "../draw/Type.ts"
import * as Forming from "../internal/draw/Forming.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const Task = Schema.Struct({
    label: Schema.String.annotate({ description: "What the person does, such as Make tea" }),
    score: Schema.Finite.annotate({ description: "How it felt, from 1 (worst) to 5 (best)" }),
    people: Schema.Array(Schema.String.annotate(Part.named("person", { key: "value" }))).annotate({ description: "The people who take part, by name" })
  }).annotate({ ...Part.named("task", { steps: true }), title: "Task", description: "One step of the journey, with how it felt and who takes part" })
  const Group = Schema.Struct({
    section: Schema.optionalKey(Schema.String.annotate({ description: "The section's name. Only the first group may have none, for tasks before any section" })),
    tasks: Schema.Array(Task).annotate({ description: "The group's tasks in order" })
  }).annotate({ ...Part.named("section", { key: "section" }), title: "Group", description: "Tasks under one section's name" })
  return Schema.Struct({
    title: Schema.String.annotate({ description: "The journey's name. Empty for none" }),
    groups: Schema.Array(Group).annotate({ description: "The sections in order, each with its tasks" })
  }).annotate({ title: "Journey", description: "A user journey: tasks in order, each scored for how it felt, with the people who take part" })
})()
export type Model = typeof Model.Type

/**
 * One step of the journey: what the person does, how it felt from 1 to 5, and the people who take part.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Task = Group["tasks"][number]

/**
 * Tasks under one section's name, in order.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Group = Model["groups"][number]

/**
 * A journey from its tasks, under a section when the spec names one.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = (spec: Readonly<{
  title?: string | undefined
  groups: ReadonlyArray<Readonly<{ section?: string; tasks: ReadonlyArray<Readonly<{ label: string; score: number; people?: ReadonlyArray<string> }>> }>>
}>): Model => ({
  title: spec.title ?? "",
  groups: spec.groups.map((group) => ({
    ...(group.section === undefined ? {} : { section: group.section }),
    tasks: group.tasks.map((task) => ({ label: task.label, score: task.score, people: task.people ?? [] }))
  }))
})

/**
 * Everyone named on a task, once each, in code unit order, as Mermaid orders them.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const actors = (model: Model): ReadonlyArray<string> => {
  const names = new Set<string>()
  for (const group of model.groups) for (const task of group.tasks) for (const name of task.people) names.add(name)
  return [...names].sort()
}

const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const found: Array<Problem.Problem> = []
  model.groups.forEach((group, g) => {
    if (group.section === undefined && g > 0) {
      found.push(Problem.make({
        code: "journey-section-missing",
        path: `groups[${g}].section`,
        what: `The group at position ${g} has no section name`,
        why: "Only the tasks before the first section may have none; later ones would be drawn as part of the section before",
        fix: "Give the group a section name, or move its tasks into the group before it"
      }))
    }
    group.tasks.forEach((task, t) => {
      const path = `groups[${g}].tasks[${t}].score`
      if (!Number.isFinite(task.score)) {
        found.push(Problem.make({
          code: "journey-score",
          path,
          what: `The task "${task.label}" has a score that isn't a number`,
          why: "Its face can't be put on the chart",
          fix: "Score it from 1 to 5",
          change: Problem.set(path, 3)
        }))
      } else if (task.score < 1 || task.score > 5) {
        found.push(Problem.make({
          code: "journey-score-range",
          severity: "warning",
          path,
          what: `The task "${task.label}" has the score ${task.score}`,
          why: "Scores run from 1 to 5, so it's drawn as the nearest end",
          fix: `Score it ${task.score < 1 ? 1 : 5}`,
          change: Problem.set(path, task.score < 1 ? 1 : 5)
        }))
      }
    })
  })
  if (model.groups.every((group) => group.tasks.length === 0)) {
    found.push(Problem.make({
      code: "journey-empty",
      severity: "warning",
      path: "groups",
      what: "The journey has no tasks",
      why: "There is nothing to draw",
      fix: "Add the tasks, each with its score and the people who take part"
    }))
  }
  return found
}

const PAD_X = 10
const PAD_Y = 8
const MIN_TEXT = 124
const MAX_TEXT = 200
const GAP = 12
const BAND_PAD = 6
const GUTTER = 24
const LEVEL = 26
const FACE = 11
const DOT = 5
const DOT_STEP = 13
const LEGEND_GAP = 20

const mood = (score: number): "happy" | "neutral" | "sad" => (score > 3 ? "happy" : score < 3 ? "sad" : "neutral")

const clamp = (score: number): number => (Number.isNaN(score) ? 3 : Num.clamp(score, { minimum: 1, maximum: 5 }))

/** A task in order, with its section, and its name and its section's in their marks' ids. */
type Flat = Readonly<{ group: number; task: number; value: Task; section: string | undefined; key: string; sectionKey: string }>

const flatten = (model: Model): ReadonlyArray<Flat> => {
  const sections = Parts.named(model.groups.map((group) => group.section ?? ""))
  const all = model.groups.flatMap((group, g) => group.tasks.map((value, t) => ({ group: g, task: t, value, section: group.section, sectionKey: sections[g] ?? "" })))
  const keys = Parts.named(all.map((task) => task.value.label))
  return all.map((task, i) => ({ ...task, key: keys[i] ?? String(i) }))
}

const face = (id: string, of: ReadonlyArray<string | number>, x: number, y: number, score: number): ReadonlyArray<Mark> => {
  const kind = mood(score)
  const mouth = kind === "happy"
    ? Mark_arc(x, y, 2, 4.5)
    : kind === "neutral"
    ? [["M", r(x - 4.5), r(y + 4.5)], ["L", r(x + 4.5), r(y + 4.5)]] as const
    : Mark_arc(x, y, 6.5, -5)
  return [
    { id, role: "face", of, kind, shape: { type: "ellipse", cx: r(x), cy: r(y), rx: FACE, ry: FACE }, fill: "bg", stroke: "line", title: `Score ${r(score)}` },
    { id: `${id}:eye:0`, role: "eye", of, shape: { type: "ellipse", cx: r(x - 3.6), cy: r(y - 2.8), rx: 1.3, ry: 1.3 }, fill: "line" },
    { id: `${id}:eye:1`, role: "eye", of, shape: { type: "ellipse", cx: r(x + 3.6), cy: r(y - 2.8), rx: 1.3, ry: 1.3 }, fill: "line" },
    { id: `${id}:mouth`, role: "mouth", of, shape: { type: "path", segments: mouth }, stroke: "line" }
  ]
}

/** A mouth: an arc across the face, curved by `bulge` pixels (down for a smile, up for a frown). */
const Mark_arc = (x: number, y: number, at: number, bulge: number): ReadonlyArray<import("../model/Mark.ts").Segment> => [
  ["M", r(x - 5), r(y + at)],
  ["C", r(x - 5), r(y + at + bulge * 1.33), r(x + 5), r(y + at + bulge * 1.33), r(x + 5), r(y + at)]
]

/** The user journey's forms by room: its tasks across over a chart of their scores, and listed down the page. */
const FORMS: ReadonlyArray<Forming.Form> = [{ name: "across", set: {} }, { name: "list", set: {} }]

const draw = (model: Model, options: Type.Drawing = {}): Picture => (options.form === "list" ? list(model, options) : across(model, options))

const across = (model: Model, options: Type.Drawing): Picture => {
  const size = options.size ?? 14
  const small = Math.max(10, size - 1)
  const tiny = Math.max(9, size - 3)
  const measure = options.measure
  const tasks = flatten(model)
  const n = tasks.length
  const names = actors(model).filter((name) => name !== "")
  const actor = new Map(names.map((name, index) => [name, index]))
  const widest = Math.max(0, ...tasks.flatMap((task) => task.value.label.split(/\s+|<br\s*\/?>/i).map((word) => Label.layout(Parts.plain(word), { size: small, measure }).width)))
  const textW = Math.min(Math.max(MIN_TEXT, Math.ceil(widest)), MAX_TEXT)
  const labels = tasks.map((task) => Label.layout(Parts.plain(task.value.label), { size: small, measure, maxWidth: textW }))
  const cardW = textW + 2 * PAD_X
  const pitch = cardW + GAP
  const plotW = n > 0 ? n * pitch - GAP : 0
  const lineH = Math.round(small * 1.5)
  const limit = Math.max(plotW, 240)
  type Item = { name: string; words: Words; x: number; y: number; h: number }
  const legend: Array<Item> = []
  let legendW = 0
  let legendH = 0
  let lx = 0
  for (const name of names) {
    const words = Label.layout(Parts.plain(name), { size: small, measure, align: "start", maxWidth: limit - 2 * DOT - 6 })
    const w = 2 * DOT + 6 + words.width
    if (lx > 0 && lx + w > limit) {
      lx = 0
      legendH += 4
    }
    const y = lx > 0 ? (legend[legend.length - 1]?.y ?? 0) : legendH
    const h = Math.max(words.height, lineH)
    legend.push({ name, words, x: lx, y, h })
    lx += w
    legendW = Math.max(legendW, lx)
    legendH = Math.max(legendH, y + h)
    lx += LEGEND_GAP
  }
  const bodyW = n > 0 ? GUTTER + plotW : 0
  const title = Frame.title(model.title, { size, measure, width: Math.max(bodyW, 320), plain: true })
  const titleH = title?.height ?? 0
  const width = Math.max(bodyW, title?.words.width ?? 0, n > 0 ? GUTTER + legendW : 0)
  const left = Frame.PAD + (width - bodyW) / 2 + GUTTER
  const top = Frame.PAD + titleH
  type Run = { start: number; count: number; section: string | undefined; words: Words | undefined; group: number; key: string }
  const runs: Array<Run> = []
  let bandH = 0
  for (let i = 0; i < n;) {
    let end = i + 1
    while (end < n && tasks[end]?.group === tasks[i]?.group) end++
    const section = tasks[i]?.section
    let words: Words | undefined
    if (section !== undefined && section !== "") {
      words = Label.layout(Parts.plain(section), { size: small, weight: 600, measure, maxWidth: (end - i) * pitch - GAP - 2 * PAD_X })
      bandH = Math.max(bandH, Math.max(words.height, lineH) + 2 * BAND_PAD)
    }
    runs.push({ start: i, count: end - i, section, words, group: tasks[i]?.group ?? 0, key: tasks[i]?.sectionKey ?? "" })
    i = end
  }
  let textH = lineH
  for (const words of labels) textH = Math.max(textH, words.height)
  const dotsH = names.length > 0 ? 2 * DOT + 6 : 0
  const cardH = textH + dotsH + 2 * PAD_Y
  const cardsY = top + (bandH > 0 ? bandH + BAND_PAD : 0)
  const chartTop = cardsY + cardH + FACE + 16
  const chartBottom = chartTop + 4 * LEVEL
  const right = left + plotW
  const marks: Array<Mark> = []
  let bottom = top
  marks.push(...Frame.marks(title, Math.ceil(width + Frame.PAD * 2)))
  if (n > 0) {
    let grid: Array<import("../model/Mark.ts").Segment> = []
    for (let score = 5; score >= 1; score--) {
      const y = chartTop + (5 - score) * LEVEL
      grid = [...grid, ["M", r(left - 6), r(y)], ["L", r(right), r(y)]]
      marks.push(Text.mark(`scale:${score}`, "scale", ["groups"], Label.layout(String(score), { size: tiny, measure, align: "end" }), { x: left - 12, top: y - (tiny * 1.3) / 2, ink: "muted" }))
    }
    marks.push({ id: "grid", role: "grid", of: ["groups"], shape: { type: "path", segments: grid }, stroke: "divider" })
    const stems: Array<import("../model/Mark.ts").Segment> = []
    const points: Array<import("../model/Mark.ts").Segment> = []
    const faces: Array<Mark> = []
    const cards: Array<Array<Mark>> = []
    tasks.forEach((task, i) => {
      const x = left + i * pitch
      const cx = x + cardW / 2
      const y = chartTop + (5 - clamp(task.value.score)) * LEVEL
      const of = ["groups", task.group, "tasks", task.task] as const
      points.push([i === 0 ? "M" : "L", r(cx), r(y)])
      stems.push(["M", r(cx), r(cardsY + cardH)], ["L", r(cx), r(y - FACE)])
      faces.push(...face(`face:${task.key}`, of, cx, y, task.value.score))
      const here: Array<Mark> = [{
        id: `task:${task.key}`,
        role: "task",
        of,
        shape: { type: "box", x: r(x), y: r(cardsY), width: cardW, height: r(cardH), radius: 6 },
        fill: "bg",
        stroke: "divider"
      }]
      const words = labels[i]
      if (words !== undefined) here.push(Text.mark(`task:${task.key}:label`, "task-label", [...of, "label"], words, { x: cx, top: cardsY + PAD_Y + (textH - words.height) / 2 }))
      const people = task.value.people.filter((name) => name !== "")
      const personKeys = Parts.named(people)
      const step = Math.min(DOT_STEP, (cardW - 2 * PAD_X - 2 * DOT) / Math.max(people.length - 1, 1))
      people.forEach((name, k) => {
        here.push({
          id: `task:${task.key}:actor:${personKeys[k]}`,
          role: "actor",
          of: [...of, "people", k],
          shape: { type: "ellipse", cx: r(cx + (k - (people.length - 1) / 2) * step), cy: r(cardsY + cardH - PAD_Y - DOT), rx: DOT, ry: DOT },
          fill: Paint.series(actor.get(name) ?? 0),
          stroke: "bg",
          title: Entities.decode(name)
        })
      })
      cards.push(here)
    })
    marks.push({ id: "stems", role: "stem", of: ["groups"], shape: { type: "path", segments: stems }, stroke: "divider", dash: "dotted" })
    if (n > 1) marks.push({ id: "line", role: "score-line", of: ["groups"], shape: { type: "path", segments: points }, stroke: "line", strokeWidth: 1.5 })
    marks.push(...faces)
    for (const run of runs) {
      const x = left + run.start * pitch
      const w = run.count * pitch - GAP
      if (run.words !== undefined) {
        marks.push({ id: `section:${run.key}`, role: "section", of: ["groups", run.group], shape: { type: "box", x: r(x), y: r(top), width: r(w), height: r(bandH), radius: 6 }, fill: "raised", stroke: "divider" })
        marks.push(Text.mark(`section:${run.key}:label`, "section-label", ["groups", run.group, "section"], run.words, { x: x + w / 2, top: top + (bandH - run.words.height) / 2 }))
      }
      for (const card of cards.slice(run.start, run.start + run.count)) marks.push(...card)
    }
    bottom = chartBottom + FACE
    if (legend.length > 0) {
      const x0 = left + (plotW - legendW) / 2
      const y0 = bottom + 16
      for (const item of legend) {
        const cy = y0 + item.y + item.h / 2
        marks.push({ id: `legend:${item.name}`, role: "legend-dot", of: ["groups"], shape: { type: "ellipse", cx: r(x0 + item.x + DOT), cy: r(cy), rx: DOT, ry: DOT }, fill: Paint.series(actor.get(item.name) ?? 0) })
        marks.push(Text.mark(`legend:${item.name}:label`, "legend", ["groups"], item.words, { x: x0 + item.x + 2 * DOT + 6, middle: cy }))
      }
      bottom = y0 + legendH
    }
  }
  const picture: Picture = {
    title: titleOf(model),
    width: Math.ceil(width + Frame.PAD * 2),
    height: Math.ceil(Math.max(bottom, Frame.PAD) + Frame.PAD),
    marks
  }
  return { ...picture, description: describe(model) }
}

const list = (model: Model, options: Type.Drawing): Picture => {
  const size = options.size ?? 14
  const small = Math.max(10, size - 1)
  const measure = options.measure
  const room = Math.max(140, (options.room ?? 320) - 2 * Frame.PAD)
  const title = Frame.title(model.title, { size, measure, width: room, plain: true })
  const names = actors(model).filter((name) => name !== "")
  const actor = new Map(names.map((name, index) => [name, index]))
  const marks: Array<Mark> = []
  let y = Frame.PAD + (title?.height ?? 0)
  let width = title?.words.width ?? 0
  const tasks = flatten(model)
  let started = false
  tasks.forEach((task, i) => {
    if (!started || task.group !== tasks[i - 1]?.group) {
      started = true
      const section = task.section
      if (section !== undefined && section !== "") {
        const head = Label.layout(Parts.plain(section), { size, weight: 600, measure, align: "start", maxWidth: room - 16 })
        marks.push(Text.mark(`section:${task.sectionKey}:label`, "section-label", ["groups", task.group, "section"], head, { x: Frame.PAD + 8, top: y }))
        width = Math.max(width, head.width + 16)
        y += head.height + 8
      }
    }
    const of = ["groups", task.group, "tasks", task.task] as const
    const words = Label.layout(Parts.plain(task.value.label), { size: small, measure, align: "start", maxWidth: room - 72 })
    const people = task.value.people.filter((name) => name !== "").map((name) => ({ name, words: Label.layout(Parts.plain(name), { size: small, measure, align: "start", maxWidth: room - 44 }) }))
    const personKeys = Parts.named(people.map((person) => person.name))
    const textH = Math.max(words.height, 42)
    let h = 2 * PAD_Y + textH
    for (const person of people) h += Math.max(16, person.words.height) + 4
    const w = Math.max(room, words.width + 72)
    marks.push({ id: `task:${task.key}`, role: "task", of, shape: { type: "box", x: Frame.PAD, y: r(y), width: r(w), height: r(h), radius: 6 }, fill: "bg", stroke: "divider" })
    marks.push(Text.mark(`task:${task.key}:label`, "task-label", [...of, "label"], words, { x: Frame.PAD + PAD_X, top: y + PAD_Y }))
    const cx = Frame.PAD + w - 28
    marks.push(...face(`face:${task.key}`, of, cx, y + PAD_Y + FACE, task.value.score))
    if (Number.isFinite(task.value.score)) {
      marks.push(Text.mark(`task:${task.key}:score`, "score", [...of, "score"], Label.layout(String(r(clamp(task.value.score))), { size: small, measure }), { x: cx, top: y + PAD_Y + 2 * FACE + 2, ink: "muted" }))
    }
    let py = y + PAD_Y + textH + 4
    people.forEach((person, k) => {
      const ph = Math.max(16, person.words.height)
      marks.push({ id: `task:${task.key}:actor:${personKeys[k]}`, role: "actor", of: [...of, "people", k], shape: { type: "ellipse", cx: Frame.PAD + 16, cy: r(py + ph / 2), rx: DOT, ry: DOT }, fill: Paint.series(actor.get(person.name) ?? 0), title: Entities.decode(person.name) })
      marks.push(Text.mark(`task:${task.key}:actor:${personKeys[k]}:label`, "actor-label", [...of, "people", k], person.words, { x: Frame.PAD + 28, top: py + (ph - person.words.height) / 2 }))
      py += ph + 4
    })
    y += h
    // Every task but the last has a link to the next, so the link is the order's, and the list's.
    if (i + 1 < tasks.length) marks.push({ id: `task:${task.key}:next`, role: "link", of: ["groups"], shape: { type: "path", segments: [["M", r(Frame.PAD + w / 2), r(y)], ["L", r(Frame.PAD + w / 2), r(y + 16)]] }, stroke: "line" })
    y += 16
    width = Math.max(width, w)
  })
  const total = Math.ceil(width + 2 * Frame.PAD)
  const picture: Picture = {
    title: titleOf(model),
    width: total,
    height: Math.ceil(Math.max(Frame.PAD + (title?.words.height ?? 0), y - (tasks.length > 0 ? 16 : 0)) + Frame.PAD),
    marks: [...Frame.marks(title, total), ...marks]
  }
  return { ...picture, description: describe(model) }
}

/** The journey's title as words say it, or "User journey" where it has none or only spaces. */
const titleOf = (model: Model): string => (model.title.trim() === "" ? "User journey" : Entities.decode(model.title))

const describe = (model: Model): string => {
  const lines = [Prose.heading(titleOf(model)), ""]
  const tasks = model.groups.reduce((sum, group) => sum + group.tasks.length, 0)
  if (tasks === 0) return `${lines.join("\n")}A journey with no tasks.\n`
  const names = actors(model).filter((name) => name !== "").map(Entities.decode)
  lines.push(`A journey of ${tasks} tasks, scored from 1 to 5${names.length === 0 ? "" : `, with ${names.join(", ")}`}.`, "")
  for (const group of model.groups) {
    if (group.section !== undefined) lines.push(`## ${Entities.decode(group.section)}`, "")
    for (const task of group.tasks) {
      lines.push(`- ${Parts.said(task.label)}: ${task.score}${task.people.length === 0 ? "" : `, ${task.people.filter((name) => name !== "").map(Entities.decode).join(", ")}`}`)
    }
    lines.push("")
  }
  return lines.join("\n")
}

/**
 * The user journey as a type: its name, and the functions over its model that title, check, draw and describe it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "journey",
  title: titleOf,
  check,
  draw,
  forms: () => FORMS,
  describe
})
