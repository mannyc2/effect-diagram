/**
 * Mermaid `gantt`: settings, sections, tasks as `name : [tags,] [id,] [start,] end`, clicks, and what the front
 * matter's `config.gantt` says.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/MermaidForm"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as F from "@effect-diagram/grammar/Form"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Dates from "./dates.ts"
import { Gantt } from "./index.ts"
import { weekdays } from "./model.ts"

const lines = /*#__PURE__*/ F.of(Gantt)

const TAGS = ["active", "done", "crit", "milestone", "vert"] as const
const REFS = ["after", "until"] as const
const words = (t: string) => Array.filter(String.split(t, /[\s,]+/), (w) => w !== "")
const LINE: F.As = { re: ".+", read: globalThis.String, write: (s) => String.replace(s, /[\n\r]+/g, " ") }

/** The word a line starts with. */
const word = (w: string): F.Piece<unknown> => ({ re: w, read: () => {}, write: () => w })
const setting = <const K extends "dateFormat" | "axisFormat" | "tickInterval" | "todayMarker">(field: K) =>
  lines.own(F.line`${word(field)} ${F.text(field, LINE)}`)
/** The days a line adds to a list. */
const days = <const K extends "includes" | "excludes">(field: K) => {
  const list: F.Piece<{ readonly [k in K]: unknown }> = {
    re: "(.*)",
    read: (to, [raw = ""], { model }) => {
      const had = Array.isArray(model[field]) ? model[field] : []
      to[field] = Array.filter(Array.dedupe(words(String.toLowerCase(raw))), (day) => !had.includes(day))
    },
    write: ({ [field]: all }) =>
      Array.isArray(all) && all.length > 0 ? Array.join(Array.map(all, F.str), " ") : undefined
  }
  return lines.own(F.line`${word(field)} ${list}`)
}

const field = (t: unknown) => String.trim(String.replace(LINE.write(F.str(t)), /[,#;]/g, " "))
const refs = (all: unknown) => Array.isArray(all) ? Array.join(Array.map(all, F.str), " ") : undefined
/** `active, a1, after b1 c1, 3d`: tags, then an id, a start and an end, of which the last alone must be there. */
const plan: F.Piece<
  { readonly [k in "id" | "start" | "after" | "end" | "duration" | "until" | typeof TAGS[number]]: unknown }
> = {
  re: "(.*)",
  read: (to, [raw = ""], cx) => {
    const fields = Array.map(String.split(String.split(raw, /[#;]/)[0], ","), String.trim)
    const [tags, data] = Array.span(fields, (f) => Array.some(TAGS, (tag) => tag === f))
    const what = `task "${F.str(to["name"])}"`
    if (data.length === 0 || (data.length === 1 && data[0] === "")) {
      return cx.fail(`${what} needs an end or a duration after the colon, such as 3d or 2014-01-09`)
    }
    if (data.length > 3) {
      return cx.fail(`${what} has ${data.length} fields; it takes an id, a start, and an end or duration`)
    }
    for (const tag of tags) to[tag] = true
    const [end = "", start, id] = Array.reverse(data)
    const idsOf = (word: string, t = "") =>
      new RegExp(`^${word}\\s+[\\w\\- ]+$`).test(t) ? words(t).slice(1) : undefined
    const after = idsOf("after", start)
    const until = idsOf("until", end)
    F.merge(to, { id, after, start: after ? undefined : start, until, end: until ? undefined : end })
  },
  write: (t, out) => {
    const { after, duration = "0d", end = duration, id, start, until } = t
    const before = Array.fromIterable(out.parts("tasks")).at(-1)?.["id"]
    // An id needs a start after it, so a task that follows the one before says so.
    const follows = id === undefined || before === undefined ? undefined : `after ${F.str(before)}`
    const from = after === undefined ? start ?? follows : `after ${refs(after)}`
    return Array.join([
      ...Array.filter(TAGS, (tag) => t[tag] === true),
      ...(from === undefined ? [] : [...(id === undefined ? [] : [F.str(id)]), field(from)]),
      until === undefined ? field(end) : `until ${refs(until)}`
    ], ", ")
  }
}

/** Tasks by the names lines have for them: a task's own id, or for the nth without one `task<n>`. */
const byName = (tasks: ReadonlyArray<F.Fields>): ReadonlyMap<string, F.Fields> => {
  const names = new Map<string, F.Fields>()
  let n = 0
  for (const t of tasks) {
    const name = F.str(t["id"] ?? `task${++n}`)
    if (!names.has(name) || (t["id"] !== undefined && names.get(name)?.["id"] === undefined)) names.set(name, t)
  }
  return names
}
/** Gives the tasks that lines name their ids, tells durations from dates, and drops names of no task. */
const settle = (cx: F.Reading): void => {
  const tasks = F.partsOf(cx.model, "tasks")
  const names = byName(tasks)
  const idsOf = (t: F.Fields, f: string) => (Array.isArray(t[f]) ? Array.map(t[f], F.str) : [])
  for (const t of tasks) {
    for (const id of Array.flatMap(REFS, (f) => idsOf(t, f))) Object.assign(names.get(id) ?? {}, { id })
    const { end } = t
    const template = String.trim(F.str(cx.model["dateFormat"] ?? "YYYY-MM-DD"))
    if (Predicate.isString(end) && Dates.DURATION.test(end) && Dates.parse(end, template, 0) === undefined) {
      delete t["end"]
      t["duration"] = end
    }
  }
  const keys = Part.keysOf(tasks, { key: "tasks", id: "id" })
  const ids = Array.map(Array.filter(tasks, (t) => t["id"] !== undefined), F.idOf)
  Array.forEach(tasks, (t, i) => {
    for (const f of REFS) {
      const said = idsOf(t, f)
      const near = (id: string) =>
        ids.includes(id)
          ? Option.some(id)
          : Problem.suggest(id, Array.filter(ids, (o) => o !== t["id"]))
      const path = Part.pointer(["tasks", keys[i] ?? "", f])
      Array.forEach(said, (id, k) => {
        if (ids.includes(id)) return
        const dropped = Problem.make(
          "gantt/dropped-ref",
          `${path}/${k}`,
          `${f} names ${id}, which is no task, so it is dropped`,
          Record.filter({ span: cx.spanOf(t) }, Predicate.isNotUndefined)
        )
        cx.report(Option.match(near(id), {
          onNone: () => dropped,
          onSome: (to) => {
            const value = Array.dedupe(Array.getSomes(Array.map(said, near)))
            const description = `retargets ${id} to ${to}, the nearest task`
            return { ...dropped, fix: [{ op: "add", path, value, description }] }
          }
        }))
      })
      const kept = Array.filter(said, (id) => ids.includes(id))
      if (kept.length > 0) t[f] = kept
      else delete t[f]
    }
  })
}

const click: F.Statement = {
  line: { re: "click\\s+(\\S+)\\s*(?:href\\s+\"([^\"]*)\".*|call\\s+(.+)|.*)" },
  read: ([ids = "", href, call], cx) =>
    cx.later(() => {
      const names = byName(Array.fromIterable(cx.parts("tasks")))
      for (const id of words(ids)) {
        const t = names.get(id)
        if (t === undefined) cx.report(Problem.make("unsupported", "", `click names no task ${id}`))
        else if (href !== undefined) t["link"] = /^\s*(javascript|vbscript|data):/i.test(href) ? "about:blank" : href
        else if (call !== undefined) t["call"] = call
        else cx.report(K.lossy(`the click on ${id} is neither href nor call, and is not kept`))
        if (t) t["id"] = id
      }
    }),
  write: ({ line, model }, group) => {
    for (const { call, id, link } of group ? [] : F.partsOf(model, "tasks")) {
      if (id === undefined) continue
      if (link !== undefined) line(`click ${F.str(id)} href "${String.replace(F.str(link), /"/g, "%22")}"`)
      if (call !== undefined) line(`click ${F.str(id)} call ${LINE.write(F.str(call))}`)
    }
  },
  done: settle
}

/** A setting that a line of the text says over. */
const under = (key: string, ok: Predicate.Predicate<unknown>): K.Setting => ({
  read: (m, v) => (ok(v) ? { [key]: v, ...m } : undefined)
})
const compact = {
  read: (m: F.Fields, v: unknown) => (v === "compact" ? { ...m, compact: true } : m),
  write: (m: F.Fields) => (m["compact"] === true ? "compact" : undefined)
}

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "gantt",
  expects: "a task, which is a name, a colon and its dates, such as Draw : a1, 2014-01-01, 3d, a section, a click or "
    + "a setting",
  lines: K.lines,
  statements: [
    K.meta("front"),
    setting("dateFormat"),
    setting("axisFormat"),
    setting("tickInterval"),
    setting("todayMarker"),
    lines.own(F.line`weekday ${F.choice("weekday", "the weekday", weekdays)}`),
    lines.own(F.line`weekend ${F.choice("weekend", "the weekend", ["friday", "saturday"])}`),
    days("includes"),
    days("excludes"),
    lines.own(F.line`inclusiveEndDates${F.is({ inclusiveEndDates: true })}`),
    lines.own(F.line`topAxis${F.is({ topAxis: true })}`),
    lines.group("sections", K.SECTION, K.SECTIONED),
    click,
    {
      ...lines.add(
        "tasks",
        F.line`${
          F.text("name", { ...LINE, re: "[^:]*", write: (s) => String.replace(LINE.write(s), /:/g, " ") })
        } :${plan}`
      ),
      last: true
    }
  ],
  config: {
    section: "gantt",
    keys: {
      displayMode: { read: compact.read },
      axisFormat: under("axisFormat", Predicate.isString),
      tickInterval: under("tickInterval", Predicate.isString),
      weekday: under("weekday", (v) => Array.some(weekdays, (d) => d === v)),
      topAxis: under("topAxis", (v) => v === true),
      barGap: {
        read: (m, v) => {
          const layout = K.layoutOf(m)
          return Predicate.isNumber(v)
            ? { ...m, layout: { ...layout, spacing: { ...layout.spacing, node: v } } }
            : undefined
        }
      },
      barHeight: {
        read: (m, v) => {
          if (!Predicate.isNumber(v)) return undefined
          const own = { ...m }
          K.push(own, "layout", "rules", { _tag: "Size", targets: { collection: "tasks" }, height: v })
          return own
        }
      }
    },
    top: { displayMode: compact }
  }
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Gantt, grammar)
