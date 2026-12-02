/**
 * State diagram, part 4 of 4: the Mermaid grammar and codec.
 *
 * Lines: `stateDiagram` (or `stateDiagram-v2`), `direction`, `state` (a label with `"..." as`, a kind with
 * `<<choice>>`, `<<fork>>` or `<<join>>`, or a composite's `{`, its regions split by `--`), transitions (`a --> b :
 * label`, `[*]` the start or end of the composite they are written in), `a : description`, `note left of` and
 * `right of` (one line, or to `end note`), `note "..." as n`, `classDef`, `class`, `:::`, `style`, `click ... href`,
 * `accTitle` and `accDescr`. A state belongs to the last composite whose lines name it; a start or end is that
 * composite's `<id>_start` or `<id>_end` (`root_start` outside any), and a region `divider-id-<n>`, numbered as
 * Mermaid numbers them. `hide empty description` and `scale` are reported `lossy`.
 *
 * The read is linear in the text: each line updates maps, and the model is put together once, at the end.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import {
  accDescr,
  accTitle,
  braced,
  carry,
  classDefs,
  classify,
  clean,
  DIRECTIONS,
  lossy,
  quote,
  rest,
  ruleLine,
  styleOf
} from "../../internal/reader.ts"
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

/** A composite's inside, or one of its regions; a trailing region gets its number at the end. */
interface Scope {
  id: string | undefined
  readonly owner: string | undefined
  readonly seq: number
  region: boolean
  start?: St
  end?: St
}
interface Move {
  readonly from: St
  readonly to: St
  readonly label: string | undefined
}
/** What a read keeps besides the model: states by id in the order named, and what each line added. */
interface State {
  readonly states: Map<string, St>
  readonly scope: Map<St, Scope>
  readonly said: Map<St, Array<string>>
  readonly points: Array<St>
  readonly moves: Array<Move>
  readonly scopes: Array<Scope>
  readonly notes: Array<Note>
  readonly rules: Array<Look.Rule>
  readonly dirs: Array<Layout.Rule>
  readonly root: Scope
  layout?: Layout.Settings
  dividers: number
}
const isState = (u: unknown): u is State => typeof u === "object" && u !== null && "said" in u
const stateOf = (cx: Cx): State => {
  const s = cx.state["s"]
  if (isState(s)) return s
  const root: Scope = { id: "root", owner: undefined, seq: 0, region: false }
  const fresh: State = {
    states: new Map(),
    scope: new Map(),
    said: new Map(),
    points: [],
    moves: [],
    scopes: [],
    notes: [],
    rules: [],
    dirs: [],
    root,
    dividers: 0
  }
  cx.state["s"] = fresh
  return fresh
}
const isScope = (u: unknown): u is Scope => typeof u === "object" && u !== null && "seq" in u
const scopeOf = (cx: Cx, s: State): Scope => {
  const at = cx.blocks.findLast((b) => b.block === struct)?.state["scope"]
  return isScope(at) ? at : s.root
}

const KINDS: Readonly<Record<string, St["kind"]>> = { fork: "fork", join: "join", choice: "choice" }
const END = /^(\[\*\]|[^:\s{-]+)(?::::([\w-]+))?$/
const MOVE = /^(\[\*\]|[^:\s{-]+(?::::[\w-]+)?)\s*-->\s*(\[\*\]|[^:\s{-]+(?::::[\w-]+)?)\s*(?::(.*))?$/
const DESCRIBED = /^([^:\s{-]+)(?::::([\w-]+))?\s*(?::(.*))?$/
const DECLARED = /^(?:"([^"]*)"\s+as\s+)?([^:\s{"]+)(?::::([\w-]+))?\s*(?:<<(\w+)>>|\[\[(\w+)\]\])?$/

const fail = (what: string): never => {
  throw new Error(`expected ${what}`)
}

/** The state an id names, made where first named; inside a composite's lines it moves there. */
const named = (s: State, id: string, cx: Cx, kind?: St["kind"]): St => {
  let st = s.states.get(id)
  if (st === undefined) s.states.set(id, st = kind === undefined ? { id } : { id, kind })
  const scope = scopeOf(cx, s)
  if (scope !== s.root) s.scope.set(st, scope)
  return st
}

/** A transition's end: `[*]` is the start (or the end) of the scope it is written in. */
const endOf = (s: State, raw: string, last: boolean, cx: Cx): St => {
  const [, id = "", cls] = END.exec(raw) ?? fail(`a state, found "${raw}"`)
  let st: St
  if (id !== "[*]") st = named(s, id, cx)
  else {
    const scope = scopeOf(cx, s)
    const kind = last ? "end" : "start"
    st = scope[kind] ?? { id: "", kind }
    if (scope[kind] === undefined) {
      scope[kind] = st
      s.points.push(st)
      if (scope !== s.root) s.scope.set(st, scope)
    }
  }
  if (cls !== undefined) classify(st, cls)
  return st
}

const describe = (s: State, st: St, text: string) => {
  const list = s.said.get(st) ?? []
  if (list.length === 0) s.said.set(st, list)
  list.push(clean(text))
}

/** A statement: a transition, `a : description`, or a state named alone. */
const statement = (text: string, cx: Cx): void => {
  const s = stateOf(cx)
  const t = MOVE.exec(text)
  if (t !== null) {
    const [, from = "", to = "", label] = t
    const l = label?.trim()
    s.moves.push({ from: endOf(s, from, false, cx), to: endOf(s, to, true, cx), label: l ? clean(l) : undefined })
    return
  }
  const d = DESCRIBED.exec(text) ?? fail(`a transition or a state, found "${text.slice(0, 32)}"`)
  const st = named(s, d[1] ?? "", cx)
  if (d[2] !== undefined) classify(st, d[2])
  if (d[3] !== undefined && d[3].trim() !== "") describe(s, st, d[3])
}

/** `state "label" as id`, `state id <<fork>>`: the state it declares. */
const declare = (text: string, cx: Cx): St => {
  const s = stateOf(cx)
  const d = DECLARED.exec(text.trim()) ?? fail(`a state, found "${text.trim().slice(0, 24)}"`)
  const st = named(s, d[2] ?? "", cx, KINDS[(d[4] ?? d[5] ?? "").toLowerCase()])
  if (d[1] !== undefined) describe(s, st, d[1])
  if (d[3] !== undefined) classify(st, d[3])
  return st
}

const header: P = {
  pattern: "{kw}",
  slots: { kw: { _tag: "Word", of: ["stateDiagram-v2", "stateDiagram"] } },
  read: (m) => m
}
const direction: P = {
  pattern: "direction {d:Word}",
  slots: { d: { _tag: "Word", of: ["TB", "TD", "BT", "LR", "RL"] } },
  read: (m, v, cx) => {
    const s = stateOf(cx)
    const to = DIRECTIONS[String(v["d"])] ?? "TB"
    const owner = scopeOf(cx, s).owner
    if (owner !== undefined) s.dirs.push({ _tag: "Group", group: owner, direction: to })
    else s.layout = { ...s.layout, direction: to }
    return m
  }
}
const stateLine = /*#__PURE__*/ rest<Model>("state", (m, t, cx) => (declare(t, cx), m))
const NOTE_SLOTS = { side: { _tag: "Word", of: ["left", "right"] } } as const
const noteOf = (s: State, side: unknown, id: unknown, cx: Cx, text: string): Note => {
  const n: Note = {
    id: `note${s.notes.length}`,
    text,
    for: named(s, String(id), cx).id,
    side: side === "left" ? "left" : "right"
  }
  s.notes.push(n)
  return n
}
const note: P = {
  pattern: "note {side:Word} of {id:Id} : {t:Rest}",
  slots: NOTE_SLOTS,
  read: (m, v, cx) => (noteOf(stateOf(cx), v["side"], v["id"], cx, clean(String(v["t"]))), m)
}
const floating: P = {
  pattern: "note {t:Label} as {id:Id}",
  slots: {},
  read: (m, v, cx) => (stateOf(cx).notes.push({ id: String(v["id"]), text: clean(String(v["t"])) }), m)
}
const isNote = (u: unknown): u is Note => typeof u === "object" && u !== null && "text" in u
const noteLine: P = {
  pattern: "{t:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const n = cx.blocks.at(-1)?.state["note"]
    if (isNote(n)) n.text = n.text === "" ? String(v["t"]).trim() : `${n.text}\n${String(v["t"]).trim()}`
    return m
  }
}
/** `note right of a` up to `end note`. */
const noteBlock: Grammar.Block<Model> = {
  open: {
    pattern: "note {side:Word} of {id:Id}",
    slots: NOTE_SLOTS,
    read: (m, v, cx) => {
      const n = noteOf(stateOf(cx), v["side"], v["id"], cx, "")
      Object.assign(cx.blocks.at(-1)?.state ?? {}, { note: n })
      return m
    }
  },
  close: "end note",
  dividers: [noteLine]
}
/** `--` in a composite: what came since its open or the last `--` is a region. */
const divider: P = {
  pattern: "--",
  slots: {},
  read: (m, _, cx) => {
    const s = stateOf(cx)
    const scope = scopeOf(cx, s)
    Object.assign(scope, { region: true, id: `divider-id-${++s.dividers}` })
    const next: Scope = { id: undefined, owner: scope.owner, seq: scope.seq, region: true }
    s.scopes.push(next)
    Object.assign(cx.blocks.at(-1)?.state ?? {}, { scope: next })
    return m
  }
}
/** `state a {` or `state "label" as a {`: a composite, its lines inside. */
const struct: Grammar.Block<Model> = {
  open: {
    pattern: "state {rest:Rest}{",
    slots: {},
    read: (m, v, cx) => {
      const s = stateOf(cx)
      const st = declare(String(v["rest"]), cx)
      const scope: Scope = { id: st.id, owner: st.id, seq: s.scopes.length + 1, region: false }
      s.scopes.push(scope)
      Object.assign(cx.blocks.at(-1)?.state ?? {}, { scope })
      return m
    }
  },
  close: "}",
  dividers: [divider]
}
const link = /*#__PURE__*/ rest<Model>("click", (m, t, cx) => {
  const [, id = "", url] = /^(\S+)\s+(?:href\s+)?("[^"]*")?/.exec(t.trim()) ?? []
  if (url === undefined) lossy(cx, `the click on ${id} calls a function`)
  else named(stateOf(cx), id, cx).link = clean(url)
  if (url !== undefined && t.trim().split(url)[1]?.trim()) lossy(cx, `the click's tooltip or target is not kept`)
  return m
})
const style = /*#__PURE__*/ rest<Model>("style", (m, t, cx) => {
  const [ids = "", ...css] = t.trim().split(/\s+/)
  const set = styleOf(css.join(" "), cx)
  for (const id of ids.split(",")) stateOf(cx).rules.push({ when: { ids: [`states/${id.trim()}`] }, set })
  return m
})
const classDef = /*#__PURE__*/ rest<Model>(
  "classDef",
  (m, t, cx) => (stateOf(cx).rules.push(...classDefs(t, "states", cx)), m)
)
const classLine = /*#__PURE__*/ rest<Model>("class", (m, t, cx) => {
  const [, ids = "", name = ""] = /^(.*?)\s+(\S+)$/.exec(t.trim()) ?? []
  for (const id of ids.split(",")) classify(named(stateOf(cx), id.trim(), cx), name)
  return m
})
const ignored = (word: string) => rest<Model>(word, (m, t, cx) => (lossy(cx, `"${word} ${t}" is not kept`), m))
const stmt: P = { pattern: "{s:Rest}", slots: {}, read: (m, v, cx) => (statement(String(v["s"]), cx), m) }

/**
 * The model, put together once: trailing regions numbered after every `--`, in the order their composites open; a
 * start or end named by its scope; states in tree order, each scope's own after its composites, its start and end
 * last; transitions grouped by where they are written.
 */
const finish = (m: Model, cx: Cx): Model => {
  const s = stateOf(cx)
  let n = s.dividers
  for (const sc of s.scopes) if (sc.id === undefined) sc.id = `divider-id-${++n}`
  const regions = s.scopes.filter((sc) => sc.region).map((sc): St => ({ id: sc.id ?? "", kind: "region" }))
  for (const [i, r] of regions.entries()) {
    const sc = s.scopes.filter((x) => x.region)[i]
    if (sc?.owner !== undefined) r.parent = sc.owner
  }
  for (const st of s.points) st.id = `${s.scope.get(st)?.id ?? "root"}_${st.kind}`
  const all = [...s.states.values(), ...regions, ...s.points]
  for (const st of all) {
    const p = s.scope.get(st)?.id
    if (p !== undefined && p !== st.id) st.parent = p
    const [label, ...details] = s.said.get(st) ?? []
    if (label !== undefined) st.label = label
    if (details.length > 0) st.details = details
  }
  const states = treeOrder(all)
  const where = scopeIds(states)
  const rank = new Map(states.map((st, i) => [st.id, i]))
  const transitions = s.moves.map((t, i) => ({ t, i, at: where(t.from, t.to) }))
    .sort((a, b) => (rank.get(a.at) ?? -1) - (rank.get(b.at) ?? -1) || a.i - b.i)
    .map((
      { t }
    ) => (t.label === undefined ? { from: t.from.id, to: t.to.id } : { from: t.from.id, to: t.to.id, label: t.label }))
  const layout = s.dirs.length === 0 ? s.layout : { ...s.layout, rules: s.dirs }
  return {
    ...(m.title === undefined ? {} : { title: m.title }),
    ...(m.description === undefined ? {} : { description: m.description }),
    ...(layout === undefined ? {} : { layout }),
    ...(s.rules.length === 0 ? {} : { look: { rules: s.rules } }),
    states,
    transitions,
    ...(s.notes.length === 0 ? {} : { notes: s.notes })
  }
}

/** States in tree order: each scope's states as named, a composite followed by what it holds, starts and ends last. */
const treeOrder = <S extends Model["states"][number]>(all: ReadonlyArray<S>): Array<S> => {
  const kids = new Map<string | undefined, Array<S>>()
  const ids = new Set(all.map((st) => st.id))
  for (const st of all) {
    const p = st.parent !== undefined && ids.has(st.parent) ? st.parent : undefined
    const list = kids.get(p) ?? []
    if (list.length === 0) kids.set(p, list)
    list.push(st)
  }
  const out: Array<S> = []
  const walk = (p: string | undefined) => {
    const list = kids.get(p) ?? []
    const point = (st: S) => st.kind === "start" || st.kind === "end"
    for (const st of [...list.filter((x) => !point(x)), ...list.filter(point)]) {
      out.push(st)
      if (out.length <= all.length) walk(st.id)
    }
  }
  walk(undefined)
  return out.length === all.length ? out : [...all]
}

/**
 * Where a transition is written: in the scope of its start or end, else in its two states' shared parent, else at
 * the top (the empty string). The writer writes it there, so a read gives each state the parent it had.
 */
const scopeIds = (states: ReadonlyArray<Model["states"][number]>) => {
  const parent = new Map(states.map((st) => [st.id, st.parent]))
  const kind = new Map(states.map((st) => [st.id, st.kind]))
  const point = (id: string) => kind.get(id) === "start" || kind.get(id) === "end"
  return (from: { readonly id: string }, to: { readonly id: string }): string =>
    point(from.id)
      ? parent.get(from.id) ?? ""
      : point(to.id)
      ? parent.get(to.id) ?? ""
      : parent.get(from.id) === parent.get(to.id)
      ? parent.get(from.id) ?? ""
      : ""
}

// ---------------------------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------------------------

const rows = (m: Model, report: Grammar.Report): Array<Row> => {
  const said = (message: string) => report({ code: "lossy", severity: "info", at: "", message })
  const say = (s: string): Row => ({ pattern: stmt, values: { s } })
  const ids = new Set(m.states.map((st) => st.id))
  const styles = carry(m.look, (r) => ruleLine(r, "states", (id) => ids.has(id)))
  const kids = new Map<string, Array<Model["states"][number]>>()
  for (const st of m.states) {
    const p = st.parent !== undefined && ids.has(st.parent) ? st.parent : ""
    kids.set(p, [...(kids.get(p) ?? []), st])
  }
  const where = scopeIds(m.states)
  const moves = new Map<string, Array<Model["transitions"][number]>>()
  for (const t of m.transitions) {
    const at = where({ id: t.from }, { id: t.to })
    moves.set(at, [...(moves.get(at) ?? []), t])
  }
  const dirs = new Map((m.layout?.rules ?? []).flatMap((r) => (r._tag === "Group" ? [[r.group, r.direction]] : [])))
  const text = (t: string) => t.replace(/\n/g, "<br>")
  const end = (id: string, scope: string, last: boolean) => {
    const st = m.states.find((x) => x.id === id)
    if (st?.kind !== (last ? "end" : "start")) return id
    if (id !== `${scope || "root"}_${st.kind}`) said(`the ${st.kind} ${id} is written as [*] in ${scope || "the top"}`)
    return "[*]"
  }
  const inside = (scope: string): Array<Row> => {
    const out: Array<Row> = []
    for (const st of kids.get(scope) ?? []) {
      if (st.kind === "start" || st.kind === "end" || st.kind === "region") continue
      const held = kids.get(st.id) ?? []
      const kind = st.kind === undefined ? "" : ` <<${st.kind}>>`
      if (held.length > 0) {
        const regions = held.filter((x) => x.kind === "region")
        const dir = dirs.get(st.id)
        const body = regions.length === 0
          ? inside(st.id)
          : regions.flatMap((r, i) => [...(i === 0 ? [] : [{ pattern: divider, values: {} }]), ...inside(r.id)])
        const head = st.label === undefined ? st.id : `${quote(st.label)} as ${st.id}`
        if (st.details !== undefined) said(`the composite ${st.id}'s details are not kept`)
        out.push({
          pattern: struct.open,
          values: { rest: `${head} ` },
          children: [...(dir === undefined ? [] : [{ pattern: direction, values: { d: dir } }]), ...body]
        })
        continue
      }
      out.push({ pattern: stateLine, values: { rest: `${st.id}${kind}` } })
      for (const d of [st.label ?? [], ...(st.details ?? [])].flat()) out.push(say(`${st.id} : ${text(d)}`))
    }
    for (const t of moves.get(scope) ?? []) {
      const label = t.label === undefined ? "" : ` : ${text(t.label)}`
      out.push(say(`${end(t.from, scope, false)} --> ${end(t.to, scope, true)}${label}`))
    }
    return out
  }
  const body: Array<Row> = []
  if (m.description !== undefined && !m.description.includes("\n")) {
    body.push({ pattern: describeLine, values: { t: `: ${m.description}` } })
  }
  if (m.layout?.direction !== undefined) body.push({ pattern: direction, values: { d: m.layout.direction } })
  body.push(...inside(""))
  for (const [i, n] of (m.notes ?? []).entries()) {
    if (n.for === undefined) body.push({ pattern: floating, values: { t: quote(n.text), id: n.id } })
    else if (n.text.includes("\n")) {
      if (n.id !== `note${i}`) said(`the note ${n.id} is renumbered note${i}`)
      const lines = n.text.split("\n").map((t): Row => ({ pattern: noteLine, values: { t } }))
      body.push({ pattern: noteBlock.open, values: { side: n.side ?? "right", id: n.for }, children: lines })
    } else body.push({ pattern: note, values: { side: n.side ?? "right", id: n.for, t: n.text } })
  }
  for (const st of m.states) {
    if (st.link !== undefined) body.push({ pattern: link, values: { rest: `${st.id} href ${quote(st.link)}` } })
    for (const name of st.class?.split(" ") ?? []) {
      body.push({ pattern: classLine, values: { rest: `${st.id} ${name}` } })
    }
  }
  for (const l of styles.lines) body.push(say(l))
  return [{ pattern: header, values: { kw: "stateDiagram-v2" }, children: body }]
}
const describeLine: P = /*#__PURE__*/ accDescr<Model>()

/** The state diagram grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "stateDiagram",
  aliases: ["stateDiagram-v2"],
  empty: () => ({ states: [], transitions: [] }),
  patterns: [
    header,
    direction,
    classDef,
    classLine,
    style,
    link,
    note,
    floating,
    stateLine,
    /*#__PURE__*/ ignored("hide"),
    /*#__PURE__*/ ignored("scale"),
    /*#__PURE__*/ accTitle<Model>(),
    describeLine,
    stmt
  ],
  blocks: [struct, noteBlock],
  lines: braced,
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
      look: carry(m.look, (r) => ruleLine(r, "states", (id) => held.has(id))).look
    }
  },
  rows
})

export const mermaid = /*#__PURE__*/ Mermaid.make(StateDiagram, grammar)
