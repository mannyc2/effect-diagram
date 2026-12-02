/**
 * State diagram, part 4 of 4: the Mermaid grammar and codec.
 *
 * Lines: `stateDiagram` (or `stateDiagram-v2`), `direction`, `state` (a label with `"..." as`, a kind with
 * `<<choice>>`, `<<fork>>` or `<<join>>`, or a composite's `{`, its regions split by `--`), transitions (`a --> b :
 * label`, `[*]` the start or end of the composite they are written in), `a : description`, `note left of` and
 * `right of` (one line, or to `end note`), `note "..." as n`, `classDef`, `class`, `:::`, `style`, `click ... href`,
 * `accTitle` and `accDescr`; `%%` ends a line. A state belongs to the last composite whose lines name it; a start or
 * end is that composite's `<id>_start` or `<id>_end` (`root_start` outside any), and a region `divider-id-<n>`,
 * numbered as Mermaid numbers them. A composite reads top to bottom unless its lines say otherwise, as Mermaid draws
 * it, and keeps a direction (a `Group` layout rule) only where it differs from the way what holds it reads. `class`
 * and `click` lines change states other lines name. `hide empty description` and `scale` are reported `lossy`.
 *
 * The read is linear in the text: each line updates maps, and the model is put together once, at the end.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as R from "../../internal/reader.ts"
import type * as Layout from "../../Layout.ts"
import type * as Look from "../../Look.ts"
import * as Mermaid from "../../Mermaid.ts"
import { StateDiagram } from "./index.ts"
import type { StateDiagram as Model } from "./model.ts"

type Mut<T> = { -readonly [K in keyof T]: T[K] }
type St = Mut<Model["states"][number]>
type Note = Mut<NonNullable<Model["notes"]>[number]>
type P = Grammar.Pattern<Model>
type Row = Grammar.Row<Model>
type Cx = Grammar.Context<Model>
type Way = Layout.Direction
/** A composite's inside, or one of its regions (a trailing one, `id` empty, numbered at the end); its last `direction`. */
type Scope = { id: string; owner: string; seq: number; region?: boolean; way?: Way; start?: D; end?: D }
/** A state as read, and the scope that last named it. */
type D = St & { at?: Scope }
/** What a read keeps besides the model: states by id as named, composites' scopes as opened, `n` lines of `--`. */
class State {
  readonly states = new Map<string, D>()
  readonly moves: Array<{ from: D; to: D; label?: string }> = []
  readonly root: Scope = { id: "root", owner: "", seq: 0 }
  readonly scopes: Array<Scope> = []
  readonly notes: Array<Note> = []
  readonly rules: Array<Look.Rule> = []
  readonly later: Array<readonly [string, (st: D) => unknown]> = []
  n = 0
}
const stateOf = (cx: Cx): State => {
  const s = cx.state["s"]
  return s instanceof State ? s : Object.assign(cx.state, { s: new State() }).s
}
const isScope = (u: unknown): u is Scope => typeof u === "object" && u !== null && "seq" in u
/** The scope a line is in: the innermost block that has one (a composite's own open line is still outside it). */
const scopeOf = (cx: Cx): Scope => {
  const at = cx.blocks.findLast((b) => isScope(b.state["scope"]))?.state["scope"]
  return isScope(at) ? at : stateOf(cx).root
}
/** A scope the lines from here to the block's close (or its next `--`) are in. */
const enter = (cx: Cx, scope: Scope): void => {
  stateOf(cx).scopes.push(scope)
  Object.assign(cx.blocks.at(-1)?.state ?? {}, { scope })
}
const groupBy = <A>(list: ReadonlyArray<A>, key: (a: A) => string): Map<string, Array<A>> =>
  list.reduce((out, a) => (out.get(key(a))?.push(a) ?? out.set(key(a), [a]), out), new Map<string, Array<A>>())
const fail = (what: string): never => {
  throw new Error(`expected ${what}`)
}

const KINDS: Readonly<Record<string, St["kind"]>> = { fork: "fork", join: "join", choice: "choice" }
const MOVE = /^(\[\*\]|[^:\s{-]+)(?::::([\w-]+))?\s*-->\s*(\[\*\]|[^:\s{-]+)(?::::([\w-]+))?\s*(?::(.*))?$/
const SAID = /^(\[\*\]|[^:\s{-]+)(?::::([\w-]+))?\s*(?::(.*))?$/
const DECLARED = /^(?:"([^"]*)"\s+as\s+)?([^:\s{"]+)(?::::([\w-]+))?\s*(?:<<(\w+)>>|\[\[(\w+)\]\])?$/

/**
 * The state a line names, made where first named (its kind then) and moved into the composite whose lines name it
 * last, never into its own; `[*]` is the start, or at a transition's end the end, of the scope it is written in.
 */
const named = (cx: Cx, id: string, cls?: string, last = false, kind?: St["kind"]): D => {
  const s = stateOf(cx)
  const at = scopeOf(cx)
  const k = last ? "end" : "start"
  const st = id === "[*]" ? (at[k] ??= { id: "", kind: k }) : s.states.get(id) ?? { id, ...(kind && { kind }) }
  if (id !== "[*]") s.states.set(id, st)
  if (at.seq > 0 && at.owner !== id) st.at = at
  if (cls !== undefined) R.classify(st, cls)
  return st
}

/** A statement: a transition, `a : description`, or a state named alone. */
const statement = (text: string, cx: Cx): void => {
  const t = MOVE.exec(text)
  if (t !== null) {
    const [from, to, label] = [named(cx, t[1] ?? "", t[2]), named(cx, t[3] ?? "", t[4], true), t[5]?.trim()]
    stateOf(cx).moves.push(label ? { from, to, label: R.clean(label) } : { from, to })
    return
  }
  const d = SAID.exec(text) ?? fail(`a transition or a state, found "${text.slice(0, 32)}"`)
  const st = named(cx, d[1] ?? "", d[2])
  if (d[3]?.trim()) describe(st, d[3])
}
/** The first thing lines say of a state is its label, the rest its details. */
const describe = (st: St, text: string): void => {
  if (st.label === undefined) st.label = R.clean(text)
  else st.details = [...(st.details ?? []), R.clean(text)]
}

/** `state "label" as id`, `state id <<fork>>`: the state it declares. */
const declare = (text: string, cx: Cx): D => {
  const d = DECLARED.exec(text.trim()) ?? fail(`a state, found "${text.trim().slice(0, 24)}"`)
  const st = named(cx, d[2] ?? "", d[3], false, KINDS[(d[4] ?? d[5] ?? "").toLowerCase()])
  if (d[1] !== undefined) describe(st, d[1])
  return st
}

/** A `class` or `click` line's change, made at the end to the state it names if other lines name it. */
const later = (cx: Cx, id: string, change: (st: D) => unknown) => stateOf(cx).later.push([id, change])

const header: P = {
  pattern: "{kw}",
  slots: { kw: { _tag: "Word", of: ["stateDiagram-v2", "stateDiagram"] } },
  read: (m) => m
}
const direction: P = {
  pattern: "direction {d:Word}",
  slots: { d: { _tag: "Word", of: ["TB", "TD", "BT", "LR", "RL"] } },
  read: (m, v, cx) => ((scopeOf(cx).way = R.DIRECTIONS[String(v["d"])] ?? "TB"), m)
}
const stateLine = /*#__PURE__*/ R.rest<Model>("state", (m, t, cx) => (declare(t, cx), m))
const SIDE = { side: { _tag: "Word", of: ["left", "right"] } } as const
const noteOf = (cx: Cx, side: unknown, id: unknown, text: string): Note => {
  const { notes } = stateOf(cx)
  const at = side === "left" ? "left" : "right"
  const n: Note = { id: `note${notes.length}`, text, for: named(cx, String(id)).id, side: at }
  notes.push(n)
  return n
}
/** `note left of a : text` on one line, or a note on no state, `note "text" as n`. */
const note = /*#__PURE__*/ R.rest<Model>("note", (m, t, cx) => {
  const [, side, id, text = ""] = /^(left|right)\s+of\s+(\S+?)\s*:(.*)$/.exec(t.trim()) ?? []
  if (side !== undefined) noteOf(cx, side, id, R.clean(text))
  else {
    const [, label = "", as = ""] = /^(".*"|\S+)\s+as\s+(\S+)$/.exec(t.trim()) ?? fail(`a note, found "${t.trim()}"`)
    stateOf(cx).notes.push({ id: as, text: R.clean(label) })
  }
  return m
})
const isNote = (u: unknown): u is Note => typeof u === "object" && u !== null && "text" in u
const noteLine: P = {
  pattern: "{t:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const n = cx.blocks.at(-1)?.state["note"]
    if (isNote(n)) n.text = [n.text, String(v["t"]).trim()].filter(Boolean).join("\n")
    return m
  }
}
/** `note right of a` up to `end note`. */
const noteBlock: Grammar.Block<Model> = {
  open: {
    pattern: "note {side:Word} of {id:Id}",
    slots: SIDE,
    read: (m, v, cx) => (Object.assign(cx.blocks.at(-1)?.state ?? {}, { note: noteOf(cx, v["side"], v["id"], "") }), m)
  },
  close: "end note",
  dividers: [noteLine]
}
/** `--` in a composite: what came since its open or the last `--` is a region; what follows, one more. */
const divider: P = {
  pattern: "--",
  slots: {},
  read: (m, _, cx) => {
    const scope = Object.assign(scopeOf(cx), { region: true, id: `divider-id-${++stateOf(cx).n}` })
    enter(cx, { id: "", owner: scope.owner, seq: scope.seq, region: true })
    return m
  }
}
/** `state a {` or `state "label" as a {`: a composite, its lines inside. */
const struct: Grammar.Block<Model> = {
  open: {
    pattern: "state {rest:Rest}{",
    slots: {},
    read: (m, v, cx) => {
      const { id } = declare(String(v["rest"]), cx)
      enter(cx, { id, owner: id, seq: stateOf(cx).scopes.length + 1 })
      return m
    }
  },
  close: "}",
  dividers: [divider]
}
const link = /*#__PURE__*/ R.rest<Model>("click", (m, t, cx) => {
  const [, id = "", url] = /^(\S+)\s+(?:href\s+)?("[^"]*")?/.exec(t.trim()) ?? []
  if (url === undefined) R.lossy(cx, `the click on ${id} calls a function`)
  else later(cx, id, (st) => Object.assign(st, { link: R.clean(url) }))
  if (url !== undefined && t.trim().split(url)[1]?.trim()) R.lossy(cx, `the click's tooltip or target is not kept`)
  return m
})
const style = /*#__PURE__*/ R.rest<Model>("style", (m, t, cx) => {
  const [ids = "", ...css] = t.trim().split(/\s+/)
  const set = R.styleOf(css.join(" "), cx)
  for (const id of ids.split(",")) stateOf(cx).rules.push({ when: { ids: [`states/${id.trim()}`] }, set })
  return m
})
const classDef = /*#__PURE__*/ R.rest<Model>("classDef", (m, t, cx) => {
  stateOf(cx).rules.push(...R.classDefs(t, "states", cx))
  return m
})
const classLine = /*#__PURE__*/ R.rest<Model>("class", (m, t, cx) => {
  const [, ids = "", name = ""] = /^(.*?)\s+(\S+)$/.exec(t.trim()) ?? []
  for (const id of ids.split(",")) later(cx, id.trim(), (st) => R.classify(st, name))
  return m
})
const ignored = (word: string) => R.rest<Model>(word, (m, t, cx) => (R.lossy(cx, `"${word} ${t}" is not kept`), m))
const stmt: P = { pattern: "{s:Rest}", slots: {}, read: (m, v, cx) => (statement(String(v["s"]), cx), m) }

/** States in tree order: each scope's states as named, a composite followed by what it holds, starts and ends last. */
const treeOrder = (all: ReadonlyArray<St>): Array<St> => {
  const kids = groupBy(all, (st) => st.parent ?? "")
  const point = (st: St) => Number(st.kind === "start" || st.kind === "end")
  const out: Array<St> = []
  const walk = (p: string): void => {
    for (const st of (kids.get(p) ?? []).sort((a, b) => point(a) - point(b))) {
      out.push(st)
      walk(st.id)
    }
  }
  walk("")
  return out.length === all.length ? out : [...all]
}

/**
 * Where a transition is written: in the scope of its start or end, else in its two states' shared parent, else at
 * the top (the empty string). The writer writes it there, so a read gives each state the parent it had.
 */
const scopeIds = (states: ReadonlyArray<St>) => {
  const byId = new Map(states.map((st) => [st.id, st]))
  const point = (id: string) => byId.get(id)?.kind === "start" || byId.get(id)?.kind === "end"
  const parent = (id: string) => byId.get(id)?.parent ?? ""
  return (from: string, to: string): string =>
    point(from) ? parent(from) : point(to) ? parent(to) : parent(from) === parent(to) ? parent(from) : ""
}

/**
 * The model, put together once: trailing regions numbered after every `--`, in the order their composites open (an
 * empty one dropped); a start or end named by its scope; states in tree order; transitions grouped by where they are
 * written; a direction for each composite or region that reads another way than what holds it.
 */
const finish = (m: Model, cx: Cx): Model => {
  const s = stateOf(cx)
  for (const [id, change] of s.later) {
    const st = s.states.get(id)
    if (st !== undefined) change(st)
  }
  const named = [...s.states.values()]
  const ends = [s.root, ...s.scopes].flatMap((sc) => [sc.start ?? [], sc.end ?? []].flat())
  const used = new Set([...named, ...ends].map((st) => st.at))
  const scopes = s.scopes.filter((sc) => sc.id !== "" || used.has(sc))
  let n = s.n
  for (const sc of scopes.filter((x) => x.id === "").sort((a, b) => a.seq - b.seq)) sc.id = `divider-id-${++n}`
  const regions = scopes.filter((x) => x.region).map((x): D => ({ id: x.id, kind: "region", parent: x.owner }))
  for (const p of ends) p.id = `${p.at?.id ?? "root"}_${p.kind}`
  const states = treeOrder([...named, ...regions, ...ends].map(({ at, ...st }) => (at ? { ...st, parent: at.id } : st)))
  const where = scopeIds(states)
  const rank = new Map(states.map((st, i) => [st.id, i]))
  const transitions = s.moves.map((t, i) => ({ t, i, at: rank.get(where(t.from.id, t.to.id)) ?? -1 }))
    .sort((a, b) => a.at - b.at || a.i - b.i)
    .map(({ t: { from, to, ...label } }) => ({ from: from.id, to: to.id, ...label }))
  const top = s.root.way
  const ways = new Map<string, Way>()
  for (const sc of scopes) {
    const at = s.states.get(sc.owner)?.at
    const own = sc.region ? "TB" : sc.way ?? "TB"
    if (own !== (at ? at.way ?? "TB" : top ?? "TB")) ways.set(sc.owner, own)
    if (sc.region && sc.way !== undefined && sc.way !== "TB") ways.set(sc.id, sc.way)
  }
  const dirs = [...ways].sort(([a], [b]) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0))
    .map(([group, direction]): Layout.Rule => ({ _tag: "Group", group, direction }))
  const layout = { ...(top === undefined ? {} : { direction: top }), ...(dirs.length === 0 ? {} : { rules: dirs }) }
  return {
    ...(m.title === undefined ? {} : { title: m.title }),
    ...(m.description === undefined ? {} : { description: m.description }),
    ...(Object.keys(layout).length === 0 ? {} : { layout }),
    ...(s.rules.length === 0 ? {} : { look: { rules: s.rules } }),
    states,
    transitions,
    ...(s.notes.length === 0 ? {} : { notes: s.notes })
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------------------------

const rows = (m: Model, report: Grammar.Report): Array<Row> => {
  const said = (message: string) => report({ code: "lossy", severity: "info", at: "", message })
  const say = (s: string): Row => ({ pattern: stmt, values: { s } })
  const byId = new Map(m.states.map((st) => [st.id, st]))
  const kids = groupBy(m.states, (st) => (st.parent !== undefined && byId.has(st.parent) ? st.parent : ""))
  const where = scopeIds(m.states)
  const moves = groupBy(m.transitions, (t) => where(t.from, t.to))
  const dirs = new Map((m.layout?.rules ?? []).flatMap((r) => (r._tag === "Group" ? [[r.group, r.direction]] : [])))
  const text = (t: string) => t.replace(/\n/g, "<br>")
  const end = (id: string, scope: string, last: boolean) => {
    const st = byId.get(id)
    if (st?.kind !== (last ? "end" : "start")) return id
    if (id !== `${scope || "root"}_${st.kind}`) said(`the ${st.kind} ${id} is written as [*] in ${scope || "the top"}`)
    return "[*]"
  }
  /** A scope's lines: the way it reads where Mermaid would not take it, its states, then its transitions. */
  const inside = (scope: string, way: Way): Array<Row> => {
    const d = scope === "" ? m.layout?.direction : way === "TB" ? undefined : way
    const out: Array<Row> = d === undefined ? [] : [{ pattern: direction, values: { d } }]
    for (const st of kids.get(scope) ?? []) {
      if (st.kind === "start" || st.kind === "end" || st.kind === "region") continue
      const held = kids.get(st.id) ?? []
      if (held.length === 0) {
        out.push(say(`state ${st.id}${st.kind === undefined ? "" : ` <<${st.kind}>>`}`))
        for (const t of [st.label ?? [], ...(st.details ?? [])].flat()) out.push(say(`${st.id} : ${text(t)}`))
        continue
      }
      const own = dirs.get(st.id) ?? way
      const regions = held.filter((x) => x.kind === "region")
      const parts = (regions.length === 0 ? [st] : regions).map((r) => inside(r.id, dirs.get(r.id) ?? own))
      const cut: Row = { pattern: divider, values: {} }
      // A lone region is a composite whose last line is `--`.
      const body = parts.flatMap((p, i) => (i === 0 ? p : [cut, ...p])).concat(regions.length === 1 ? [cut] : [])
      if (st.details !== undefined) said(`the composite ${st.id}'s details are not kept`)
      const head = st.label === undefined ? st.id : `${R.quote(st.label)} as ${st.id}`
      out.push({ pattern: struct.open, values: { rest: `${head} ` }, children: body })
    }
    for (const t of moves.get(scope) ?? []) {
      const label = t.label === undefined ? "" : ` : ${text(t.label)}`
      out.push(say(`${end(t.from, scope, false)} --> ${end(t.to, scope, true)}${label}`))
    }
    return out
  }
  const body: Array<Row> = []
  if (m.description !== undefined && !m.description.includes("\n")) body.push(say(`accDescr: ${m.description}`))
  body.push(...inside("", m.layout?.direction ?? "TB"))
  for (const [i, n] of (m.notes ?? []).entries()) {
    if (n.for === undefined) body.push(say(`note ${R.quote(n.text)} as ${n.id}`))
    else if (n.text.includes("\n")) {
      if (n.id !== `note${i}`) said(`the note ${n.id} is renumbered note${i}`)
      const lines = n.text.split("\n").map((t): Row => ({ pattern: noteLine, values: { t } }))
      body.push({ pattern: noteBlock.open, values: { side: n.side ?? "right", id: n.for }, children: lines })
    } else body.push(say(`note ${n.side ?? "right"} of ${n.for} : ${n.text}`))
  }
  for (const st of m.states) {
    if (st.link !== undefined) body.push(say(`click ${st.id} href ${R.quote(st.link)}`))
    for (const name of st.class?.split(" ") ?? []) body.push(say(`class ${st.id} ${name}`))
  }
  for (const l of R.carry(m.look, (r) => R.ruleLine(r, "states", (id) => byId.has(id))).lines) body.push(say(l))
  return [{ pattern: header, values: { kw: "stateDiagram-v2" }, children: body }]
}
const hide = /*#__PURE__*/ ignored("hide")
const scale = /*#__PURE__*/ ignored("scale")
const title = /*#__PURE__*/ R.accTitle<Model>()
const descr = /*#__PURE__*/ R.accDescr<Model>()

/** The state diagram grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "stateDiagram",
  aliases: ["stateDiagram-v2"],
  empty: () => ({ states: [], transitions: [] }),
  patterns: [header, direction, classDef, classLine, style, link, note, stateLine, hide, scale, title, descr, stmt],
  blocks: [struct, noteBlock],
  lines: (text) => R.braced(text.replace(/%%(?!\{)[^\n]*/g, "")),
  finish,
  writeFront: (m) => {
    const { direction: _, rules = [], ...layout } = m.layout ?? {}
    const held = new Set(m.states.map((st) => st.id))
    const front = rules.filter((r) => r._tag !== "Group" || r.direction === undefined || !held.has(r.group))
    const rest = front.length === 0 ? layout : { ...layout, rules: front }
    return {
      ...(m.title === undefined ? {} : { title: m.title }),
      ...(m.description?.includes("\n") === true ? { description: m.description } : {}),
      layout: Object.keys(rest).length === 0 ? undefined : rest,
      look: R.carry(m.look, (r) => R.ruleLine(r, "states", (id) => held.has(id))).look
    }
  },
  rows
})

export const mermaid = /*#__PURE__*/ Mermaid.make(StateDiagram, grammar)
