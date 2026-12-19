/**
 * Entity-relationship diagram, part 4 of 4: the Mermaid grammar and codec (`erDiagram`).
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Record from "effect/Record"
import * as RegExp from "effect/RegExp"
import * as String from "effect/String"
import { ErDiagram } from "./index.ts"
import type { ErDiagram as Model } from "./model.ts"

const { $is: ruleIs } = /*#__PURE__*/ Data.taggedEnum<Layout.Rule>()
const isGroupRule = /*#__PURE__*/ ruleIs("Group")

type En = R.Mut<Model["entities"][number]>
type Attr = NonNullable<En["attributes"]>[number]
type Rel = Model["relationships"][number]
type Card = Rel["fromCardinality"]
type Fr = R.Mut<NonNullable<Model["frames"]>[number]> & { way?: Layout.Direction }
const init = () => ({
  ...R.graphHead(),
  entities: new Map<string, En>(),
  frames: new Map<string, Fr>(),
  open: R.arr<Fr>(),
  parents: new Map<string, string>(),
  links: R.arr<Rel>()
})
type State = ReturnType<typeof init>
/** An open entity body's scope: the entity's id. */
type Scope = { readonly id: string }
type Cx = Grammar.Context<State, Scope>

// dprint-ignore: a table
const CARDS: Readonly<Record<string, Card>> = {
  "||": "only-one", "only one": "only-one", one: "only-one", "1": "only-one",
  "|o": "zero-or-one", "o|": "zero-or-one", "zero or one": "zero-or-one", "one or zero": "zero-or-one",
  "}o": "zero-or-more", "o{": "zero-or-more", "zero or more": "zero-or-more", "zero or many": "zero-or-more",
  "0+": "zero-or-more", "many(0)": "zero-or-more", many: "zero-or-more", "}|": "one-or-more", "|{": "one-or-more",
  "one or more": "one-or-more", "one or many": "one-or-more", "1+": "one-or-more", "many(1)": "one-or-more", u: "parent"
}
const NAME = `("[^"]*"|[^\\s"|{}:\\[\\]]+?)(?::::([\\w,-]+))?`
const REL = /*#__PURE__*/ (() => {
  const c = `(${Array.join(Array.map(Record.keys(CARDS).sort((a, b) => b.length - a.length), RegExp.escape), "|")})`
  return new RegExp.RegExp(
    `^${NAME}\\s*${c}\\s*(--|\\.\\.|\\.-|-\\.|optionally to|to)\\s*${c}\\s*${NAME}\\s*(?::(.*))?$`,
    "iu"
  )
})()
const ENTITY = /^("[^"]*"|[^\s"|{}:[\]]+)\s*(?:\[\s*("[^"]*"|[^\]]*?)\s*\])?\s*(?::::([\w,-]+))?$/u
const FRAME = /^("[^"]*"|\S+?)\s*(?:\[\s*("[^"]*"|[^\]]*?)\s*\])?$/
const idOf = (raw: string) => R.idOf(raw, "entity")

const mention = (s: State, id: string): void => {
  const f = s.open.at(-1)
  const was = s.parents.get(id)
  if (f && f.id !== id && (was === undefined || Array.some(s.open, (o) => o.id === was))) s.parents.set(id, f.id)
}

const named = (s: State, cx: Cx, raw: string, classes?: string): En => {
  const { id, label } = idOf(raw)
  const e = R.ensure(
    s.entities,
    id,
    () => (label === undefined ? { id } : { id, label }),
    s.spans,
    cx.span,
    `e:${id}`
  )
  mention(s, id)
  if (classes !== undefined) { for (const c of String.split(classes, ",")) R.classify(e, c) }
  return e
}

const statement = (s: State, text: string, cx: Cx): En | undefined => {
  const r = REL.exec(text)
  if (r) {
    const [, from = "", fc, c1 = "", line = "", c2 = "", to = "", tc, label = ""] = r
    const card = (c: string) => CARDS[String.toLowerCase(c)] ?? "only-one"
    const said = R.clean(label)
    const link: Rel = {
      from: named(s, cx, from, fc).id,
      to: named(s, cx, to, tc).id,
      fromCardinality: card(c1),
      toCardinality: card(c2),
      ...(said === "" ? {} : { label: said }),
      ...(/^(--|to)$/i.test(line) ? {} : { identifying: false })
    }
    cx.track("relationships", s.links.push(link) - 1)
    return undefined
  }
  const hit = ENTITY.exec(String.trim(text))
  if (!hit) return R.expected(cx, `an entity, found "${String.slice(text, 0, 32)}"`)
  const e = named(s, cx, hit[1] ?? "", hit[3])
  if (hit[2] !== undefined) e.label = R.clean(hit[2])
  return e
}

const finish = (s: State, cx: Cx): Model => {
  const frames = [...s.frames.values()]
  const rawEntities = Array.filter([...s.entities.values()], (e) => !s.frames.has(e.id))
  for (const f of frames) {
    const p = s.parents.get(f.id)
    if (p !== undefined) f.parent = p
  }
  for (const e of rawEntities) {
    const p = s.parents.get(e.id)
    if (p !== undefined) e.frame = p
  }
  const kids = R.groupBy(frames, (f) => f.parent ?? "")
  const walk = (p: string): Array<Fr> => Array.flatMap(kids.get(p) ?? [], (f) => [f, ...walk(f.id)])
  const tree = walk("").length === frames.length ? walk("") : frames
  const held = R.groupBy(rawEntities, (e) => e.frame ?? "")
  const entities = Array.flatMap(["", ...Array.map(tree, (f) => f.id)], (id) => held.get(id) ?? [])
  const dirs = Array.flatMap(tree, (f) => (f.way ? [{ _tag: "Group" as const, group: f.id, direction: f.way }] : []))
  const layout = R.defined({ direction: s.way, rules: dirs.length === 0 ? undefined : dirs })
  R.flushSpans(cx, "entities", entities, (e) => s.spans.get(`e:${e.id}`))
  R.flushSpans(cx, "frames", tree, (f) => s.spans.get(`f:${f.id}`))
  return {
    ...R.plainFront(s),
    ...(layout ? { layout } : {}),
    ...(s.rules.length === 0 ? {} : { look: { rules: s.rules } }),
    entities,
    relationships: s.links,
    ...(tree.length === 0 ? {} : { frames: Array.map(tree, ({ way: _, ...f }) => f) })
  }
}

// dprint-ignore: a cardinality's mark at the left end and right end
const MARKS: Readonly<Record<Card, readonly [string, string]>> = {
  "only-one": ["||", "||"], "zero-or-one": ["|o", "o|"], "zero-or-more": ["}o", "o{"], "one-or-more": ["}|", "|{"], parent: ["u", "u"]
}
const KEYWORD = /^(one|many|to|u|end|subgraph|class|classdef|style|direction)$/i
const nameOf = (id: string) => (/^[\p{L}_][\p{L}\p{N}_.-]*$/u.test(id) && !KEYWORD.test(id) ? id : `"${id}"`)
const word = (w: string) => (/^[^\s"`{}]+$/.test(w) ? w : `\`${w}\``)
const attrText = (a: Attr) =>
  Array.join([
    word(a.type),
    word(a.name),
    ...(a.keys === undefined ? [] : [Array.join(a.keys, ", ")]),
    ...(a.comment ? [R.quote(a.comment)] : [])
  ], " ")

const write = (m: Model, w: Grammar.Writer): void =>
  w.block("erDiagram", () => {
    const frames = m.frames ?? []
    const known = new Set(Array.map(frames, (f) => f.id))
    const ids = new Set(Array.map(m.entities, (e) => e.id))
    const dirs = new Map(
      Array.flatMap(m.layout?.rules ?? [], (r) => (isGroupRule(r) ? [[r.group, r.direction]] : []))
    )
    const inside = (f: string | undefined) => (f && known.has(f) ? f : "")
    const scope = (at: string): void => {
      const d = at === "" ? m.layout?.direction : dirs.get(at)
      if (d !== undefined) w.line(`direction ${d}`)
      for (const e of m.entities) {
        if (inside(e.frame) !== at) continue
        const head = `${nameOf(e.id)}${e.label === undefined ? "" : `[${R.quote(e.label)}]`}`
        const attributes = e.attributes ?? []
        if (attributes.length === 0) w.line(head)
        else {
          if (at !== "") w.line(nameOf(e.id))
          w.block(`${head} {`, () => Array.forEach(attributes, (a) => w.line(attrText(a))), "}")
        }
      }
      for (const f of frames) {
        if (inside(f.parent) === at) {
          w.block(`subgraph ${nameOf(f.id)}${f.label === undefined ? "" : ` [${R.quote(f.label)}]`}`, () =>
            scope(f.id), "end")
        }
      }
    }
    R.writeDescr(m, w)
    scope("")
    for (const r of m.relationships) {
      const arrow = `${MARKS[r.fromCardinality][0]}${r.identifying === false ? ".." : "--"}${MARKS[r.toCardinality][1]}`
      const label = r.label === undefined ? "\"\"" : /^[\w-]+$/.test(r.label) ? r.label : R.quote(r.label)
      w.line(`${nameOf(r.from)} ${arrow} ${nameOf(r.to)} : ${label}`)
    }
    for (const e of m.entities) {
      if (e.class) {
        w.line(`class ${nameOf(e.id)} ${Array.join(String.split(e.class, " "), ",")}`)
      }
    }
    const rl = (r: Look.Rule) =>
      R.ruleLine(r, "entities", (id) =>
        ids.has(id))
    for (const l of R.carry(m.look, rl).lines) w.line(l)
  })

const split = (text: string) => {
  // A crow's-foot mark's brace masked, so the block reader takes it for no block.
  const masked = R.replaceWith(
    text,
    /o\{|\|\{|\}o|\}\|/g,
    (c) => String.replace(String.replace(c, "{", "\uE000"), "}", "\uE001")
  )
  return Array.map(
    R.braced(masked),
    (l) => ({ ...l, text: String.replace(String.replace(l.text, /\uE000/g, "{"), /\uE001/g, "}") })
  )
}

/** The entity-relationship grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ (() =>
  Grammar.make<Model, State, Scope>({
    keyword: "erDiagram",
    init,
    header: R.header("erDiagram"),
    patterns: [
      R.direction((s, d) => void ((s.open.at(-1) ?? s).way = d)),
      R.classDefLine("entities", (s) => s.rules),
      R.styleLine("entities", (s) => s.rules, (id) => idOf(id).id),
      R.classLine((s, id, name) => {
        const e = s.entities.get(idOf(id).id)
        if (e) R.classify(e, name)
      }),
      R.accTitle(),
      R.accDescr(),
      R.stmt((s, t, cx) => void statement(s, t, cx))
    ],
    blocks: [
      {
        open: {
          pattern: "{rest:Rest}{",
          read: (s, v, cx) => {
            const e = statement(s, globalThis.String(v["rest"]), cx)
            if (!e) return R.expected(cx, "an entity before `{`")
            cx.scope.id = e.id
          }
        },
        close: "}",
        body: [{
          pattern: "{a:Rest}",
          read: (s, v, cx) => {
            const e = s.entities.get(cx.scope.id ?? "")
            if (!e) return
            const read = Array.map(
              [...String.matchAll(
                globalThis.String(v["a"]),
                /(`[^`]*`|[^\s"`]+)\s+(`[^`]*`|[^\s"`]+)((?:\s*,?\s*\b(?:PK|FK|UK)\b)*)(?:\s*"([^"]*)")?/gu
              )],
              ([, type = "", name = "", keys = "", comment = ""]): Attr => {
                const k = Array.filter(["PK", "FK", "UK"] as const, (key) => String.includes(keys, key))
                return {
                  type: R.clean(type),
                  name: R.clean(name),
                  ...(k.length ? { keys: k } : {}),
                  ...(comment ? { comment: R.clean(comment) } : {})
                }
              }
            )
            e.attributes = [...(e.attributes ?? []), ...read]
          }
        }]
      },
      {
        open: R.rest("subgraph", (s, rawRest, cx) => {
          const hit = FRAME.exec(String.trim(rawRest))
          if (!hit) return R.expected(cx, "a frame's name")
          const { id, label } = idOf(hit[1] ?? "")
          mention(s, id)
          const f = R.ensure(
            s.frames,
            id,
            () => (label === undefined ? { id } : { id, label }),
            s.spans,
            cx.span,
            `f:${id}`
          )
          if (hit[2] !== undefined && R.clean(hit[2]) !== id) f.label = R.clean(hit[2])
          s.open.push(f)
        }),
        close: "end",
        closed: (s) => void s.open.pop()
      }
    ],
    lines: split,
    finish,
    writeFront: (m) => {
      const frames = new Set(Array.map(m.frames ?? [], (f) => f.id))
      return R.graphFront(m, "entities", (id) =>
        Array.some(m.entities, (e) =>
          e.id === id), (r) =>
        isGroupRule(r) && r.direction !== undefined && frames.has(r.group))
    },
    write
  }))()

export const mermaid = /*#__PURE__*/ Mermaid.make(ErDiagram, grammar)
