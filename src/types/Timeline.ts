/**
 * A timeline: periods in order along an axis, each with the events that happened in it, optionally gathered
 * under named sections. It runs left to right, or top to bottom, and a left-to-right one that has less room
 * than it needs runs down instead.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/timeline/db.ts, src/diagrams/timeline/render.ts), Copyright
 * (c) 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Entities from "../internal/text/Entities.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import * as Geometry from "../internal/model/Geometry.ts"
import type { Mark, Picture, Words } from "../model/Mark.ts"
import { Path, r } from "../model/Mark.ts"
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
  const Period = Schema.Struct({
    label: Schema.String.annotate({ description: "When: a date, an age or a name, such as 2004 or Industry 1.0" }),
    events: Schema.Array(Schema.String.annotate(Part.named("event", { key: "value" }))).annotate({ description: "What happened in the period, in order" })
  }).annotate({ ...Part.named("period", { steps: true }), title: "Period", description: "One stop on the timeline, with the events that happened in it" })
  const Group = Schema.Struct({
    section: Schema.optionalKey(Schema.String.annotate({ description: "The section's name. Only the first group may have none, for periods before any section" })),
    periods: Schema.Array(Period).annotate({ description: "The group's periods in order" })
  }).annotate({ ...Part.named("section", { key: "section" }), title: "Group", description: "Periods under one section's name" })
  return Schema.Struct({
    title: Schema.String.annotate({ description: "The timeline's name. Empty for none" }),
    direction: Schema.Literals(["LR", "TD"]).annotate({ description: "LR runs left to right, TD top to bottom" }),
    multicolor: Schema.Boolean.annotate({ description: "Whether each period outside a section has a colour of its own" }),
    groups: Schema.Array(Group).annotate({ description: "The sections in order, each with its periods" })
  }).annotate({ title: "Timeline", description: "Periods in order along an axis, each with its events, optionally under named sections" })
})()
export type Model = typeof Model.Type

/**
 * One stop on the timeline: its label, and the events that happened in it, in order.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Period = Group["periods"][number]

/**
 * Periods under one section's name, which only the first group may be without.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Group = Model["groups"][number]

/**
 * A timeline from its periods, which sit under a section when the spec names one.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = (spec: Readonly<{
  title?: string | undefined
  direction?: "LR" | "TD" | undefined
  multicolor?: boolean | undefined
  groups: ReadonlyArray<Readonly<{ section?: string; periods: ReadonlyArray<Readonly<{ label: string; events?: ReadonlyArray<string> }>> }>>
}>): Model => ({
  title: spec.title ?? "",
  direction: spec.direction ?? "LR",
  multicolor: spec.multicolor ?? true,
  groups: spec.groups.map((group) => ({
    ...(group.section === undefined ? {} : { section: group.section }),
    periods: group.periods.map((period) => ({ label: period.label, events: period.events ?? [] }))
  }))
})

const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const found: Array<Problem.Problem> = []
  model.groups.forEach((group, g) => {
    if (group.section === undefined && g > 0) {
      found.push(Problem.make({
        code: "timeline-section-missing",
        path: `groups[${g}].section`,
        what: `The group at position ${g} has no section name`,
        why: "Only the periods before the first section may have none; later ones would be drawn as part of the section before",
        fix: "Give the group a section name, or move its periods into the group before it"
      }))
    }
    group.periods.forEach((period, p) => {
      if (period.label.trim() === "") {
        found.push(Problem.make({
          code: "timeline-period-label",
          path: `groups[${g}].periods[${p}].label`,
          what: "A period has no label",
          why: "Its place on the timeline is its label, so a reader can't tell when its events were",
          fix: "Label the period with its date or its name"
        }))
      }
    })
  })
  if (model.groups.every((group) => group.periods.length === 0)) {
    found.push(Problem.make({
      code: "timeline-empty",
      severity: "warning",
      path: "groups",
      what: "The timeline has no periods",
      why: "There is nothing to draw",
      fix: "Add the periods, each with its events"
    }))
  }
  return found
}

const PAD_X = 12
const PAD_Y = 8
const MIN_TEXT = 152
const MAX_TEXT = 216
const EVENT_TEXT_TD = 264
const GAP = 20
const AXIS = 20
const SPINE = 14
const EVENT_GAP = 8
const SECTION_GAP = 8
const TAIL = 12
const ARROW = 8

type Slot = Readonly<{ group: number; period: number; series: string | undefined }>

const seriesOf = (model: Model, g: number, index: number): string | undefined => {
  const group = model.groups[g]
  if (group?.section !== undefined) {
    const before = model.groups.slice(0, g).filter((other) => other.section !== undefined).length
    return Paint.series(before)
  }
  const sectioned = model.groups.some((other) => other.section !== undefined)
  return sectioned ? undefined : model.multicolor ? Paint.series(index) : Paint.series(0)
}

/** A timeline written left to right takes its room LR, or TD where only that fits, or where neither does and it's narrower. */
const ACROSS: ReadonlyArray<Forming.Form> = [{ name: "LR", set: {} }, { name: "TD", set: {} }]

/** The timeline's forms by room: as written, and for one written left to right, top to bottom too. */
const formsOf = (model: Model): ReadonlyArray<Forming.Form> => (model.direction === "TD" ? [{ name: "TD", set: {} }] : ACROSS)

const draw = (model: Model, options: Type.Drawing = {}): Picture => layout(model, options, model.direction === "TD" || options.form === "TD")

const layout = (model: Model, options: Type.Drawing, vertical: boolean): Picture => {
  const size = options.size ?? 14
  const small = Math.max(10, size - 1)
  const measure = options.measure
  const room = vertical && options.room !== undefined ? options.room - Frame.PAD * 2 : Infinity
  const line = Math.round(size * 1.5)
  const flat: Array<Slot> = []
  let index = 0
  model.groups.forEach((group, g) => group.periods.forEach((_, p) => flat.push({ group: g, period: p, series: seriesOf(model, g, index++) })))
  const taken = AXIS + SPINE * 2 + 4 * PAD_X
  const periodText = Math.min(MIN_TEXT, Math.max(80, Math.round((room - taken) * 0.38)))
  const eventText = Math.min(EVENT_TEXT_TD, Math.max(110, room - taken - periodText))
  const wordsWide = (text: string, at: number): number =>
    Math.max(0, ...text.split(/\s+|<br\s*\/?>/i).map((word) => Label.layout(Parts.plain(word), { size: at, measure }).width))
  let widest = 0
  for (const group of model.groups) {
    for (const period of group.periods) {
      widest = Math.max(widest, wordsWide(period.label, size))
      if (!vertical) for (const event of period.events) widest = Math.max(widest, wordsWide(event, small))
    }
  }
  const textW = vertical ? periodText : Math.min(Math.max(MIN_TEXT, Math.ceil(widest)), MAX_TEXT)
  const eventW = (vertical ? eventText : textW) + 2 * PAD_X
  const colW = textW + 2 * PAD_X
  const periodWords = (period: Period): Words => Label.layout(Parts.plain(period.label), { size, measure, maxWidth: textW, weight: 600 })
  const eventWords = (event: string): Words => Label.layout(Parts.plain(event), { size: small, measure, maxWidth: eventW - 2 * PAD_X })
  const chipHeight = (words: Words): number => Math.max(words.height, line) + 2 * PAD_Y
  const eventHeight = (words: Words): number => Math.max(words.height, Math.round(small * 1.5)) + 2 * PAD_Y
  const hasEvents = model.groups.some((group) => group.periods.some((period) => period.events.length > 0))
  const drawn = flat.length > 0
  let slots = 0
  for (const group of model.groups) slots += Math.max(group.periods.length, 1)
  const pitch = colW + GAP
  const bodyW = vertical
    ? colW + (hasEvents ? AXIS + SPINE * 2 + eventW : drawn ? AXIS + TAIL : 0)
    : slots > 0 ? slots * pitch - GAP + (drawn ? TAIL + ARROW : 0) : 0
  const title = Frame.title(model.title, { size, measure, width: Math.max(bodyW, 320), plain: true })
  const titleH = title?.height ?? 0
  const width = Math.max(bodyW, title?.words.width ?? 0)
  const left = Frame.PAD + (width - bodyW) / 2
  const top = Frame.PAD + titleH
  const marks: Array<Mark> = []
  marks.push(...Frame.marks(title, Math.ceil(width + Frame.PAD * 2)))
  const sectionWords = (group: Group, at: number): Words => Label.layout(Parts.plain(group.section ?? ""), { size, weight: 600, measure, maxWidth: at - 2 * PAD_X })
  const box = (id: string, role: string, of: ReadonlyArray<string | number>, x: number, y: number, w: number, h: number, series: string | undefined, tint: number): Mark => ({
    id,
    role,
    of,
    shape: { type: "box", x: r(x), y: r(y), width: r(w), height: r(h), radius: 6 },
    fill: series ?? "muted",
    stroke: series ?? "muted",
    opacity: tint
  })
  const label = (id: string, role: string, of: ReadonlyArray<string | number>, x: number, y: number, h: number, words: Words): Mark =>
    Text.mark(id, role, of, { ...words, align: "middle" }, { x, top: y + (h - words.height) / 2 })
  // A section, a period and an event are named by their words, which a period or an event moved elsewhere keeps.
  const sectionIds = Parts.named(model.groups.map((group) => group.section ?? ""))
  const periodNames = Parts.named(model.groups.flatMap((group) => group.periods.map((period) => period.label)))
  const eventNames = Parts.named(model.groups.flatMap((group) => group.periods.flatMap((period) => period.events)))
  let periodAt = 0
  let eventAt = 0
  const ids = model.groups.map((group) => group.periods.map((period) => ({ period: periodNames[periodAt++] ?? "", events: period.events.map(() => eventNames[eventAt++] ?? "") })))
  const periodId = (g: number, p: number): string => ids[g]?.[p]?.period ?? ""
  const eventId = (g: number, p: number, e: number): string => ids[g]?.[p]?.events[e] ?? ""
  let height: number
  if (vertical) {
    const axisX = left + colW + AXIS
    const spineX = axisX + SPINE
    const eventsX = spineX + SPINE
    let y = top
    model.groups.forEach((group, g) => {
      if (group.section !== undefined) {
        const words = sectionWords(group, bodyW)
        const h = chipHeight(words)
        const series = Paint.series(model.groups.slice(0, g).filter((other) => other.section !== undefined).length)
        marks.push({ id: `section:${sectionIds[g]}:back`, role: "section-back", of: ["groups", g], shape: { type: "box", x: r(left), y: r(y), width: r(bodyW), height: r(h), radius: 6 }, fill: "bg" })
        marks.push(box(`section:${sectionIds[g]}`, "section", ["groups", g], left, y, bodyW, h, series, 0.55))
        marks.push(label(`section:${sectionIds[g]}:label`, "section-label", ["groups", g, "section"], left + bodyW / 2, y, h, words))
        y += h + SECTION_GAP + 4
      }
      group.periods.forEach((period, p) => {
        const series = seriesOf(model, g, flat.findIndex((slot) => slot.group === g && slot.period === p))
        const pw = periodWords(period)
        const h = chipHeight(pw)
        const events = period.events.map(eventWords)
        const firstH = events[0] === undefined ? h : eventHeight(events[0])
        const cy = y + Math.max(h, firstH) / 2
        const of = ["groups", g, "periods", p] as const
        marks.push(box(`period:${periodId(g, p)}`, "period", of, left, cy - h / 2, colW, h, series, 0.35))
        marks.push(label(`period:${periodId(g, p)}:label`, "period-label", [...of, "label"], left + colW / 2, cy - h / 2, h, pw))
        let ey = cy - firstH / 2
        let last = cy
        let d = `M${r(left + colW)} ${r(cy)}H${r(axisX)}`
        events.forEach((words, e) => {
          const eh = eventHeight(words)
          last = ey + eh / 2
          d += `M${r(spineX)} ${r(last)}H${r(eventsX)}`
          marks.push(box(`event:${eventId(g, p, e)}`, "event", [...of, "events", e], eventsX, ey, eventW, eh, series, 0.2))
          marks.push(label(`event:${eventId(g, p, e)}:label`, "event-label", [...of, "events", e], eventsX + eventW / 2, ey, eh, words))
          ey += eh + EVENT_GAP
        })
        if (events.length > 0) d += `M${r(axisX)} ${r(cy)}H${r(spineX)}V${r(last)}`
        marks.push({ id: `link:${periodId(g, p)}`, role: "link", of, shape: { type: "path", segments: pathOf(d) }, stroke: "line" })
        marks.push({ id: `dot:${periodId(g, p)}`, role: "dot", of, shape: { type: "ellipse", cx: r(axisX), cy: r(cy), rx: 4, ry: 4 }, fill: series ?? "muted", stroke: "bg", strokeWidth: 2 })
        y = Math.max(cy + h / 2, ey - EVENT_GAP) + GAP
      })
      if (group.periods.length === 0) y += GAP - SECTION_GAP - 4
    })
    if (model.groups.length > 0) y -= GAP
    if (drawn) {
      const tip = y + TAIL + ARROW
      marks.unshift({ id: "axis", role: "axis", of: ["groups"], shape: { type: "path", segments: pathOf(`M${r(axisX)} ${r(top)}V${r(tip - ARROW + 1)}`) }, stroke: "line" })
      marks.push({ id: "axis:arrow", role: "arrow", of: ["groups"], shape: Path.polygon(Geometry.arrowhead({ x: axisX, y: tip }, 0, 1, ARROW, 4).map((p) => ({ x: r(p.x), y: r(p.y) }))), fill: "line" })
      y = tip
    }
    height = y + Frame.PAD
  } else {
    let headerH = 0
    const heads = model.groups.map((group) => {
      if (group.section === undefined) return undefined
      const words = sectionWords(group, Math.max(group.periods.length, 1) * pitch - GAP)
      headerH = Math.max(headerH, chipHeight(words))
      return words
    })
    const chips = model.groups.map((group) => group.periods.map(periodWords))
    let chipH = 0
    for (const row of chips) for (const words of row) chipH = Math.max(chipH, chipHeight(words))
    const hasSections = model.groups.some((group) => group.section !== undefined)
    const periodsY = top + (hasSections ? headerH + SECTION_GAP : 0)
    const axisY = periodsY + chipH + (chipH > 0 ? AXIS : 0)
    const eventsY = axisY + AXIS
    let bottom = drawn ? axisY + TAIL : top + headerH
    let slot = 0
    model.groups.forEach((group, g) => {
      const span = Math.max(group.periods.length, 1)
      const gx = left + slot * pitch
      const head = heads[g]
      if (head !== undefined) {
        const series = Paint.series(model.groups.slice(0, g).filter((other) => other.section !== undefined).length)
        marks.push(box(`section:${sectionIds[g]}`, "section", ["groups", g], gx, top, span * pitch - GAP, headerH, series, 0.55))
        marks.push(label(`section:${sectionIds[g]}:label`, "section-label", ["groups", g, "section"], gx + (span * pitch - GAP) / 2, top, headerH, head))
      }
      group.periods.forEach((period, p) => {
        const series = seriesOf(model, g, flat.findIndex((s) => s.group === g && s.period === p))
        const x = gx + p * pitch
        const cx = x + colW / 2
        const of = ["groups", g, "periods", p] as const
        const events = period.events.map(eventWords)
        marks.push(box(`period:${periodId(g, p)}`, "period", of, x, periodsY, colW, chipH, series, 0.35))
        const pw = chips[g]?.[p]
        if (pw !== undefined) marks.push(label(`period:${periodId(g, p)}:label`, "period-label", [...of, "label"], cx, periodsY, chipH, pw))
        let d = `M${r(cx)} ${r(periodsY + chipH)}V${r(events.length > 0 ? eventsY : axisY)}`
        let ey = eventsY
        events.forEach((words, e) => {
          const eh = eventHeight(words)
          if (ey > eventsY) d += `M${r(cx)} ${r(ey - EVENT_GAP)}V${r(ey)}`
          marks.push(box(`event:${eventId(g, p, e)}`, "event", [...of, "events", e], x, ey, colW, eh, series, 0.2))
          marks.push(label(`event:${eventId(g, p, e)}:label`, "event-label", [...of, "events", e], cx, ey, eh, words))
          ey += eh + EVENT_GAP
        })
        bottom = Math.max(bottom, ey - EVENT_GAP)
        marks.push({ id: `link:${periodId(g, p)}`, role: "link", of, shape: { type: "path", segments: pathOf(d) }, stroke: "line" })
        marks.push({ id: `dot:${periodId(g, p)}`, role: "dot", of, shape: { type: "ellipse", cx: r(cx), cy: r(axisY), rx: 4, ry: 4 }, fill: series ?? "muted", stroke: "bg", strokeWidth: 2 })
      })
      slot += span
    })
    if (drawn) {
      const tip = left + bodyW
      marks.unshift({ id: "axis", role: "axis", of: ["groups"], shape: { type: "path", segments: pathOf(`M${r(left)} ${r(axisY)}H${r(tip - ARROW + 1)}`) }, stroke: "line" })
      marks.push({ id: "axis:arrow", role: "arrow", of: ["groups"], shape: Path.polygon(Geometry.arrowhead({ x: tip, y: axisY }, 1, 0, ARROW, 4).map((p) => ({ x: r(p.x), y: r(p.y) }))), fill: "line" })
    }
    height = bottom + Frame.PAD
  }
  const picture: Picture = {
    title: titleOf(model),
    width: Math.ceil(width + Frame.PAD * 2),
    height: Math.ceil(Math.max(height, Frame.PAD * 2)),
    marks
  }
  return { ...picture, description: describe(model) }
}

/** The segments of a path written as `M x y H x V y` commands, for the straight lines this drawing is made of. */
const pathOf = (d: string): ReadonlyArray<import("../model/Mark.ts").Segment> => {
  const out: Array<import("../model/Mark.ts").Segment> = []
  let x = 0
  let y = 0
  for (const part of d.matchAll(/([MHV])(-?[\d.]+)(?:[ ,](-?[\d.]+))?/g)) {
    const a = Number(part[2])
    if (part[1] === "M") {
      x = a
      y = Number(part[3])
      out.push(["M", x, y])
    } else if (part[1] === "H") {
      x = a
      out.push(["L", x, y])
    } else {
      y = a
      out.push(["L", x, y])
    }
  }
  return out
}

/** The timeline's title as words say it, or "Timeline" where it has none or only spaces. */
const titleOf = (model: Model): string => (model.title.trim() === "" ? "Timeline" : Entities.decode(model.title))

const describe = (model: Model): string => {
  const lines = [Prose.heading(titleOf(model)), ""]
  const periods = model.groups.reduce((sum, group) => sum + group.periods.length, 0)
  if (periods === 0) return `${lines.join("\n")}A timeline with no periods.\n`
  lines.push(`A timeline of ${periods} periods, running ${model.direction === "TD" ? "top to bottom" : "left to right"}.`, "")
  for (const group of model.groups) {
    if (group.section !== undefined) lines.push(`## ${Parts.said(group.section)}`, "")
    for (const period of group.periods) {
      lines.push(`- ${Parts.said(period.label)}${period.events.length === 0 ? "" : `: ${period.events.map(Parts.said).join("; ")}`}`)
    }
    lines.push("")
  }
  return lines.join("\n")
}

/**
 * The timeline as a type: its name, and the functions over its model that title, check, draw and describe it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "timeline",
  title: titleOf,
  check,
  draw,
  forms: formsOf,
  describe
})
