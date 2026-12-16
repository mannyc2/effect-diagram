/**
 * Mermaid `gantt` as a Grammar table: settings, `section`, `click`, task lines `name : [tags,] [id,] [start,] end`,
 * `displayMode: compact` and `config.gantt` front matter.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import * as Dates from "./dates.ts"
import { Gantt as Type } from "./index.ts"
import { type Gantt, type Task, weekdays } from "./model.ts"

type Settings = Omit<Gantt, "tasks" | "sections">
type State = R.Mut<Settings> & {
  readonly tasks: Array<R.Mut<Task>>
  readonly sections: Array<{ id: string; name: string }>
  section?: string | undefined
  readonly ids: Array<string>
  readonly spans: Array<Problem.Span>
  counted: number
  readonly named: Set<string>
}

const one = (text: string) => String.replace(text, /[\n\r]+/g, " ")
const text = (v: Grammar.Values, key = "text") => String.trim(globalThis.String(v[key] ?? ""))

const SETTINGS = ["dateFormat", "axisFormat", "tickInterval", "todayMarker", "weekday", "weekend"] as const
const LISTS = ["includes", "excludes"] as const
const SETTINGS_AND_LISTS = /*#__PURE__*/ (() => [...SETTINGS, ...LISTS])()
const FLAGS = ["inclusiveEndDates", "topAxis"] as const
const TAGS = ["active", "done", "crit", "milestone", "vert"] as const
const AFTER = /^after\s+([\d\w\- ]+)$/
const UNTIL = /^until\s+([\d\w\- ]+)$/
const SCRIPT = /^\s*(javascript|vbscript|data):/i
const idsIn = (t: string) => Array.filter(String.split(t, " "), (s) => s !== "")
const tagOf = (f: string | undefined) => {
  if (f === undefined) return undefined
  const t = String.trim(f)
  return Option.getOrUndefined(Array.findFirst(TAGS, (k) => k === t))
}

const setting: Grammar.Pattern<State> = {
  pattern: "{kw}{text:Rest}",
  slots: { kw: { _tag: "Word", of: SETTINGS_AND_LISTS } },
  read: (s, v, cx) => {
    const kw = globalThis.String(v["kw"])
    const t = text(v)
    const own = Array.findFirst(LISTS, (k) => k === kw)
    if (Option.isSome(own)) {
      const list = own.value
      s[list] = [
        ...new Set([
          ...(s[list] ?? []),
          ...Array.filter(String.split(String.toLowerCase(t), /[\s,]+/), (w) => w !== "")
        ])
      ]
      return
    }
    if (kw === "weekday" || kw === "weekend") {
      const lower = String.toLowerCase(t)
      const day = Option.getOrUndefined(Array.findFirst(weekdays, (d) => d === lower))
      if (day === undefined || (kw === "weekend" && day !== "friday" && day !== "saturday")) {
        return cx.fail(`${kw} ${t} is no day`)
      }
      if (kw === "weekday") s.weekday = day
      else s.weekend = day === "friday" ? "friday" : "saturday"
      return
    }
    if (t === "") return
    if (kw === "dateFormat") s.dateFormat = t
    else if (kw === "axisFormat") s.axisFormat = t
    else if (kw === "tickInterval") s.tickInterval = t
    else if (kw === "todayMarker") s.todayMarker = t
  }
}

const flag: Grammar.Pattern<State> = {
  pattern: "{kw}",
  slots: { kw: { _tag: "Word", of: FLAGS } },
  read: (s, v) => {
    if (v["kw"] === "topAxis") s.topAxis = true
    else s.inclusiveEndDates = true
  }
}

const section = /*#__PURE__*/ R.rest<State>("section", (s, raw, cx) => {
  const name = String.trim(raw)
  const base = R.dashSlug(name, "section")
  let id = base
  for (let n = 2; Array.some(s.sections, (x) => x.id === id); n++) id = `${base}-${n}`
  cx.track("sections", s.sections.push({ id, name }) - 1)
  s.section = id
})

const click = /*#__PURE__*/ R.rest<State>("click", (s, raw, cx) => {
  const [, ids = "", how = ""] = /^(\S+)\s*(.*)$/.exec(String.trim(raw)) ?? []
  const href = /^href\s+"([^"]*)"/.exec(how)?.[1]
  const call = /^call\s+(.+)$/.exec(how)?.[1]
  for (const id of Array.map(String.split(ids, ","), (i) => String.trim(i))) {
    const t = s.tasks[s.ids.indexOf(id)]
    if (t === undefined) R.warn(cx, `click names no task ${id}`)
    else if (href !== undefined) t.link = SCRIPT.test(href) ? "about:blank" : href
    else if (call !== undefined) t.call = String.trim(call)
    else R.lossy(cx, `the click on ${id} is neither href nor call, and is not kept`)
    if (t !== undefined) s.named.add(id)
  }
})

/** A task's start (a date, or after other tasks) and its end (a date, a duration, or until other tasks). */
const datesOf = (t: R.Mut<Task>, data: ReadonlyArray<string>) => {
  const start = data.length >= 2 ? data[data.length - 2] ?? "" : undefined
  const after = start === undefined ? undefined : AFTER.exec(start)?.[1]
  const end = data[data.length - 1] ?? ""
  const until = UNTIL.exec(end)?.[1]
  if (after !== undefined) t.after = idsIn(after)
  else if (start !== undefined) t.start = start
  if (until !== undefined) t.until = idsIn(until)
  else t.end = end
}

const taskLine = /*#__PURE__*/ R.stmt<State>((s, raw, cx) => {
  const line = String.trim(raw)
  const at = String.indexOf(line, ":")
  if (Option.isNone(at)) {
    return cx.fail(`"${String.slice(line, 0, 60)}" is no setting and no task: a task is a name, a colon and its dates`)
  }
  const colon = at.value
  const name = String.trim(String.slice(line, 0, colon))
  const fields = String.split(String.split(String.slice(line, colon + 1), /[#;]/)[0], ",")
  const t: R.Mut<Task> = { name }
  let n = 0
  for (let k = tagOf(fields[0]); k !== undefined; k = tagOf(fields[++n])) t[k] = true
  const data = Array.map(fields.slice(n), (f) => String.trim(f))
  if (data.length === 0 || (data.length === 1 && data[0] === "")) {
    return cx.fail(`task "${name}" needs an end or a duration after the colon, such as 3d or 2014-01-09`)
  }
  if (data.length > 3) {
    return cx.fail(`task "${name}" has ${data.length} fields; it takes an id, a start, and an end or duration`)
  }
  if (data.length === 3) t.id = data[0] ?? ""
  s.ids.push(t.id ?? `task${++s.counted}`)
  datesOf(t, data)
  for (const id of [...(t.after ?? []), ...(t.until ?? [])]) s.named.add(id)
  if (s.section !== undefined) t.section = s.section
  s.tasks.push(t)
  s.spans.push(cx.span)
})

const known = (
  t: Task,
  [at, span]: readonly [string, Problem.Span],
  ids: ReadonlySet<string>,
  say: Grammar.Report
) => {
  const near = (
    id: string
  ) => (ids.has(id) ? id : Option.getOrUndefined(Problem.suggest(id, Array.filter([...ids], (o) => o !== t.id))))
  let out = t
  for (const f of ["after", "until"] as const) {
    const list = t[f] ?? []
    const path = `${at}/${f}`
    const { [f]: _, ...rest } = out
    const value = Array.dedupe(Array.filter(Array.map(list, (id) => near(id)), Predicate.isNotUndefined))
    for (const [k, id] of list.entries()) {
      const fix = [{ op: "add" as const, path, value, description: `retargets ${id} to ${near(id)}, the nearest task` }]
      const message = `${f} names ${id}, which is no task, so it is dropped`
      const p = Problem.make("gantt/dropped-ref", `${path}/${k}`, message, { span })
      if (!ids.has(id)) say(near(id) === undefined ? p : { ...p, fix })
    }
    const kept = Array.filter(list, (id) => ids.has(id))
    if (kept.length < list.length) out = kept.length > 0 ? { ...rest, [f]: kept } : rest
  }
  return out
}

const finish = (s: State, cx: Grammar.Context<State>): Gantt => {
  const template = String.trim(s.dateFormat ?? "YYYY-MM-DD")
  const raw = Array.map(s.tasks, (t, i) => {
    const id = s.ids[i] ?? ""
    const numbered = t.id === undefined && s.named.has(id) && !Array.some(s.tasks, (o) => o.id === id) ? { id } : {}
    if (t.end === undefined || Dates.parse(t.end, template, 0) !== undefined || !Dates.DURATION.test(t.end)) {
      return { ...numbered, ...t }
    }
    const { end: _, ...rest } = t
    return { ...numbered, ...rest, duration: t.end }
  })
  const ids = new Set(Array.filter(Array.map(raw, (t) => t.id), Predicate.isNotUndefined))
  const keys = Part.keysOf(raw, { key: "tasks", id: "id" })
  const tasks = Array.map(
    raw,
    (t, i) => known(t, [Part.pointer(["tasks", keys[i] ?? ""]), s.spans[i] ?? cx.span], ids, cx.report)
  )
  R.flushSpans(cx, "tasks", tasks, (_, i) => s.spans[i])
  const { tasks: _t, sections, section: _sec, ids: _ids, spans: _sp, counted: _c, named: _n, ...head } = s
  return { ...head, tasks, ...(sections.length > 0 ? { sections } : {}) }
}

const field = (t: string) => String.trim(String.replace(one(t), /[,#;]/g, " "))

const write = (m: Gantt, w: Grammar.Writer): void =>
  w.block("gantt", () => {
    for (const kw of SETTINGS) if (m[kw] !== undefined) w.line(`${kw} ${one(m[kw] ?? "")}`)
    for (const kw of LISTS) if ((m[kw] ?? []).length > 0) w.line(`${kw} ${Array.join(m[kw] ?? [], " ")}`)
    for (const kw of FLAGS) if (m[kw] === true) w.line(kw)
    const keys = Part.keysOf(m.tasks, { key: "tasks", id: "id" })
    const names = new Map(Array.map(m.sections ?? [], (s) => [s.id, s.name]))
    const written = new Set<string>()
    Array.forEach(m.tasks, (t, i) => {
      const name = t.section === undefined ? undefined : names.get(t.section)
      if (t.section !== m.tasks[i - 1]?.section && t.section !== undefined && name !== undefined) {
        w.line(`section ${one(name)}`)
        written.add(t.section)
      }
      const before = m.tasks[i - 1]?.id
      const from = t.after !== undefined
        ? `after ${Array.join(t.after, " ")}`
        : t.start ?? (t.id !== undefined && before !== undefined ? `after ${before}` : undefined)
      const parts = [
        ...Array.filter(TAGS, (k) => t[k] === true),
        ...(t.id !== undefined && from !== undefined ? [t.id] : [])
      ]
      if (from !== undefined) parts.push(field(from))
      parts.push(t.until !== undefined ? `until ${Array.join(t.until, " ")}` : field(t.end ?? t.duration ?? "0d"))
      w.line(`${String.replace(one(t.name), /:/g, " ")} :${Array.join(parts, ", ")}`)
      if (t.link !== undefined) w.line(`click ${keys[i]} href "${String.replace(t.link, /"/g, "%22")}"`)
      if (t.call !== undefined) w.line(`click ${keys[i]} call ${one(t.call)}`)
    })
    for (const s of m.sections ?? []) if (!written.has(s.id)) w.line(`section ${one(s.name)}`)
  })

const readFront = (m: Gantt, path: string, value: unknown): Gantt | undefined => {
  if (path === "displayMode") return value === "compact" ? { ...m, compact: true } : m
  if (!String.startsWith(path, "config.gantt.")) return undefined
  const key = String.slice(path, 13)
  if ((key === "axisFormat" || key === "tickInterval") && typeof value === "string") return { [key]: value, ...m }
  const weekday = Option.getOrUndefined(Array.findFirst(weekdays, (d) => d === value))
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

export const grammar: Grammar.Grammar<Gantt> = /*#__PURE__*/ (() =>
  Grammar.make<Gantt, State>({
    keyword: "gantt",
    init: () => ({ tasks: [], sections: [], ids: [], spans: [], counted: 0, named: new Set() }),
    header: R.header("gantt"),
    patterns: [...R.titles<State>(), setting, flag, section, click, taskLine],
    finish,
    readFront,
    writeFront: (m) => R.plainFront(m, m.compact === true ? { displayMode: "compact" } : undefined),
    write
  }))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Type, grammar)
