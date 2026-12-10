/**
 * State diagram, part 4 of 4: the Mermaid grammar and codec (`stateDiagram` / `stateDiagram-v2`).
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { StateDiagram } from "./index.ts"
import type { StateDiagram as Model } from "./model.ts"

type St = R.Mut<Model["states"][number]>
type Note = R.Mut<NonNullable<Model["notes"]>[number]>
type Span = Problem.Span
type Scope = {
  id: string
  owner: string
  seq: number
  region?: boolean
  way?: Layout.Direction
  start?: D
  end?: D
  span?: Span | undefined
}
type D = St & { at?: Scope; span?: Span | undefined }
type Move = { readonly from: D; readonly to: D; readonly label?: string; readonly span: Span }
const rootScope = (): Scope => ({ id: "root", owner: "", seq: 0 })
const init = () => ({
  ...R.titled(),
  n: 0,
  states: new Map<string, D>(),
  moves: R.arr<Move>(),
  root: rootScope(),
  scopes: R.arr<Scope>(),
  notes: R.arr<Note>(),
  rules: R.arr<Look.Rule>(),
  later: R.arr<readonly [string, (st: D | undefined) => unknown]>()
})
type State = ReturnType<typeof init>
type Cx = Grammar.Context<State>

const isScope = (u: unknown): u is Scope => typeof u === "object" && u !== null && "seq" in u
const isNote = (u: unknown): u is Note => typeof u === "object" && u !== null && "text" in u
/** The innermost open scope, else the top. */
const scopeOf = (s: State, cx: Cx): Scope =>
  Option.getOrElse(Array.findLast(cx.blocks, (b) => Option.liftPredicate(b.state["scope"], isScope)), () => s.root)
const enter = (s: State, cx: Cx, scope: Scope): void => {
  s.scopes.push(scope)
  Object.assign(cx.blocks.at(-1)?.state ?? {}, { scope })
}

const KINDS: Readonly<Record<string, St["kind"]>> = { fork: "fork", join: "join", choice: "choice" }
const MOVE = /^(\[\*\]|[^:\s{-]+)(?::::([\w-]+))?\s*-->\s*(\[\*\]|[^:\s{-]+)(?::::([\w-]+))?\s*(?::(.*))?$/
const SAID = /^(\[\*\]|[^:\s{-]+)(?::::([\w-]+))?\s*(?::(.*))?$/
const DECLARED = /^(?:"([^"]*)"\s+as\s+)?([^:\s{"]+)(?::::([\w-]+))?\s*(?:<<(\w+)>>|\[\[(\w+)\]\])?$/

const named = (s: State, cx: Cx, id: string, cls?: string, last = false, kind?: St["kind"]): D => {
  const [at, k] = [scopeOf(s, cx), last ? "end" as const : "start" as const]
  const st = id === "[*]"
    ? (at[k] ??= { id: "", kind: k, span: cx.span })
    : s.states.get(id) ?? { id, ...(kind && { kind }), span: cx.span }
  if (id !== "[*]") s.states.set(id, st)
  if (at.seq > 0 && at.owner !== id) st.at = at
  if (cls !== undefined) R.classify(st, cls)
  return st
}
const describe = (st: St, text: string): void => {
  if (st.label === undefined) st.label = R.clean(text)
  else st.details = [...(st.details ?? []), R.clean(text)]
}
const declare = (s: State, text: string, cx: Cx): D | undefined => {
  const d = DECLARED.exec(String.trim(text))
  if (!d) return R.expected(cx, `a state, found "${String.slice(String.trim(text), 0, 24)}"`)
  const st = named(s, cx, d[2] ?? "", d[3], false, KINDS[String.toLowerCase(d[4] ?? d[5] ?? "")])
  if (d[1] !== undefined) describe(st, d[1])
  return st
}
const noteOf = (s: State, cx: Cx, side: unknown, id: unknown, text: string): Note => {
  const n: Note = {
    id: `note${s.notes.length}`,
    text,
    for: named(s, cx, globalThis.String(id)).id,
    side: side === "left" ? "left" : "right"
  }
  cx.track("notes", s.notes.push(n) - 1)
  return n
}

const treeOrder = <T extends St>(all: ReadonlyArray<T>): Array<T> => {
  const kids = R.groupBy(all, (st) => st.parent ?? "")
  const point = (st: St) => Number(st.kind === "start" || st.kind === "end")
  const out: Array<T> = []
  const walk = (p: string): void => {
    for (const st of Array.sortWith(kids.get(p) ?? [], point, Order.Number)) {
      out.push(st)
      walk(st.id)
    }
  }
  walk("")
  return out.length === all.length ? out : [...all]
}

const scopeIds = (states: ReadonlyArray<St>) => {
  const byId = new Map(Array.map(states, (st) => [st.id, st]))
  const point = (id: string) => byId.get(id)?.kind === "start" || byId.get(id)?.kind === "end"
  const parent = (id: string) => byId.get(id)?.parent ?? ""
  return (from: string, to: string) =>
    point(from) ? parent(from) : point(to) ? parent(to) : parent(from) === parent(to) ? parent(from) : ""
}

const dirRulesOf = (s: State, scopes: ReadonlyArray<Scope>, rank: ReadonlyMap<string, number>): Array<Layout.Rule> => {
  const ways = new Map<string, Layout.Direction>()
  for (const sc of scopes) {
    const at = s.states.get(sc.owner)?.at
    const own = sc.region ? "TB" : sc.way ?? "TB"
    if (own !== (at ? at.way ?? "TB" : s.root.way ?? "TB")) ways.set(sc.owner, own)
    if (sc.region && sc.way && sc.way !== "TB") ways.set(sc.id, sc.way)
  }
  return Array.map(
    Array.sortWith(ways, ([group]) => rank.get(group) ?? 0, Order.Number),
    ([group, direction]): Layout.Rule => ({ _tag: "Group", group, direction })
  )
}

const finish = (s: State, cx: Cx): Model => {
  for (const [id, change] of s.later) change(s.states.get(id))
  const list = [...s.states.values()]
  const ends = Array.flatMap([s.root, ...s.scopes], (sc) => [sc.start ?? [], sc.end ?? []].flat())
  const used = new Set(Array.map([...list, ...ends], (st) => st.at))
  const scopes = Array.filter(s.scopes, (sc) => sc.id !== "" || used.has(sc))
  let n = s.n
  for (const sc of Array.filter(scopes, (x) => x.id === "").sort((a, b) => a.seq - b.seq)) sc.id = `divider-id-${++n}`
  const regions = Array.map(Array.filter(scopes, (x) => x.region === true), (x): D => ({
    id: x.id,
    kind: "region",
    parent: x.owner,
    span: x.span
  }))
  for (const p of ends) p.id = `${p.at?.id ?? "root"}_${p.kind}`
  const ordered = treeOrder(
    Array.map([...list, ...regions, ...ends], ({ at, ...st }) => (at ? { ...st, parent: at.id } : st))
  )
  const states: Array<St> = Array.map(ordered, ({ span: _, ...st }) => st)
  const [where, rank] = [scopeIds(states), new Map(Array.map(states, (st, i) => [st.id, i]))]
  const sorted = Array.map(s.moves, (t, i) => ({ t, i, at: rank.get(where(t.from.id, t.to.id)) ?? -1 })).sort((a, b) =>
    a.at - b.at || a.i - b.i
  )
  const transitions = Array.map(
    sorted,
    ({ t: { from, to, span: _, ...label } }) => ({ from: from.id, to: to.id, ...label })
  )
  R.flushSpans(cx, "states", ordered, (st) => st.span)
  R.flushSpans(cx, "transitions", sorted, (x) => x.t.span)
  const dirs = dirRulesOf(s, scopes, rank)
  const layout = R.defined({ direction: s.root.way, rules: dirs.length === 0 ? undefined : dirs })
  return {
    ...R.plainFront(s),
    ...(layout ? { layout } : {}),
    ...(s.rules.length === 0 ? {} : { look: { rules: s.rules } }),
    states,
    transitions,
    ...(s.notes.length === 0 ? {} : { notes: s.notes })
  }
}

const inline = (t: string) => String.replace(t, /\n/g, "<br>")

const writeNotes = (notes: ReadonlyArray<Note>, w: Grammar.Writer, said: (msg: string) => void): void => {
  Array.forEach(notes, (n, i) => {
    if (n.for === undefined) return w.line(`note ${R.quote(n.text)} as ${n.id}`)
    const side = n.side ?? "right"
    if (!String.includes(n.text, "\n")) return w.line(`note ${side} of ${n.for} : ${n.text}`)
    if (n.id !== `note${i}`) said(`the note ${n.id} is renumbered note${i}`)
    w.block(`note ${side} of ${n.for}`, () => Array.forEach(String.split(n.text, "\n"), w.line), "end note")
  })
}

const write = (m: Model, w: Grammar.Writer, report: Grammar.Report): void => {
  const said = (msg: string) => R.lossy({ report }, msg)
  const byId = new Map(Array.map(m.states, (st) => [st.id, st]))
  const kids = R.groupBy(m.states, (st) => (st.parent && byId.has(st.parent) ? st.parent : ""))
  const moves = R.groupBy(m.transitions, (t) => scopeIds(m.states)(t.from, t.to))
  const dirs = new Map(
    Array.flatMap(m.layout?.rules ?? [], (r) => (r._tag === "Group" ? [[r.group, r.direction]] : []))
  )
  const end = (id: string, scope: string, last: boolean) => {
    const st = byId.get(id)
    if (st?.kind !== (last ? "end" : "start")) return id
    if (id !== `${scope || "root"}_${st.kind}`) said(`the ${st.kind} ${id} is written as [*] in ${scope || "the top"}`)
    return "[*]"
  }
  const emitState = (st: St, way: Layout.Direction): void => {
    const held = kids.get(st.id) ?? []
    if (held.length === 0) {
      w.line(`state ${st.id}${st.kind ? ` <<${st.kind}>>` : ""}`)
      if (st.label !== undefined) w.line(`${st.id} : ${inline(st.label)}`)
      for (const d of st.details ?? []) w.line(`${st.id} : ${inline(d)}`)
      return
    }
    const [own, regions] = [dirs.get(st.id) ?? way, Array.filter(held, (x) => x.kind === "region")]
    if (st.details !== undefined) said(`the composite ${st.id}'s details are not kept`)
    const head = st.label === undefined ? st.id : `${R.quote(st.label)} as ${st.id}`
    w.block(`state ${head} {`, () => {
      Array.forEach(regions.length === 0 ? [st] : regions, (r, i) => {
        if (i > 0) w.divider("--")
        emitScope(r.id, dirs.get(r.id) ?? own)
      })
      if (regions.length === 1) w.divider("--")
    }, "}")
  }
  const emitScope = (scope: string, way: Layout.Direction): void => {
    const d = scope === "" ? m.layout?.direction : way === "TB" ? undefined : way
    if (d !== undefined) w.line(`direction ${d}`)
    for (const st of kids.get(scope) ?? []) {
      if (st.kind !== "start" && st.kind !== "end" && st.kind !== "region") emitState(st, way)
    }
    for (const t of moves.get(scope) ?? []) {
      w.line(
        `${end(t.from, scope, false)} --> ${end(t.to, scope, true)}${
          t.label === undefined ? "" : ` : ${inline(t.label)}`
        }`
      )
    }
  }
  w.block("stateDiagram-v2", () => {
    R.writeDescr(m, w)
    emitScope("", m.layout?.direction ?? "TB")
    writeNotes(m.notes ?? [], w, said)
    for (const st of m.states) {
      if (st.link !== undefined) w.line(`click ${st.id} href ${R.quote(st.link)}`)
      if (st.class !== undefined) { for (const name of String.split(st.class, " ")) w.line(`class ${st.id} ${name}`) }
    }
    for (const l of R.carry(m.look, (r) => R.ruleLine(r, "states", (id) => byId.has(id))).lines) w.line(l)
  })
}

const structBlock: Grammar.Block<State> = {
  open: {
    pattern: "state {rest:Rest}{",
    read: (s, v, cx) => {
      const st = declare(s, globalThis.String(v["rest"]), cx)
      if (st) enter(s, cx, { id: st.id, owner: st.id, seq: s.scopes.length + 1, span: cx.span })
    }
  },
  close: "}",
  dividers: [{
    pattern: "--",
    read: (s, _, cx) => {
      const scope = Object.assign(scopeOf(s, cx), { region: true, id: `divider-id-${++s.n}` })
      enter(s, cx, { id: "", owner: scope.owner, seq: scope.seq, region: true, span: cx.span })
    }
  }]
}
const noteBlock: Grammar.Block<State> = {
  open: {
    pattern: "note {side:Word} of {id:Id}",
    slots: { side: { _tag: "Word", of: ["left", "right"] } },
    read: (s, v, cx) =>
      void Object.assign(cx.blocks.at(-1)?.state ?? {}, { note: noteOf(s, cx, v["side"], v["id"], "") })
  },
  close: "end note",
  body: [{
    pattern: "{t:Rest}",
    read: (_, v, cx) => {
      const n = cx.blocks.at(-1)?.state["note"]
      if (isNote(n)) n.text = Array.join(Array.filter([n.text, String.trim(globalThis.String(v["t"]))], Boolean), "\n")
    }
  }]
}

/** The state diagram grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ (() =>
  Grammar.make<Model, State>({
    keyword: "stateDiagram",
    aliases: ["stateDiagram-v2"],
    init,
    header: R.header("stateDiagram-v2", "stateDiagram"),
    patterns: [
      R.direction((s, d, cx) => void (scopeOf(s, cx).way = d)),
      R.classDefLine("states", (s) => s.rules),
      R.rest("class", (s, t) => {
        const [, ids = "", name = ""] = /^(.*?)\s+(\S+)$/.exec(String.trim(t)) ?? []
        for (const id of String.split(ids, ",")) s.later.push([String.trim(id), (st) => st && R.classify(st, name)])
      }),
      R.styleLine("states", (s) => s.rules),
      R.rest("click", (s, t, cx) => {
        const trimmed = String.trim(t)
        const [, id = "", url] = /^(\S+)\s+(?:href\s+)?("[^"]*")?/.exec(trimmed) ?? []
        if (url === undefined) return R.lossy(cx, `the click on ${id} calls a function`)
        s.later.push([id, (st) => st && Object.assign(st, { link: R.clean(url) })])
        const after = String.split(trimmed, url)[1]
        if (after !== undefined && String.trim(after) !== "") R.lossy(cx, "the click's tooltip or target is not kept")
      }),
      R.rest("note", (s, t, cx) => {
        const trimmed = String.trim(t)
        const [, side, id, text = ""] = /^(left|right)\s+of\s+(\S+?)\s*:(.*)$/.exec(trimmed) ?? []
        if (side) return void noteOf(s, cx, side, id, R.clean(text))
        const hit = /^(".*"|\S+)\s+as\s+(\S+)$/.exec(trimmed)
        if (!hit) return R.expected(cx, `a note, found "${trimmed}"`)
        cx.track("notes", s.notes.push({ id: hit[2] ?? "", text: R.clean(hit[1] ?? "") }) - 1)
      }),
      R.rest("state", (s, t, cx) => void declare(s, t, cx)),
      R.skipLine("hide", (t) => `"hide ${t}" is not kept`),
      R.skipLine("scale", (t) => `"scale ${t}" is not kept`),
      R.accTitle(),
      R.accDescr(),
      R.stmt((s, text, cx) => {
        const t = MOVE.exec(text)
        if (t) {
          const [from, to] = [named(s, cx, t[1] ?? "", t[2]), named(s, cx, t[3] ?? "", t[4], true)]
          const label = t[5] === undefined ? undefined : String.trim(t[5])
          return void s.moves.push(
            label ? { from, to, label: R.clean(label), span: cx.span } : { from, to, span: cx.span }
          )
        }
        const d = SAID.exec(text)
        if (!d) return R.expected(cx, `a transition or a state, found "${String.slice(text, 0, 32)}"`)
        const st = named(s, cx, d[1] ?? "", d[2])
        if (d[3] !== undefined && String.trim(d[3]) !== "") describe(st, d[3])
      })
    ],
    blocks: [structBlock, noteBlock],
    lines: (text) => R.braced(text, true),
    finish,
    writeFront: (m) => {
      const held = new Set(Array.map(m.states, (st) => st.id))
      return R.graphFront(m, "states", (id) =>
        held.has(id), (r) =>
        r._tag === "Group" && r.direction !== undefined && held.has(r.group))
    },
    write
  }))()

export const mermaid = /*#__PURE__*/ Mermaid.make(StateDiagram, grammar)
