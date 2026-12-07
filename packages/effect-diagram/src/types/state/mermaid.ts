/**
 * State diagram, part 4 of 4: the Mermaid grammar and codec (`stateDiagram` / `stateDiagram-v2`).
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as R from "../../internal/formats/mermaid/index.ts"
import type * as Layout from "../../Layout.ts"
import type * as Look from "../../Look.ts"
import * as Mermaid from "../../Mermaid.ts"
import type * as Problem from "../../Problem.ts"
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
  title: R.opt<string>(),
  description: R.opt<string>(),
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
const scopeOf = (s: State, cx: Cx): Scope => {
  const at = cx.blocks.findLast((b) => isScope(b.state["scope"]))?.state["scope"]
  return isScope(at) ? at : s.root
}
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
  const d = DECLARED.exec(text.trim())
  if (!d) return R.expected(cx, `a state, found "${text.trim().slice(0, 24)}"`)
  const st = named(s, cx, d[2] ?? "", d[3], false, KINDS[(d[4] ?? d[5] ?? "").toLowerCase()])
  if (d[1] !== undefined) describe(st, d[1])
  return st
}
const noteOf = (s: State, cx: Cx, side: unknown, id: unknown, text: string): Note => {
  const n: Note = {
    id: `note${s.notes.length}`,
    text,
    for: named(s, cx, String(id)).id,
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
    for (const st of (kids.get(p) ?? []).sort((a, b) => point(a) - point(b))) {
      out.push(st)
      walk(st.id)
    }
  }
  walk("")
  return out.length === all.length ? out : [...all]
}

const scopeIds = (states: ReadonlyArray<St>) => {
  const byId = new Map(states.map((st) => [st.id, st]))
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
  return [...ways].sort(([a], [b]) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0))
    .map(([group, direction]): Layout.Rule => ({ _tag: "Group", group, direction }))
}

const finish = (s: State, cx: Cx): Model => {
  for (const [id, change] of s.later) change(s.states.get(id))
  const list = [...s.states.values()]
  const ends = [s.root, ...s.scopes].flatMap((sc) => [sc.start ?? [], sc.end ?? []].flat())
  const used = new Set([...list, ...ends].map((st) => st.at))
  const scopes = s.scopes.filter((sc) => sc.id !== "" || used.has(sc))
  let n = s.n
  for (const sc of scopes.filter((x) => x.id === "").sort((a, b) => a.seq - b.seq)) sc.id = `divider-id-${++n}`
  const regions = scopes.filter((x) => x.region).map((x): D => ({
    id: x.id,
    kind: "region",
    parent: x.owner,
    span: x.span
  }))
  for (const p of ends) p.id = `${p.at?.id ?? "root"}_${p.kind}`
  const ordered = treeOrder([...list, ...regions, ...ends].map(({ at, ...st }) => (at ? { ...st, parent: at.id } : st)))
  const states: Array<St> = ordered.map(({ span: _, ...st }) => st)
  const [where, rank] = [scopeIds(states), new Map(states.map((st, i) => [st.id, i]))]
  const sorted = s.moves.map((t, i) => ({ t, i, at: rank.get(where(t.from.id, t.to.id)) ?? -1 })).sort((a, b) =>
    a.at - b.at || a.i - b.i
  )
  const transitions = sorted.map(({ t: { from, to, span: _, ...label } }) => ({ from: from.id, to: to.id, ...label }))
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

const inline = (t: string) => t.replace(/\n/g, "<br>")

const writeNotes = (notes: ReadonlyArray<Note>, w: Grammar.Writer, said: (msg: string) => void): void => {
  notes.forEach((n, i) => {
    if (n.for === undefined) return w.line(`note ${R.quote(n.text)} as ${n.id}`)
    const side = n.side ?? "right"
    if (!n.text.includes("\n")) return w.line(`note ${side} of ${n.for} : ${n.text}`)
    if (n.id !== `note${i}`) said(`the note ${n.id} is renumbered note${i}`)
    w.block(`note ${side} of ${n.for}`, () => n.text.split("\n").forEach(w.line), "end note")
  })
}

const write = (m: Model, w: Grammar.Writer, report: Grammar.Report): void => {
  const said = (msg: string) => R.lossy({ report }, msg)
  const byId = new Map(m.states.map((st) => [st.id, st]))
  const kids = R.groupBy(m.states, (st) => (st.parent && byId.has(st.parent) ? st.parent : ""))
  const moves = R.groupBy(m.transitions, (t) => scopeIds(m.states)(t.from, t.to))
  const dirs = new Map((m.layout?.rules ?? []).flatMap((r) => (r._tag === "Group" ? [[r.group, r.direction]] : [])))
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
    const [own, regions] = [dirs.get(st.id) ?? way, held.filter((x) => x.kind === "region")]
    if (st.details !== undefined) said(`the composite ${st.id}'s details are not kept`)
    const head = st.label === undefined ? st.id : `${R.quote(st.label)} as ${st.id}`
    w.block(`state ${head} {`, () => {
      ;(regions.length === 0 ? [st] : regions).forEach((r, i) => {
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
      for (const name of st.class?.split(" ") ?? []) w.line(`class ${st.id} ${name}`)
    }
    for (const l of R.carry(m.look, (r) => R.ruleLine(r, "states", (id) => byId.has(id))).lines) w.line(l)
  })
}

const structBlock: Grammar.Block<State> = {
  open: {
    pattern: "state {rest:Rest}{",
    read: (s, v, cx) => {
      const st = declare(s, String(v["rest"]), cx)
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
      if (isNote(n)) n.text = [n.text, String(v["t"]).trim()].filter(Boolean).join("\n")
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
        const [, ids = "", name = ""] = /^(.*?)\s+(\S+)$/.exec(t.trim()) ?? []
        for (const id of ids.split(",")) s.later.push([id.trim(), (st) => st && R.classify(st, name)])
      }),
      R.styleLine("states", (s) => s.rules),
      R.rest("click", (s, t, cx) => {
        const trimmed = t.trim()
        const [, id = "", url] = /^(\S+)\s+(?:href\s+)?("[^"]*")?/.exec(trimmed) ?? []
        if (url === undefined) return R.lossy(cx, `the click on ${id} calls a function`)
        s.later.push([id, (st) => st && Object.assign(st, { link: R.clean(url) })])
        if (trimmed.split(url)[1]?.trim()) R.lossy(cx, "the click's tooltip or target is not kept")
      }),
      R.rest("note", (s, t, cx) => {
        const trimmed = t.trim()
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
          const [from, to, label] = [named(s, cx, t[1] ?? "", t[2]), named(s, cx, t[3] ?? "", t[4], true), t[5]?.trim()]
          return void s.moves.push(
            label ? { from, to, label: R.clean(label), span: cx.span } : { from, to, span: cx.span }
          )
        }
        const d = SAID.exec(text)
        if (!d) return R.expected(cx, `a transition or a state, found "${text.slice(0, 32)}"`)
        const st = named(s, cx, d[1] ?? "", d[2])
        if (d[3]?.trim()) describe(st, d[3])
      })
    ],
    blocks: [structBlock, noteBlock],
    lines: (text) => R.braced(text, true),
    finish,
    writeFront: (m) => {
      const held = new Set(m.states.map((st) => st.id))
      return R.graphFront(m, "states", (id) =>
        held.has(id), (r) =>
        r._tag === "Group" && r.direction !== undefined && held.has(r.group))
    },
    write
  }))()

export const mermaid = /*#__PURE__*/ Mermaid.make(StateDiagram, grammar)
