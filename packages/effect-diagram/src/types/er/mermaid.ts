/**
 * Entity-relationship diagram, part 4 of 4: the Mermaid grammar and codec.
 *
 * Lines: `erDiagram`, `direction`, entities (a name, an alias in `[...]`, style classes after `:::`, and a body in
 * `{ }` of attributes: a type, a name, keys `PK`, `FK` or `UK`, a quoted comment), relationships with cardinalities as
 * marks (`||--o{`, `}|..|{`, `u`) or words (`1 to zero or more`, `many(0) optionally to 0+`), `subgraph` frames to
 * `end` with a title in `[...]` and a `direction` (a `Group` rule), `classDef`, `class`, `style`, `accTitle` and
 * `accDescr`. A quoted name an id cannot hold keeps its text as the label. As Mermaid has it, an entity or a frame is
 * in the first frame to close whose own lines name it, a name that is a frame's is the frame, and `class` lines style
 * the entities named before them.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as R from "../../internal/reader.ts"
import type * as Layout from "../../Layout.ts"
import type * as Look from "../../Look.ts"
import * as Mermaid from "../../Mermaid.ts"
import { ErDiagram } from "./index.ts"
import type { ErDiagram as Model } from "./model.ts"

type Mut<T> = { -readonly [K in keyof T]: T[K] }
type En = Mut<Model["entities"][number]>
type Attr = NonNullable<En["attributes"]>[number]
type Rel = Model["relationships"][number]
type Card = Rel["fromCardinality"]
/** A frame as read, and its last `direction`. */
type Fr = Mut<NonNullable<Model["frames"]>[number]> & { way?: Layout.Direction }
type P = Grammar.Pattern<Model>
type Row = Grammar.Row<Model>
type Cx = Grammar.Context<Model>

/** What a read keeps besides the model: entities and frames by id as named, the frames open, what holds what. */
class State {
  readonly entities = new Map<string, En>()
  readonly frames = new Map<string, Fr>()
  readonly open: Array<Fr> = []
  readonly parents = new Map<string, string>()
  readonly links: Array<Rel> = []
  readonly rules: Array<Look.Rule> = []
  way?: Layout.Direction
}
const stateOf = (cx: Cx): State => {
  const s = cx.state["s"]
  return s instanceof State ? s : Object.assign(cx.state, { s: new State() }).s
}
/**
 * A name the lines of the innermost open frame give: the frame holds it unless one closed before holds it already
 * (Mermaid's first frame to close whose own lines name it; one still open closes after this one).
 */
const mention = (s: State, id: string): void => {
  const [f, was] = [s.open.at(-1), s.parents.get(id)]
  if (f !== undefined && f.id !== id && (was === undefined || s.open.some((o) => o.id === was))) s.parents.set(id, f.id)
}
const groupBy = <A>(list: ReadonlyArray<A>, key: (a: A) => string): Map<string, Array<A>> =>
  list.reduce((out, a) => (out.get(key(a))?.push(a) ?? out.set(key(a), [a]), out), new Map<string, Array<A>>())

// dprint-ignore: a table
const CARDS: Readonly<Record<string, Card>> = {
  "||": "only-one", "only one": "only-one", one: "only-one", "1": "only-one",
  "|o": "zero-or-one", "o|": "zero-or-one", "zero or one": "zero-or-one", "one or zero": "zero-or-one",
  "}o": "zero-or-more", "o{": "zero-or-more", "zero or more": "zero-or-more", "zero or many": "zero-or-more",
  "0+": "zero-or-more", "many(0)": "zero-or-more", many: "zero-or-more", "}|": "one-or-more", "|{": "one-or-more",
  "one or more": "one-or-more", "one or many": "one-or-more", "1+": "one-or-more", "many(1)": "one-or-more", u: "parent"
}
const NAME = `("[^"]*"|[^\\s"|{}:\\[\\]]+?)(?::::([\\w,-]+))?`
/** A relationship: name, classes, cardinality, line, cardinality, name, classes, label. */
const REL = /*#__PURE__*/ (() => {
  const keys = Object.keys(CARDS).sort((a, b) => b.length - a.length)
  const c = `(${keys.map((k) => k.replace(/[|{}()+]/g, "\\$&")).join("|")})`
  const line = "(--|\\.\\.|\\.-|-\\.|optionally to|to)"
  return new RegExp(`^${NAME}\\s*${c}\\s*${line}\\s*${c}\\s*${NAME}\\s*(?::(.*))?$`, "iu")
})()
const ENTITY = /^("[^"]*"|[^\s"|{}:[\]]+)\s*(?:\[\s*("[^"]*"|[^\]]*?)\s*\])?\s*(?::::([\w,-]+))?$/u
const FRAME = /^("[^"]*"|\S+?)\s*(?:\[\s*("[^"]*"|[^\]]*?)\s*\])?$/
const ATTR = /(`[^`]*`|[^\s"`]+)\s+(`[^`]*`|[^\s"`]+)((?:\s*,?\s*\b(?:PK|FK|UK)\b)*)(?:\s*"([^"]*)")?/gu
const PLAIN = /^[\p{L}\p{N}_.][\p{L}\p{N}_.-]*$/u

/** A name as an id: its quotes off, and what an id cannot hold dropped, the text kept as the label. */
const idOf = (raw: string): { readonly id: string; readonly label?: string } => {
  const text = raw.startsWith("\"") ? raw.slice(1, -1) : raw
  if (PLAIN.test(text)) return { id: text }
  return { id: text.replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^[_.-]+|_+$/g, "") || "entity", label: text }
}

/** The entity a name gives, made where first named, and named by the frame the line is in. */
const named = (cx: Cx, raw: string, classes?: string): En => {
  const { entities } = stateOf(cx)
  const { id, label } = idOf(raw)
  const e = entities.get(id) ?? (label === undefined ? { id } : { id, label })
  entities.set(id, e)
  mention(stateOf(cx), id)
  for (const c of classes?.split(",") ?? []) R.classify(e, c)
  return e
}

/** A statement: a relationship, or an entity named alone. */
const statement = (text: string, cx: Cx): En | undefined => {
  const r = REL.exec(text)
  if (r !== null) {
    const [, from = "", fc, c1 = "", line = "", c2 = "", to = "", tc, label = ""] = r
    const [card, said] = [(c: string) => CARDS[c.toLowerCase()] ?? "only-one", R.clean(label)]
    stateOf(cx).links.push({
      from: named(cx, from, fc).id,
      to: named(cx, to, tc).id,
      fromCardinality: card(c1),
      toCardinality: card(c2),
      ...(said === "" ? {} : { label: said }),
      ...(/^(--|to)$/i.test(line) ? {} : { identifying: false })
    })
    return undefined
  }
  const [, name = "", alias, classes] = ENTITY.exec(text.trim()) ?? R.fail(`an entity, found "${text.slice(0, 32)}"`)
  const e = named(cx, name, classes)
  if (alias !== undefined) e.label = R.clean(alias)
  return e
}

const header = /*#__PURE__*/ R.header<Model>("erDiagram")
const direction = /*#__PURE__*/ R.direction<Model>((cx, d) => ((stateOf(cx).open.at(-1) ?? stateOf(cx)).way = d))
const { classDef, style } = /*#__PURE__*/ R.looks<Model>("entities", (cx) => stateOf(cx).rules, (id) => idOf(id).id)
const classLine = /*#__PURE__*/ R.rest<Model>("class", (m, t, cx) => {
  const [ids = "", names = ""] = t.trim().split(/\s+/)
  const known = ids.split(",").flatMap((id) => stateOf(cx).entities.get(idOf(id).id) ?? [])
  for (const e of known) for (const name of names.split(",")) R.classify(e, name)
  return m
})
const stmt: P = { pattern: "{s:Rest}", slots: {}, read: (m, v, cx) => (statement(String(v["s"]), cx), m) }

/** An entity's body: each line's attributes, a type and a name, then keys and a comment. */
const attrLine: P = {
  pattern: "{a:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const e = stateOf(cx).entities.get(String(cx.blocks.at(-1)?.state["id"]))
    const read = [...String(v["a"]).matchAll(ATTR)].map(([, type = "", name = "", keys = "", comment = ""]): Attr => {
      const k = (["PK", "FK", "UK"] as const).filter((key) => keys.includes(key))
      const more = { ...(k.length === 0 ? {} : { keys: k }), ...(comment === "" ? {} : { comment: R.clean(comment) }) }
      return { type: R.clean(type), name: R.clean(name), ...more }
    })
    if (e !== undefined) e.attributes = [...(e.attributes ?? []), ...read]
    return m
  }
}
const body: Grammar.Block<Model> = {
  open: {
    pattern: "{rest:Rest}{",
    slots: {},
    read: (m, v, cx) => {
      const e = statement(String(v["rest"]), cx) ?? R.fail("an entity before `{`")
      Object.assign(cx.blocks.at(-1)?.state ?? {}, { id: e.id })
      return m
    }
  },
  close: "}",
  dividers: [attrLine]
}
/** `subgraph id [title]` up to `end`: a frame, named by the frame around it. */
const frame: Grammar.Block<Model> = {
  open: {
    pattern: "subgraph {rest:Rest}",
    slots: {},
    read: (m, v, cx) => {
      const [, raw = "", title] = FRAME.exec(String(v["rest"]).trim()) ?? R.fail("a frame's name")
      const s = stateOf(cx)
      const { id, label } = idOf(raw)
      mention(s, id)
      const f = s.frames.get(id) ?? (label === undefined ? { id } : { id, label })
      if (title !== undefined && R.clean(title) !== id) f.label = R.clean(title)
      s.frames.set(id, f)
      s.open.push(f)
      return m
    }
  },
  close: "end",
  closed: (m, cx) => (stateOf(cx).open.pop(), m)
}

/** The model, put together once: frames and their entities in tree order, entities that are frames dropped. */
const finish = (m: Model, cx: Cx): Model => {
  const s = stateOf(cx)
  const [frames, entities] = [[...s.frames.values()], [...s.entities.values()].filter((e) => !s.frames.has(e.id))]
  for (const f of frames) Object.assign(f, s.parents.has(f.id) ? { parent: s.parents.get(f.id) } : {})
  for (const e of entities) Object.assign(e, s.parents.has(e.id) ? { frame: s.parents.get(e.id) } : {})
  const kids = groupBy(frames, (f) => f.parent ?? "")
  const walk = (p: string): Array<Fr> => (kids.get(p) ?? []).flatMap((f) => [f, ...walk(f.id)])
  const tree = walk("").length === frames.length ? walk("") : frames
  const held = groupBy(entities, (e) => e.frame ?? "")
  const dirs = tree.flatMap((f) => (f.way ? [{ _tag: "Group" as const, group: f.id, direction: f.way }] : []))
  const layout = { ...(s.way === undefined ? {} : { direction: s.way }), ...(dirs.length === 0 ? {} : { rules: dirs }) }
  return {
    ...m,
    ...(Object.keys(layout).length === 0 ? {} : { layout }),
    ...(s.rules.length === 0 ? {} : { look: { rules: s.rules } }),
    entities: ["", ...tree.map((f) => f.id)].flatMap((id) => held.get(id) ?? []),
    relationships: s.links,
    ...(tree.length === 0 ? {} : { frames: tree.map(({ way: _, ...f }) => f) })
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------------------------

// dprint-ignore: a table, a cardinality's mark at the left end of a line and at the right
const MARKS: Readonly<Record<Card, readonly [string, string]>> = {
  "only-one": ["||", "||"], "zero-or-one": ["|o", "o|"], "zero-or-more": ["}o", "o{"], "one-or-more": ["}|", "|{"], parent: ["u", "u"]
}
const KEYWORD = /^(one|many|to|u|end|subgraph|class|classdef|style|direction)$/i
const nameOf = (id: string) => (/^[\p{L}_][\p{L}\p{N}_.-]*$/u.test(id) && !KEYWORD.test(id) ? id : `"${id}"`)
const word = (w: string) => (/^[^\s"`{}]+$/.test(w) ? w : `\`${w}\``)
const attrText = (a: Attr) =>
  [word(a.type), word(a.name), a.keys?.join(", ") ?? [], a.comment ? R.quote(a.comment) : []].flat().join(" ")

const rows = (m: Model): Array<Row> => {
  const say = (s: string): Row => ({ pattern: stmt, values: { s } })
  const frames = m.frames ?? []
  const known = new Set(frames.map((f) => f.id))
  const ids = new Set(m.entities.map((e) => e.id))
  const dirs = new Map((m.layout?.rules ?? []).flatMap((r) => (r._tag === "Group" ? [[r.group, r.direction]] : [])))
  const inside = (f: string | undefined) => (f !== undefined && known.has(f) ? f : "")
  /** A frame's lines (the top's, `""`): its direction, its entities, then the frames in it. */
  const scope = (at: string): Array<Row> => {
    const d = at === "" ? m.layout?.direction : dirs.get(at)
    return [
      ...(d === undefined ? [] : [{ pattern: direction, values: { d } }]),
      ...m.entities.filter((e) => inside(e.frame) === at).flatMap((e): Array<Row> => {
        const head = `${nameOf(e.id)}${e.label === undefined ? "" : `[${R.quote(e.label)}]`}`
        if (e.attributes === undefined || e.attributes.length === 0) return [say(head)]
        // A frame holds an entity a line of its own names, as Mermaid reads it, so the body has one before it.
        const own = at === "" ? [] : [say(nameOf(e.id))]
        return [...own, {
          pattern: body.open,
          values: { rest: `${head} ` },
          children: e.attributes.map((a) => ({ pattern: attrRow, values: { a: attrText(a) } }))
        }]
      }),
      ...frames.filter((f) => inside(f.parent) === at).map((f): Row => ({
        pattern: frame.open,
        values: { rest: `${nameOf(f.id)}${f.label === undefined ? "" : ` [${R.quote(f.label)}]`}` },
        children: scope(f.id)
      }))
    ]
  }
  const lines: Array<Row> = []
  if (m.description !== undefined && !m.description.includes("\n")) lines.push(say(`accDescr: ${m.description}`))
  lines.push(...scope(""))
  for (const r of m.relationships) {
    const arrow = `${MARKS[r.fromCardinality][0]}${r.identifying === false ? ".." : "--"}${MARKS[r.toCardinality][1]}`
    const label = r.label === undefined ? "\"\"" : /^[\w-]+$/.test(r.label) ? r.label : R.quote(r.label)
    lines.push(say(`${nameOf(r.from)} ${arrow} ${nameOf(r.to)} : ${label}`))
  }
  for (const e of m.entities) if (e.class) lines.push(say(`class ${nameOf(e.id)} ${e.class.split(" ").join(",")}`))
  for (const l of R.carry(m.look, (r) => R.ruleLine(r, "entities", (id) => ids.has(id))).lines) lines.push(say(l))
  return [{ pattern: header, values: { kw: "erDiagram" }, children: lines }]
}

const attrRow: P = { pattern: "{a:Rest}", slots: {}, read: (m) => m }
const title = /*#__PURE__*/ R.accTitle<Model>()
const descr = /*#__PURE__*/ R.accDescr<Model>()

/** Lines as written, an entity's `{` and `}` pieces of their own, a cardinality's (`o{`, `}|`) not. */
const split = (text: string) =>
  R.braced(text.replace(/o\{|\|\{|\}o|\}\|/g, (c) => c.replace("{", "\uE000").replace("}", "\uE001")))
    .map((l) => ({ ...l, text: l.text.replace(/\uE000/g, "{").replace(/\uE001/g, "}") }))

/** The entity-relationship grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "erDiagram",
  empty: () => ({ entities: [], relationships: [] }),
  patterns: [header, direction, classDef, style, classLine, title, descr, stmt],
  blocks: [body, frame],
  lines: split,
  finish,
  writeFront: (m) => {
    const frames = new Set((m.frames ?? []).map((f) => f.id))
    const has = (id: string) => m.entities.some((e) => e.id === id)
    return R.front(m, "entities", has, (r) => r._tag === "Group" && r.direction !== undefined && frames.has(r.group))
  },
  rows
})

export const mermaid = /*#__PURE__*/ Mermaid.make(ErDiagram, grammar)
