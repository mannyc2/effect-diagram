/**
 * Mermaid `gantt` as a Grammar table: settings lines, `section`, `click`, and task lines
 * `name : [tags,] [id,] [start,] end`. An end is told apart from a duration by the chart's `dateFormat`, wherever
 * that line is written, so ends are classified once the last line is read. A task with no id is numbered as
 * Mermaid numbers it (`task1`, `task2`), and keeps that id in the model only when another line names it.
 *
 * Front matter `displayMode: compact` and `config.gantt` are read: `axisFormat`, `tickInterval`, `weekday` and
 * `topAxis` fill what the text left unset, `barHeight` becomes a `Size` rule and `barGap` the row spacing;
 * Mermaid's other sizes are its look and come back `lossy`.
 *
 * `mermaid` is the codec (`Mermaid.read([mermaid])`, `Mermaid.write(mermaid)`), here with its grammar.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import { inReach, keysOf, nearest, pointer } from "../../internal/keys.ts"
import * as Mermaid from "../../Mermaid.ts"
import type * as Problem from "../../Problem.ts"
import * as Dates from "./dates.ts"
import { Gantt as Type } from "./index.ts"
import { type Gantt, type Task, weekdays } from "./model.ts"

type Mut<T> = { -readonly [K in keyof T]: T[K] }
type P = Grammar.Pattern<Gantt>
type Row = Grammar.Row<Gantt>
/** What the lines read so far hold: the tasks, their lines and sections, each task's Mermaid id, the ids lines name. */
type State = { tasks: Array<Mut<Task>>; sections: Array<{ id: string; name: string }>; section?: string } & {
  ids: Array<string>
  spans: Array<Problem.Span>
  counted: number
  named: Set<string>
}

const st = (cx: Grammar.Context<Gantt>): State => {
  const s = cx.state["gantt"]
  if (isState(s)) return s
  const fresh: State = { tasks: [], sections: [], ids: [], spans: [], counted: 0, named: new Set() }
  cx.state["gantt"] = fresh
  return fresh
}
const isState = (u: unknown): u is State => typeof u === "object" && u !== null && "named" in u
const on = (m: Gantt, s: State): Gantt => ({
  ...m,
  tasks: s.tasks,
  ...(s.sections.length > 0 ? { sections: s.sections } : {})
})
const lossy = (cx: Grammar.Context<Gantt>, message: string) =>
  cx.report({ code: "lossy", severity: "info", at: "", message })
const one = (text: string) => text.replace(/[\n\r]+/g, " ")
const text = (v: Grammar.Values, key = "text") => String(v[key] ?? "").trim()

const SETTINGS = ["dateFormat", "axisFormat", "tickInterval", "todayMarker", "weekday", "weekend"] as const
const LISTS = ["includes", "excludes"] as const
const SETTINGS_AND_LISTS = /*#__PURE__*/ (() => [...SETTINGS, ...LISTS])()
const FLAGS = ["inclusiveEndDates", "topAxis"] as const
const TAGS = ["active", "done", "crit", "milestone", "vert"] as const
const AFTER = /^after\s+([\d\w\- ]+)$/, UNTIL = /^until\s+([\d\w\- ]+)$/, SCRIPT = /^\s*(javascript|vbscript|data):/i
const idsIn = (t: string) => t.split(" ").filter((s) => s !== "")
const tagOf = (f: string | undefined) => TAGS.find((k) => k === f?.trim())

const header: P = { pattern: "gantt", slots: {}, read: (m) => m }

const titleLine: P = {
  pattern: "{kw}{text:Rest}",
  slots: { kw: { _tag: "Word", of: ["title", "accTitle"] } },
  read: (m, v, cx) => {
    if (v["kw"] === "accTitle" && m.title !== undefined) {
      return lossy(cx, "accTitle is kept only when there is no title"), m
    }
    return { ...m, title: text(v).replace(/^:\s*/, "") }
  }
}

const accDescr: P = {
  pattern: "accDescr{text:Rest}",
  slots: {},
  read: (m, v) => {
    const block = /^\{([\s\S]*)\}$/.exec(text(v))?.[1]
    const lines = block?.split("\n").map((l) => l.trim()).filter((l) => l !== "").join("\n")
    return { ...m, description: lines ?? text(v).replace(/^:\s*/, "") }
  }
}

const setting: P = {
  pattern: "{kw}{text:Rest}",
  slots: { kw: { _tag: "Word", of: SETTINGS_AND_LISTS } },
  read: (m, v) => {
    const [kw, t] = [String(v["kw"]), text(v)]
    const list = LISTS.find((k) => k === kw)
    if (list !== undefined) {
      const merged = new Set([...(m[list] ?? []), ...t.toLowerCase().split(/[\s,]+/).filter((w) => w !== "")])
      return { ...m, [list]: [...merged] }
    }
    if (kw === "weekday" || kw === "weekend") {
      const day = weekdays.find((d) => d === t.toLowerCase())
      if (day === undefined || (kw === "weekend" && day !== "friday" && day !== "saturday")) {
        throw new Error(`${kw} ${t} is no day`)
      }
      return kw === "weekday" ? { ...m, weekday: day } : { ...m, weekend: day === "friday" ? "friday" : "saturday" }
    }
    return t === "" ? m : { ...m, [kw]: t }
  }
}

const flag: P = {
  pattern: "{kw}",
  slots: { kw: { _tag: "Word", of: FLAGS } },
  read: (m, v) => (v["kw"] === "topAxis" ? { ...m, topAxis: true } : { ...m, inclusiveEndDates: true })
}

const slug = (name: string, taken: ReadonlyArray<{ id: string }>): string => {
  const base = name.trim().replace(/[^\p{L}\p{N}_.-]+/gu, "-").replace(/^-+|-+$/g, "") || "section"
  let id = base
  for (let n = 2; taken.some((s) => s.id === id); n++) id = `${base}-${n}`
  return id
}

const section: P = {
  pattern: "section {name:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const s = st(cx)
    const [name, id] = [text(v, "name"), slug(text(v, "name"), s.sections)]
    s.sections.push({ id, name })
    s.section = id
    return on(m, s)
  }
}

const click: P = {
  pattern: "click {rest:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const s = st(cx)
    const [, ids = "", how = ""] = /^(\S+)\s*(.*)$/.exec(text(v, "rest")) ?? []
    const [href, call] = [/^href\s+"([^"]*)"/.exec(how)?.[1], /^call\s+(.+)$/.exec(how)?.[1]]
    for (const id of ids.split(",").map((i) => i.trim())) {
      const t = s.tasks[s.ids.indexOf(id)]
      if (t === undefined) {
        cx.report({ code: "unsupported", severity: "warning", at: "", message: `click names no task ${id}` })
      } else if (href !== undefined) t.link = SCRIPT.test(href) ? "about:blank" : href
      else if (call !== undefined) t.call = call.trim()
      else lossy(cx, `the click on ${id} is neither href nor call, and is not kept`)
      if (t !== undefined) s.named.add(id)
    }
    return on(m, s)
  }
}

/** The task line, last in the table: `name : [tags,] [id,] [start,] end`. */
const taskLine: P = {
  pattern: "{line:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const line = text(v, "line")
    const colon = line.indexOf(":")
    if (colon < 0) {
      throw new Error(`"${line.slice(0, 60)}" is no setting and no task: a task is a name, a colon and its dates`)
    }
    const [name, fields] = [line.slice(0, colon).trim(), line.slice(colon + 1).split(/[#;]/)[0]?.split(",") ?? []]
    const t: Mut<Task> = { name }
    let n = 0
    for (let k = tagOf(fields[0]); k !== undefined; k = tagOf(fields[++n])) t[k] = true
    const data = fields.slice(n).map((f) => f.trim())
    if (data.length === 0 || (data.length === 1 && data[0] === "")) {
      throw new Error(`task "${name}" needs an end or a duration after the colon, such as 3d or 2014-01-09`)
    }
    if (data.length > 3) {
      throw new Error(`task "${name}" has ${data.length} fields; it takes an id, a start, and an end or duration`)
    }
    const s = st(cx)
    if (data.length === 3) t.id = data[0] ?? ""
    s.ids.push(t.id ?? `task${++s.counted}`)
    const start = data.length >= 2 ? data[data.length - 2] ?? "" : undefined
    const [after, end] = [start === undefined ? undefined : AFTER.exec(start)?.[1], data[data.length - 1] ?? ""]
    const until = UNTIL.exec(end)?.[1]
    if (after !== undefined) t.after = idsIn(after)
    else if (start !== undefined) t.start = start
    if (until !== undefined) t.until = idsIn(until)
    else t.end = end
    for (const id of [...(t.after ?? []), ...(t.until ?? [])]) s.named.add(id)
    if (s.section !== undefined) t.section = s.section
    s.tasks.push(t)
    s.spans.push(cx.span)
    return on(m, s)
  }
}

/**
 * Once the last line is read: ends that are durations in the chart's format, the numbered ids other lines name, and
 * each `after` or `until` id that names no task dropped, as salvage drops it, and said at its line (`dangling-ref`),
 * the nearest task its fix: Mermaid draws such a task too.
 */
const finish = (m: Gantt, cx: Grammar.Context<Gantt>): Gantt => {
  const s = st(cx)
  const template = (m.dateFormat ?? "YYYY-MM-DD").trim()
  const tasks = s.tasks.map((t, i) => {
    const id = s.ids[i] ?? ""
    const numbered = t.id === undefined && s.named.has(id) && !s.tasks.some((o) => o.id === id) ? { id } : {}
    if (t.end === undefined || Dates.parse(t.end, template, 0) !== undefined || !Dates.DURATION.test(t.end)) {
      return { ...numbered, ...t }
    }
    const { end, ...rest } = t
    return { ...numbered, ...rest, duration: end }
  })
  const [ids, keys] = [new Set(tasks.flatMap((t) => t.id ?? [])), keysOf(tasks, { key: "tasks", id: "id" })]
  return {
    ...m,
    tasks: tasks.map((t, i) => known(t, [pointer(["tasks", keys[i] ?? ""]), s.spans[i] ?? cx.span], ids, cx.report))
  }
}

/**
 * A task less its `after` and `until` ids that name no task, each said; its fix retargets it to the nearest other task
 * within `Keys.inReach`, and past it there is none (the read has unset it, as salvage would).
 */
const known = (
  t: Task,
  [at, span]: readonly [string, Problem.Span],
  ids: ReadonlySet<string>,
  say: Grammar.Report
) => {
  const near = (id: string) => (ids.has(id) ? id : inReach(id, nearest(id, [...ids].filter((o) => o !== t.id))))
  let out = t
  for (const f of ["after", "until"] as const) {
    const [list = [], path, { [f]: _, ...rest }] = [t[f], `${at}/${f}`, out]
    const value = [...new Set(list.flatMap((id) => near(id) ?? []))]
    for (const [k, id] of list.entries()) {
      const fix = [{ op: "add" as const, path, value, description: `retargets ${id} to ${near(id)}, the nearest task` }]
      const message = `${f} names ${id}, which is no task, so it is dropped`
      const p = { code: "gantt/dropped-ref", severity: "warning", at: `${path}/${k}`, message, span } as const
      if (!ids.has(id)) say(near(id) === undefined ? p : { ...p, fix })
    }
    const kept = list.filter((id) => ids.has(id))
    if (kept.length < list.length) out = kept.length > 0 ? { ...rest, [f]: kept } : rest
  }
  return out
}

const field = (t: string) => one(t).replace(/[,#;]/g, " ").trim()

/** Settings, then the tasks in order, each section's line before its first task, and each click after its task. */
const rows = (m: Gantt): ReadonlyArray<Row> => {
  const out: Array<Row> = []
  for (const kw of SETTINGS) {
    if (m[kw] !== undefined) out.push({ pattern: setting, values: { kw, text: ` ${one(m[kw] ?? "")}` } })
  }
  for (const kw of LISTS) {
    if ((m[kw] ?? []).length > 0) out.push({ pattern: setting, values: { kw, text: ` ${(m[kw] ?? []).join(" ")}` } })
  }
  for (const kw of FLAGS) if (m[kw] === true) out.push({ pattern: flag, values: { kw } })
  const keys = keysOf(m.tasks, { key: "tasks", id: "id" })
  const names = new Map((m.sections ?? []).map((s) => [s.id, s.name]))
  const written = new Set<string>()
  const put = (line: string) => out.push({ pattern: taskLine, values: { line } })
  m.tasks.forEach((t, i) => {
    const name = t.section === undefined ? undefined : names.get(t.section)
    if (t.section !== m.tasks[i - 1]?.section && t.section !== undefined && name !== undefined) {
      out.push({ pattern: section, values: { name: one(name) } })
      written.add(t.section)
    }
    // Mermaid holds an id only before a start: a task with an id and no start follows the task before it.
    const before = m.tasks[i - 1]?.id
    const from = t.after !== undefined
      ? `after ${t.after.join(" ")}`
      : t.start ?? (t.id !== undefined && before !== undefined ? `after ${before}` : undefined)
    const parts = [...TAGS.filter((k) => t[k] === true), ...(t.id !== undefined && from !== undefined ? [t.id] : [])]
    if (from !== undefined) parts.push(field(from))
    parts.push(t.until !== undefined ? `until ${t.until.join(" ")}` : field(t.end ?? t.duration ?? "0d"))
    put(`${one(t.name).replace(/:/g, " ")} :${parts.join(", ")}`)
    if (t.link !== undefined) put(`click ${keys[i]} href "${t.link.replace(/"/g, "%22")}"`)
    if (t.call !== undefined) put(`click ${keys[i]} call ${one(t.call)}`)
  })
  for (const s of m.sections ?? []) {
    if (!written.has(s.id)) out.push({ pattern: section, values: { name: one(s.name) } })
  }
  return [{ pattern: header, values: {}, children: out }]
}

/** `displayMode` and `config.gantt`: what the text left unset; Mermaid's other sizes are its look (lossy). */
const readFront = (m: Gantt, path: string, value: unknown): Gantt | undefined => {
  const key = path.replace(/^config\.gantt\./, "")
  if (key === "displayMode") return value === "compact" ? { ...m, compact: true } : m
  if (key === path) return undefined
  if (key === "axisFormat" && typeof value === "string") return { axisFormat: value, ...m }
  if (key === "tickInterval" && typeof value === "string") return { tickInterval: value, ...m }
  const weekday = weekdays.find((d) => d === value)
  if (key === "weekday" && weekday !== undefined) return { weekday, ...m }
  if (key === "topAxis" && value === true) return { ...m, topAxis: true }
  if (typeof value !== "number" || (key !== "barHeight" && key !== "barGap")) return undefined
  const layout = m.layout ?? {}
  if (key === "barGap") return { ...m, layout: { ...layout, spacing: { ...layout.spacing, node: value } } }
  return {
    ...m,
    layout: {
      ...layout,
      rules: [...(layout.rules ?? []), { _tag: "Size", targets: { collection: "tasks" }, height: value }]
    }
  }
}

const writeFront = (m: Gantt) => ({
  ...(m.title === undefined ? {} : { title: m.title }),
  ...(m.description === undefined ? {} : { description: m.description }),
  ...(m.compact === true ? { displayMode: "compact" } : {})
})

export const grammar = /*#__PURE__*/ Grammar.make<Gantt>({
  keyword: "gantt",
  empty: () => ({ tasks: [] }),
  patterns: [header, titleLine, accDescr, setting, flag, section, click, taskLine],
  finish,
  readFront,
  writeFront,
  rows
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Type, grammar)
