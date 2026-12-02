/**
 * Mermaid `gantt` as a Grammar table: settings lines, `section`, `click`, and task lines
 * `name : [tags,] [id,] [start,] end`. An end is told apart from a duration by the chart's `dateFormat`, wherever
 * that line is written, so ends are classified once the last line is read. A task with no id is numbered as
 * Mermaid numbers it (`task1`, `task2`), and keeps that id in the model only when another line names it.
 *
 * Front matter `displayMode: compact` and `config.gantt` are read (s3: `Grammar.fromFront`): `axisFormat`,
 * `tickInterval`, `weekday` and `topAxis` fill what the text left unset, `barHeight` becomes a `Size` rule and
 * `barGap` the row spacing; Mermaid's other sizes are its look and come back `lossy`.
 *
 * `mermaid` is the codec (`Mermaid.read([mermaid])`, `Mermaid.write(mermaid)`), here with its grammar (R1).
 */
import * as Grammar from "../../Grammar.ts"
import { keysOf } from "../../internal/keys.ts"
import type * as Layout from "../../Layout.ts"
import * as Mermaid from "../../Mermaid.ts"
import type * as Problem from "../../Problem.ts"
import * as Dates from "./dates.ts"
import { Gantt as Type } from "./index.ts"
import type { Gantt, Section, Task } from "./model.ts"

type Draft = Omit<Mutable<Gantt>, "tasks" | "sections"> & { tasks: Array<Mutable<Task>>; sections?: Array<Section> }
type Mutable<T> = { -readonly [K in keyof T]: T[K] }
type Values = Grammar.Values
type Report = (p: Problem.Problem) => void

interface State {
  section: string | undefined
  /** Each task's Mermaid id: its own, or `task<n>` for the nth task with none. */
  ids: Array<string>
  counted: number
  named: Set<string>
}

const draft = (model: Gantt) => model as unknown as Draft
const stateOf = (values: Values): State => {
  const s = values["$state"] as Record<string, unknown>
  return (s["gantt"] ??= { section: undefined, ids: [], counted: 0, named: new Set() }) as State
}
const lossy = (values: Values, message: string) =>
  (values["$report"] as Report)({ code: "lossy", severity: "info", at: "", message })

const setting = (key: "dateFormat" | "axisFormat" | "tickInterval" | "todayMarker"): Grammar.Pattern<Gantt> => ({
  pattern: `${key} {text}`,
  slots: { text: { _tag: "Rest" } },
  read: (model, values) => {
    const text = (values["text"] as string).trim()
    if (text !== "") draft(model)[key] = text
    return model
  },
  print: (model) => (model[key] === undefined ? [] : [{ text: model[key]!.replace(/[\n;#]/g, " ") }])
})

const list = (key: "includes" | "excludes"): Grammar.Pattern<Gantt> => ({
  pattern: `${key} {text}`,
  slots: { text: { _tag: "Rest" } },
  read: (model, values) => {
    const merged = new Set(model[key] ?? [])
    for (const t of (values["text"] as string).toLowerCase().split(/[\s,]+/)) if (t !== "") merged.add(t)
    draft(model)[key] = [...merged]
    return model
  },
  print: (model) => (model[key] === undefined || model[key]!.length === 0 ? [] : [{ text: model[key]!.join(" ") }])
})

const flag = (key: "inclusiveEndDates" | "topAxis"): Grammar.Pattern<Gantt> => ({
  pattern: key,
  slots: {},
  read: (model) => ((draft(model)[key] = true), model),
  print: (model) => (model[key] === true ? [{}] : [])
})

const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const

const TAG = /^\s*(active|done|crit|milestone|vert)\s*$/
const AFTER = /^after\s+([\d\w\- ]+)$/
const UNTIL = /^until\s+([\d\w\- ]+)$/
const idsIn = (text: string) => text.split(" ").filter((s) => s !== "")

const slug = (name: string, taken: ReadonlySet<string>): string => {
  const base = name.trim().replace(/[^\p{L}\p{N}_.-]+/gu, "-").replace(/^[-]+|[-]+$/g, "") || "section"
  let id = base
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`
  return id
}

/** The task line, last in the table: reads `name : data`, and prints the sections, tasks and clicks in order. */
const task: Grammar.Pattern<Gantt> = {
  pattern: "{line}",
  slots: { line: { _tag: "Rest" } },
  read: (model, values) => {
    const report = values["$report"] as Report
    const line = values["line"] as string
    const colon = line.indexOf(":")
    if (colon < 0) {
      report({
        code: "syntax",
        severity: "error",
        at: "",
        message: `"${line.slice(0, 60)}" is no setting and no task: a task is a name, a colon and its dates`
      })
      return model
    }
    const name = line.slice(0, colon).trim()
    const fields = line.slice(colon + 1).split(/[#;]/)[0]!.split(",")
    const t: Mutable<Task> = { name }
    while (fields.length > 0) {
      const tag = TAG.exec(fields[0]!)
      if (tag === null) break
      t[tag[1] as "active" | "done" | "crit" | "milestone" | "vert"] = true
      fields.shift()
    }
    const data = fields.map((f) => f.trim())
    if (data.length === 0 || (data.length === 1 && data[0] === "")) {
      report({
        code: "syntax",
        severity: "error",
        at: "",
        message: `task "${name}" needs an end or a duration after the colon, such as 3d or 2014-01-09`
      })
      return model
    }
    if (data.length > 3) {
      report({
        code: "syntax",
        severity: "error",
        at: "",
        message: `task "${name}" has ${data.length} fields; a task takes an id, a start, and an end or duration`
      })
      return model
    }
    const st = stateOf(values)
    if (data.length === 3) {
      t.id = data[0]!
      st.ids.push(data[0]!)
    } else st.ids.push(`task${++st.counted}`)
    if (data.length >= 2) {
      const start = data[data.length - 2]!
      const after = AFTER.exec(start)
      if (after !== null) {
        t.after = idsIn(after[1]!)
        for (const id of t.after) st.named.add(id)
      } else t.start = start
    }
    const end = data[data.length - 1]!
    const until = UNTIL.exec(end)
    if (until !== null) {
      t.until = idsIn(until[1]!)
      for (const id of t.until) st.named.add(id)
    } else t.end = end
    if (st.section !== undefined) t.section = st.section
    draft(model).tasks.push(t)
    return model
  },
  print: (model) => body(model).map((line) => ({ line }))
}

const one = (text: string) => text.replace(/[\n\r]+/g, " ")
const field = (text: string) => one(text).replace(/[,#;]/g, " ").trim()

const body = (model: Gantt): Array<string> => {
  const out: Array<string> = []
  const keys = keysOf(model.tasks, { key: "tasks", id: "id" })
  const names = new Map((model.sections ?? []).map((s) => [s.id, s.name]))
  const written = new Set<string>()
  let section: string | undefined
  model.tasks.forEach((t, i) => {
    if (t.section !== section && t.section !== undefined && names.has(t.section)) {
      out.push(`section ${one(names.get(t.section)!)}`)
      written.add(t.section)
    }
    section = t.section
    const parts: Array<string> = []
    for (const tag of ["active", "done", "crit", "milestone", "vert"] as const) if (t[tag] === true) parts.push(tag)
    const start = t.after !== undefined ? `after ${t.after.join(" ")}` : t.start
    // Mermaid holds an id only before a start: a task with an id and no start follows the task before it.
    const before = i > 0 ? model.tasks[i - 1]!.id : undefined
    const from = start ?? (t.id !== undefined && before !== undefined ? `after ${before}` : undefined)
    if (t.id !== undefined && from !== undefined) parts.push(t.id)
    if (from !== undefined) parts.push(field(from))
    parts.push(t.until !== undefined ? `until ${t.until.join(" ")}` : field(t.end ?? t.duration ?? "0d"))
    out.push(`${one(t.name).replace(/:/g, " ")} :${parts.join(", ")}`)
    if (t.link !== undefined) out.push(`click ${keys[i]} href ${JSON.stringify(t.link)}`)
    if (t.call !== undefined) out.push(`click ${keys[i]} call ${t.call}`)
  })
  for (const s of model.sections ?? []) if (!written.has(s.id)) out.push(`section ${one(s.name)}`)
  return out
}

const SCRIPT = /^\s*(javascript|vbscript|data):/i

const click: Grammar.Pattern<Gantt> = {
  pattern: "click {ids} {rest}",
  slots: { ids: { _tag: "Rest" }, rest: { _tag: "Rest" } },
  read: (model, values) => {
    const st = stateOf(values)
    const rest = (values["rest"] as string).trim()
    const href = /^href\s+"([^"]*)"/.exec(rest)
    const call = /^call\s+(.+)$/.exec(rest)
    for (const id of (values["ids"] as string).split(",").map((s) => s.trim())) {
      const i = st.ids.indexOf(id)
      const t = draft(model).tasks[i]
      if (t === undefined) {
        ;(values["$report"] as Report)({
          code: "unsupported",
          severity: "warning",
          at: "",
          message: `click names no task ${id}`
        })
        continue
      }
      st.named.add(id)
      if (href !== null) t.link = SCRIPT.test(href[1]!) ? "about:blank" : href[1]!
      else if (call !== null) t.call = call[1]!.trim()
      else lossy(values, `the click on ${id} is neither href nor call, and is not kept`)
    }
    return model
  }
}

export const grammar: Grammar.Grammar<Gantt> = Grammar.make<Gantt>({
  keyword: "gantt",
  empty: () => ({ tasks: [] }) as unknown as Gantt,
  patterns: [
    { pattern: "gantt", slots: {}, read: (model) => model, print: () => [{}] },
    {
      pattern: "title {text}",
      slots: { text: { _tag: "Rest" } },
      read: (model, values) => ((draft(model).title = (values["text"] as string).trim()), model)
    },
    {
      pattern: "accTitle: {text}",
      slots: { text: { _tag: "Rest" } },
      read: (model, values) => {
        if (model.title === undefined) draft(model).title = (values["text"] as string).trim()
        else lossy(values, "accTitle is kept only when there is no title")
        return model
      }
    },
    {
      pattern: "accDescr{text}",
      slots: { text: { _tag: "Rest" } },
      read: (model, values) => {
        const t = (values["text"] as string).trim()
        const block = /^\{([\s\S]*)\}$/.exec(t)
        draft(model).description = block !== null
          ? block[1]!.split("\n").map((l) => l.trim()).filter((l) => l !== "").join("\n")
          : t.replace(/^:\s*/, "")
        return model
      },
      print: (
        model
      ) => (model.description === undefined
        ? []
        : [{ text: model.description.includes("\n") ? ` {\n${model.description}\n}` : `: ${model.description}` }])
    },
    setting("dateFormat"),
    setting("axisFormat"),
    setting("tickInterval"),
    setting("todayMarker"),
    list("includes"),
    list("excludes"),
    flag("inclusiveEndDates"),
    flag("topAxis"),
    {
      pattern: "weekday {day}",
      slots: { day: { _tag: "Word", of: WEEKDAYS } },
      read: (model, values) => ((draft(model).weekday = values["day"] as NonNullable<Gantt["weekday"]>), model),
      print: (model) => (model.weekday === undefined ? [] : [{ day: model.weekday }])
    },
    {
      pattern: "weekend {day}",
      slots: { day: { _tag: "Word", of: ["friday", "saturday"] } },
      read: (model, values) => ((draft(model).weekend = values["day"] as NonNullable<Gantt["weekend"]>), model),
      print: (model) => (model.weekend === undefined ? [] : [{ day: model.weekend }])
    },
    {
      pattern: "section {name}",
      slots: { name: { _tag: "Rest" } },
      read: (model, values) => {
        const d = draft(model)
        const name = (values["name"] as string).trim()
        const id = slug(name, new Set((d.sections ?? []).map((s) => s.id)))
        d.sections = [...(d.sections ?? []), { id, name }]
        stateOf(values).section = id
        return model
      }
    },
    click,
    task
  ],
  finish: (model, state) => {
    const d = draft(model)
    const st = (state["gantt"] as State | undefined) ??
      { section: undefined, ids: [], counted: 0, named: new Set<string>() }
    const template = (d.dateFormat ?? "YYYY-MM-DD").trim()
    d.tasks.forEach((t, i) => {
      // A task no line names keeps no id of its own; one that is named by its number keeps that number.
      if (t.id === undefined && st.named.has(st.ids[i]!) && !d.tasks.some((o) => o.id === st.ids[i])) t.id = st.ids[i]!
      if (t.end !== undefined && Dates.parse(t.end, template, 0) === undefined && Dates.DURATION.test(t.end)) {
        t.duration = t.end
        delete t.end
      }
    })
    // Keys in a stable order for round trips: the order a model is written in.
    d.tasks = d.tasks.map((t) => {
      const o: Mutable<Task> = { ...(t.id === undefined ? {} : { id: t.id }), name: t.name }
      for (
        const k of [
          "section",
          "start",
          "after",
          "end",
          "duration",
          "until",
          "active",
          "done",
          "crit",
          "milestone",
          "vert",
          "link",
          "call"
        ] as const
      ) if (t[k] !== undefined) (o as Record<string, unknown>)[k] = t[k]
      return o
    })
    return model
  },
  front: (model) => {
    const out: Record<string, unknown> = {}
    if (model.compact === true) out["displayMode"] = "compact"
    if (model.layout !== undefined) out["layout"] = model.layout
    if (model.look !== undefined) out["look"] = model.look
    return out
  },
  fromFront: (model, key, value, report) => {
    const d = draft(model)
    if (key === "displayMode") {
      if (value === "compact") d.compact = true
      return model
    }
    if (key !== "config" || typeof value !== "object" || value === null) return undefined
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k !== "gantt" || typeof v !== "object" || v === null) {
        report({
          code: "lossy",
          severity: "info",
          at: "",
          message: `front matter config.${k} is Mermaid's own and is not kept`
        })
        continue
      }
      for (const [g, w] of Object.entries(v as Record<string, unknown>)) {
        if ((g === "axisFormat" || g === "tickInterval") && typeof w === "string") d[g] ??= w
        else if (g === "weekday" && typeof w === "string" && (WEEKDAYS as ReadonlyArray<string>).includes(w)) {
          d.weekday ??= w as NonNullable<Gantt["weekday"]>
        } else if (g === "topAxis" && w === true) d.topAxis ??= true
        else if (g === "displayMode" && w === "compact") d.compact = true
        else if (g === "barHeight" && typeof w === "number") {
          const rule: Layout.Rule = { _tag: "Size", targets: { collection: "tasks" }, height: w }
          d.layout = { ...d.layout, rules: [...(d.layout?.rules ?? []), rule] }
        } else if (g === "barGap" && typeof w === "number") {
          d.layout = { ...d.layout, spacing: { ...d.layout?.spacing, node: w } }
        } else {report({
            code: "lossy",
            severity: "info",
            at: "",
            message: `config.gantt.${g} is Mermaid's own look and is not kept; the look and layout rules size the chart`
          })}
      }
    }
    return model
  }
})

/** `gantt` text in and out. */
export const mermaid: Mermaid.Codec<Gantt> = /*#__PURE__*/ Mermaid.make(Type, grammar)
