/**
 * Entity-relationship diagram, part 4 of 4: the Mermaid grammar and codec (`erDiagram`).
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as R from "../../internal/formats/mermaid/index.ts"
import type * as Layout from "../../Layout.ts"
import type * as Look from "../../Look.ts"
import * as Mermaid from "../../Mermaid.ts"
import { ErDiagram } from "./index.ts"
import type { ErDiagram as Model } from "./model.ts"

type En = R.Mut<Model["entities"][number]>
type Attr = NonNullable<En["attributes"]>[number]
type Rel = Model["relationships"][number]
type Card = Rel["fromCardinality"]
type Fr = R.Mut<NonNullable<Model["frames"]>[number]> & { way?: Layout.Direction }
const init = () => ({
  title: R.opt<string>(),
  description: R.opt<string>(),
  way: R.opt<Layout.Direction>(),
  entities: new Map<string, En>(),
  frames: new Map<string, Fr>(),
  spans: R.spans(),
  open: R.arr<Fr>(),
  parents: new Map<string, string>(),
  links: R.arr<Rel>(),
  rules: R.arr<Look.Rule>()
})
type State = ReturnType<typeof init>
type Cx = Grammar.Context<State>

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
  const c = `(${
    Object.keys(CARDS).sort((a, b) => b.length - a.length).map((k) => k.replace(/[|{}()+]/g, "\\$&")).join("|")
  })`
  return new RegExp(
    `^${NAME}\\s*${c}\\s*(--|\\.\\.|\\.-|-\\.|optionally to|to)\\s*${c}\\s*${NAME}\\s*(?::(.*))?$`,
    "iu"
  )
})()
const ENTITY = /^("[^"]*"|[^\s"|{}:[\]]+)\s*(?:\[\s*("[^"]*"|[^\]]*?)\s*\])?\s*(?::::([\w,-]+))?$/u
const FRAME = /^("[^"]*"|\S+?)\s*(?:\[\s*("[^"]*"|[^\]]*?)\s*\])?$/
const ATTR = /(`[^`]*`|[^\s"`]+)\s+(`[^`]*`|[^\s"`]+)((?:\s*,?\s*\b(?:PK|FK|UK)\b)*)(?:\s*"([^"]*)")?/gu
const idOf = (raw: string) => R.idOf(raw, "entity")

const mention = (s: State, id: string): void => {
  const [f, was] = [s.open.at(-1), s.parents.get(id)]
  if (f && f.id !== id && (was === undefined || s.open.some((o) => o.id === was))) s.parents.set(id, f.id)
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
  for (const c of classes?.split(",") ?? []) R.classify(e, c)
  return e
}

const statement = (s: State, text: string, cx: Cx): En | undefined => {
  const r = REL.exec(text)
  if (r) {
    const [, from = "", fc, c1 = "", line = "", c2 = "", to = "", tc, label = ""] = r
    const [card, said] = [(c: string) => CARDS[c.toLowerCase()] ?? "only-one", R.clean(label)]
    const link: Rel = {
      from: named(s, cx, from, fc).id,
      to: named(s, cx, to, tc).id,
      fromCardinality: card(c1),
      toCardinality: card(c2),
      ...(said === "" ? {} : { label: said }),
      ...(/^(--|to)$/i.test(line) ? {} : { identifying: false })
    }
    return void cx.track("relationships", s.links.push(link) - 1)
  }
  const hit = ENTITY.exec(text.trim())
  if (!hit) return R.expected(cx, `an entity, found "${text.slice(0, 32)}"`)
  const e = named(s, cx, hit[1] ?? "", hit[3])
  if (hit[2] !== undefined) e.label = R.clean(hit[2])
  return e
}

const finish = (s: State, cx: Cx): Model => {
  const [frames, rawEntities] = [[...s.frames.values()], [...s.entities.values()].filter((e) => !s.frames.has(e.id))]
  for (const f of frames) {
    const p = s.parents.get(f.id)
    if (p !== undefined) f.parent = p
  }
  for (const e of rawEntities) {
    const p = s.parents.get(e.id)
    if (p !== undefined) e.frame = p
  }
  const kids = R.groupBy(frames, (f) => f.parent ?? "")
  const walk = (p: string): Array<Fr> => (kids.get(p) ?? []).flatMap((f) => [f, ...walk(f.id)])
  const tree = walk("").length === frames.length ? walk("") : frames
  const held = R.groupBy(rawEntities, (e) => e.frame ?? "")
  const entities = ["", ...tree.map((f) => f.id)].flatMap((id) => held.get(id) ?? [])
  const dirs = tree.flatMap((f) => (f.way ? [{ _tag: "Group" as const, group: f.id, direction: f.way }] : []))
  const layout = R.defined({ direction: s.way, rules: dirs.length === 0 ? undefined : dirs })
  R.flushSpans(cx, "entities", entities, (e) => s.spans.get(`e:${e.id}`))
  R.flushSpans(cx, "frames", tree, (f) => s.spans.get(`f:${f.id}`))
  return {
    ...R.plainFront(s),
    ...(layout ? { layout } : {}),
    ...(s.rules.length === 0 ? {} : { look: { rules: s.rules } }),
    entities,
    relationships: s.links,
    ...(tree.length === 0 ? {} : { frames: tree.map(({ way: _, ...f }) => f) })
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
  [word(a.type), word(a.name), a.keys?.join(", ") ?? [], a.comment ? R.quote(a.comment) : []].flat().join(" ")

const write = (m: Model, w: Grammar.Writer): void =>
  w.block("erDiagram", () => {
    const frames = m.frames ?? []
    const [known, ids] = [new Set(frames.map((f) => f.id)), new Set(m.entities.map((e) => e.id))]
    const dirs = new Map((m.layout?.rules ?? []).flatMap((r) => (r._tag === "Group" ? [[r.group, r.direction]] : [])))
    const inside = (f: string | undefined) => (f && known.has(f) ? f : "")
    const scope = (at: string): void => {
      const d = at === "" ? m.layout?.direction : dirs.get(at)
      if (d !== undefined) w.line(`direction ${d}`)
      for (const e of m.entities) {
        if (inside(e.frame) !== at) continue
        const head = `${nameOf(e.id)}${e.label === undefined ? "" : `[${R.quote(e.label)}]`}`
        if (!e.attributes?.length) w.line(head)
        else {
          if (at !== "") w.line(nameOf(e.id))
          w.block(`${head} {`, () => e.attributes?.forEach((a) => w.line(attrText(a))), "}")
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
        w.line(`class ${nameOf(e.id)} ${e.class.split(" ").join(",")}`)
      }
    }
    const rl = (r: Look.Rule) =>
      R.ruleLine(r, "entities", (id) =>
        ids.has(id))
    for (const l of R.carry(m.look, rl).lines) w.line(l)
  })

const split = (text: string) =>
  R.braced(text.replace(/o\{|\|\{|\}o|\}\|/g, (c) => c.replace("{", "\uE000").replace("}", "\uE001")))
    .map((l) => ({ ...l, text: l.text.replace(/\uE000/g, "{").replace(/\uE001/g, "}") }))

/** The entity-relationship grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ (() =>
  Grammar.make<Model, State>({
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
            const e = statement(s, String(v["rest"]), cx)
            if (!e) return R.expected(cx, "an entity before `{`")
            Object.assign(cx.blocks.at(-1)?.state ?? {}, { id: e.id })
          }
        },
        close: "}",
        body: [{
          pattern: "{a:Rest}",
          read: (s, v, cx) => {
            const e = s.entities.get(String(cx.blocks.at(-1)?.state["id"]))
            if (!e) return
            const read = [...String(v["a"]).matchAll(ATTR)].map(
              ([, type = "", name = "", keys = "", comment = ""]): Attr => {
                const k = (["PK", "FK", "UK"] as const).filter((key) => keys.includes(key))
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
          const hit = FRAME.exec(rawRest.trim())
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
      const frames = new Set((m.frames ?? []).map((f) => f.id))
      return R.graphFront(m, "entities", (id) =>
        m.entities.some((e) =>
          e.id === id
        ), (r) => r._tag === "Group" && r.direction !== undefined && frames.has(r.group))
    },
    write
  }))()

export const mermaid = /*#__PURE__*/ Mermaid.make(ErDiagram, grammar)
