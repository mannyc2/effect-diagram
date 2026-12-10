/**
 * Class diagram, part 4 of 4: the Mermaid grammar and codec (`classDiagram` / `classDiagram-v2`).
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import { ClassDiagram } from "./index.ts"
import type { ClassDiagram as Model } from "./model.ts"

type Cls = R.Mut<Model["classes"][number]>
type Rel = R.Mut<Model["relations"][number]>
type Space = R.Mut<NonNullable<Model["namespaces"]>[number]>
type Note = R.Mut<NonNullable<Model["notes"]>[number]>
type End = NonNullable<Rel["head"]>
const init = () => ({
  ...R.titled(),
  layout: R.opt<Layout.Settings>(),
  lollipops: 0,
  classes: new Map<string, Cls>(),
  relations: R.arr<Rel>(),
  spaces: new Map<string, Space>(),
  spans: R.spans(),
  notes: R.arr<Note>(),
  rules: R.arr<Look.Rule>()
})
type State = ReturnType<typeof init>
type Cx = Grammar.Context<State>

// dprint-ignore: patterns & tables
const RELATION = /^(`[^`]+`|[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*)(?:~([^\s{[:"]*)~)?\s*(?:"([^"]*)"\s*)?(<\||\*|o|<|\(\))?(--|\.\.)(\|>|\*|o(?![\p{L}\p{N}_])|>|\(\))?\s*(?:"([^"]*)"\s*)?(`[^`]+`|[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*)(?:~([^\s{[:"]*)~)?\s*(?::\s*(.*))?$/u
// dprint-ignore
const DECLARE = /^(`[^`]+`|[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*)(?:~([^\s{[:"]*)~)?\s*(?:\[\s*("[^"]*"|[^\]]*?)\s*\])?(?::::([\p{L}\p{N}_-]+))?\s*(?:<<(.+?)>>)?\s*$/u
const MEMBER = /^(`[^`]+`|[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*)\s*:\s*(.*)$/u
const ANNOTATION = /^<<(.+?)>>\s*(`[^`]+`|[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*)$/u
const PLAIN = /^[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*$/u
// dprint-ignore
const TAIL: Readonly<Record<string, End>> = { "<|": "triangle", "*": "filled-diamond", o: "diamond", "<": "arrow" }
// dprint-ignore
const HEAD: Readonly<Record<string, End>> = { "|>": "triangle", "*": "filled-diamond", o: "diamond", ">": "arrow" }

const named = (raw: string): { readonly id: string; readonly label?: string } => {
  if (!String.startsWith(raw, "`")) return { id: raw }
  const text = String.slice(raw, 1, -1)
  const id = String.replace(String.replace(text, /[^\p{L}\p{N}_.-]+/gu, "_"), /^[_.-]+|_+$/g, "") || "class"
  return id === text ? { id } : { id, label: text }
}

/** The id of the innermost namespace open among the first `open` blocks. */
const spaceIn = (cx: Cx, open: number): Option.Option<string> =>
  Option.flatMap(
    Array.findLast(cx.blocks, (b, i) => b.block === spaceBlock && i < open),
    (b) => Option.liftPredicate(b.state["id"], Predicate.isString)
  )

const classOf = (s: State, raw: string, cx: Cx): Cls => {
  const { id, label } = named(raw)
  return R.ensure(
    s.classes,
    id,
    () => ({
      id,
      ...(label === undefined ? {} : { label }),
      ...Option.match(spaceIn(cx, cx.blocks.length), { onNone: () => ({}), onSome: (namespace) => ({ namespace }) })
    }),
    s.spans,
    cx.span,
    `c:${id}`
  )
}

const annotate = (c: Cls, word: string) => void (c.annotations = [...(c.annotations ?? []), String.trim(word)])
const member = (c: Cls, text: string) => {
  const t = String.trim(text)
  const ann = /^<<(.+)>>$/.exec(t)
  if (ann?.[1] !== undefined) annotate(c, ann[1])
  else if (t !== "") c.members = [...(c.members ?? []), t]
}

const declare = (s: State, text: string, cx: Cx): Cls | undefined => {
  const d = DECLARE.exec(String.trim(text))
  if (d === null) return R.expected(cx, `a class name, found "${String.slice(String.trim(text), 0, 24)}"`)
  const c = classOf(s, d[1] ?? "", cx)
  if (d[2] !== undefined) c.generic = d[2]
  if (d[3] !== undefined) c.label = R.clean(d[3])
  if (d[4] !== undefined) R.classify(c, d[4])
  if (d[5] !== undefined) annotate(c, d[5])
  return c
}

const endOf = (s: State, raw: string, lollipop: boolean, cx: Cx): string => {
  if (!lollipop) return classOf(s, raw, cx).id
  const id = `interface${s.lollipops++}`
  s.classes.set(id, { id, label: named(raw).label ?? named(raw).id, kind: "lollipop" })
  s.spans.set(`c:${id}`, cx.span)
  return id
}

const addRelation = (s: State, r: RegExpExecArray, cx: Grammar.Context<State>): void => {
  const [, from = "", fromGen, fromLabel, tail = "", line, head = "", toLabel, to = "", toGen, label] = r
  const e: Rel = { from: endOf(s, from, tail === "()", cx), to: endOf(s, to, head === "()", cx) }
  if (fromGen !== undefined) classOf(s, from, cx).generic = fromGen
  if (toGen !== undefined) classOf(s, to, cx).generic = toGen
  if (HEAD[head] !== undefined) e.head = HEAD[head]
  if (TAIL[tail] !== undefined) e.tail = TAIL[tail]
  if (line === "..") e.line = "dashed"
  if (label !== undefined && String.trim(label) !== "") e.label = R.clean(label)
  if (fromLabel !== undefined) e.fromLabel = R.clean(fromLabel)
  if (toLabel !== undefined) e.toLabel = R.clean(toLabel)
  cx.track("relations", s.relations.push(e) - 1)
}

const stmt = /*#__PURE__*/ R.stmt<State>((s, text, cx) => {
  const r = RELATION.exec(text)
  if (r !== null) return addRelation(s, r, cx)
  const m = MEMBER.exec(text)
  if (m !== null) return member(classOf(s, m[1] ?? "", cx), m[2] ?? "")
  const a = ANNOTATION.exec(text)
  if (a !== null) return annotate(classOf(s, a[2] ?? "", cx), a[1] ?? "")
  R.expected(cx, `a relation, a class or a member, found "${String.slice(text, 0, 32)}"`)
})

const words = (t: string): Array<string> => Option.getOrElse(String.match(t, /"[^"]*"|\S+/g), () => [])

const note = /*#__PURE__*/ R.rest<State>("note", (s, t, cx) => {
  const f = /^for\s+(\S+)\s+([\s\S]+)$/.exec(String.trim(t))
  const n: Note = { id: `note${s.notes.length}`, text: R.clean(f?.[2] ?? t) }
  if (f?.[1] !== undefined) n.for = classOf(s, f[1], cx).id
  cx.track("notes", s.notes.push(n) - 1)
})

const link = (word: string) =>
  R.rest<State>(word, (s, t, cx) => {
    const [name = "", ...more] = words(t)
    if (word === "click" && more[0] !== "href") return R.lossy(cx, `the click on ${name} calls a function`)
    if (word === "click") more.shift()
    const url = more.shift() ?? ""
    if (word === "callback" || !String.startsWith(url, "\"")) return R.lossy(cx, `the callback on ${name} is not kept`)
    classOf(s, name, cx).link = R.clean(url)
    if (more.length > 0) R.lossy(cx, `the link's ${Array.join(more, " ")} (tooltip or target) is not kept`)
  })

const cssClass = /*#__PURE__*/ R.rest<State>("cssClass", (s, t, cx) => {
  const [ids = "", name = ""] = words(t)
  for (const id of String.split(R.clean(ids), ",")) R.classify(classOf(s, String.trim(id), cx), name)
})

const memberLine: Grammar.Pattern<State> = {
  pattern: "{m:Rest}",
  read: (s, v, cx) => {
    const id = cx.blocks.at(-1)?.state["id"]
    const c = typeof id === "string" ? s.classes.get(id) : undefined
    if (c !== undefined) member(c, globalThis.String(v["m"]))
  }
}

const bodyBlock: Grammar.Block<State> = {
  open: {
    pattern: "class {rest:Rest}{",
    read: (s, v, cx) => {
      const c = declare(s, globalThis.String(v["rest"]), cx)
      if (c !== undefined) Object.assign(cx.blocks.at(-1)?.state ?? {}, { id: c.id })
    }
  },
  close: "}",
  body: [memberLine]
}

const spaceBlock: Grammar.Block<State> = {
  open: {
    pattern: "namespace {rest:Rest}{",
    read: (s, v, cx) => {
      const hit = /^([^\s[]+)\s*(?:\[\s*("[^"]*"|[^\]]*?)\s*\])?\s*$/.exec(String.trim(globalThis.String(v["rest"])))
      if (hit === null) return R.expected(cx, "a namespace name")
      const [, name = "", label] = hit
      let id = Option.getOrElse(spaceIn(cx, cx.blocks.length - 1), () => "")
      for (const part of String.split(name, ".")) {
        const parent = id
        id = parent === "" ? part : `${parent}.${part}`
        R.ensure(
          s.spaces,
          id,
          () => ({ id, ...(id === part ? {} : { label: part }), ...(parent ? { parent } : {}) }),
          s.spans,
          cx.span,
          `n:${id}`
        )
      }
      if (label !== undefined) {
        const n = s.spaces.get(id)
        if (n !== undefined) n.label = R.clean(label)
      }
      Object.assign(cx.blocks.at(-1)?.state ?? {}, { id })
    }
  },
  close: "}"
}

const ordered = (s: State): Array<Cls> => {
  const all = [...s.classes.values()]
  const tree = (parent: string | undefined): Array<Cls> =>
    Array.flatMap(Array.filter([...s.spaces.values()], (n) => n.parent === parent), (n: Space) => [
      ...Array.filter(all, (c) => c.kind === undefined && c.namespace === n.id),
      ...tree(n.id)
    ])
  return [
    ...Array.filter(all, (c) => c.kind === undefined && c.namespace === undefined),
    ...tree(undefined),
    ...Array.filter(all, (c) => c.kind !== undefined)
  ]
}

const finish = (s: State, cx: Cx): Model => {
  const classes = ordered(s)
  const namespaces = [...s.spaces.values()]
  R.flushSpans(cx, "classes", classes, (c) => s.spans.get(`c:${c.id}`))
  R.flushSpans(cx, "namespaces", namespaces, (n) => s.spans.get(`n:${n.id}`))
  return {
    ...R.plainFront(s),
    ...(s.layout === undefined ? {} : { layout: s.layout }),
    ...(s.rules.length === 0 ? {} : { look: { rules: s.rules } }),
    classes,
    relations: s.relations,
    ...(namespaces.length === 0 ? {} : { namespaces }),
    ...(s.notes.length === 0 ? {} : { notes: s.notes })
  }
}

const nameOf = (id: string): string => (PLAIN.test(id) ? id : `\`${id}\``)
// dprint-ignore: tables
const TAILS: Readonly<Record<End, string>> = { none: "", arrow: "<", triangle: "<|", diamond: "o", "filled-diamond": "*" }
// dprint-ignore
const HEADS: Readonly<Record<End, string>> = { none: "", arrow: ">", triangle: "|>", diamond: "o", "filled-diamond": "*" }

const write = (m: Model, w: Grammar.Writer, report: Grammar.Report): void =>
  w.block("classDiagram", () => {
    const said = (message: string) => R.lossy({ report }, message)
    const styles = R.carry(m.look, (r) => R.ruleLine(r, "classes", (id) => Array.some(m.classes, (c) => c.id === id)))
    const lollipops = new Map(
      Array.map(Array.filter(m.classes, (c) => c.kind === "lollipop"), (c) => [c.id, c] as const)
    )
    const spaces = m.namespaces ?? []
    const emitClass = (c: Model["classes"][number]): void => {
      const head = `${nameOf(c.id)}${c.generic === undefined ? "" : `~${c.generic}~`}${
        c.label === undefined ? "" : `[${R.quote(c.label)}]`
      }`
      const body = [...Array.map(c.annotations ?? [], (a) => `<<${a}>>`), ...(c.members ?? [])]
      if (Array.some(body, (b) => /[{}]/.test(b))) R.unsupported(report, `a member of ${c.id} holds a brace`)
      if (body.length === 0) w.line(`class ${head}`)
      else w.block(`class ${head} {`, () => Array.forEach(body, (b) => w.line(b)), "}")
    }
    const inside = (c: Model["classes"][number], space: string | undefined) =>
      space === undefined ? !Array.some(spaces, (n) => n.id === c.namespace) : c.namespace === space
    const emitClasses = (space: string | undefined) => {
      for (const c of m.classes) if (c.kind !== "lollipop" && inside(c, space)) emitClass(c)
    }
    const emitSpaces = (parent: string | undefined): void => {
      for (const n of spaces) {
        if (!(n.parent === parent || (parent === undefined && !Array.some(spaces, (p) => p.id === n.parent)))) continue
        const seg = n.parent !== undefined && String.startsWith(n.id, `${n.parent}.`)
          ? String.slice(n.id, n.parent.length + 1)
          : n.id
        if (String.includes(seg, ".") || (n.parent !== undefined && seg === n.id)) {
          said(`the namespace ${n.id} is written as its path`)
        }
        const label = (n.label ?? n.id) === seg ? "" : `[${R.quote(n.label ?? n.id)}]`
        w.block(`namespace ${seg}${label} {`, () => {
          emitClasses(n.id)
          emitSpaces(n.id)
        }, "}")
      }
    }
    R.writeDescr(m, w)
    if (m.layout?.direction !== undefined) w.line(`direction ${m.layout.direction}`)
    emitClasses(undefined)
    emitSpaces(undefined)
    let n = 0
    const emitRel = (r: Model["relations"][number]) => {
      const [a, b] = [lollipops.get(r.from), lollipops.get(r.to)]
      if (a !== undefined || b !== undefined) {
        const l = a ?? b
        if (l?.id !== `interface${n++}` || (a && b)) said(`the lollipop ${l?.id} is renumbered`)
        return w.line(
          a ? `${nameOf(a.label ?? a.id)} ()-- ${nameOf(r.to)}` : `${nameOf(r.from)} --() ${nameOf(b?.label ?? r.to)}`
        )
      }
      const count = (t: string | undefined) => (t === undefined ? "" : ` ${R.quote(t)}`)
      const arrow = `${TAILS[r.tail ?? "none"]}${r.line === "dashed" ? ".." : "--"}${HEADS[r.head ?? "none"]}`
      const label = r.label === undefined ? "" : ` : ${String.replace(r.label, /\n/g, "<br>")}`
      w.line(`${nameOf(r.from)}${count(r.fromLabel)} ${arrow}${count(r.toLabel)} ${nameOf(r.to)}${label}`)
    }
    Array.forEach(m.relations, emitRel)
    Array.forEach(m.notes ?? [], (nt, i) => {
      if (nt.id !== `note${i}`) said(`the note ${nt.id} is renumbered note${i}`)
      w.line(`note ${nt.for === undefined ? "" : `for ${nameOf(nt.for)} `}${R.quote(nt.text)}`)
    })
    for (const c of m.classes) {
      if (c.link !== undefined) w.line(`click ${nameOf(c.id)} href ${R.quote(c.link)}`)
      if (c.class !== undefined) { for (const name of String.split(c.class, " ")) w.line(`cssClass "${c.id}" ${name}`) }
    }
    for (const l of styles.lines) w.line(l)
  })

/** The class diagram grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model, State>({
  keyword: "classDiagram",
  aliases: ["classDiagram-v2"],
  init,
  header: /*#__PURE__*/ R.header("classDiagram-v2", "classDiagram"),
  patterns: [
    /*#__PURE__*/ R.direction((s, d) => {
      const layout: Layout.Settings = s.layout ?? {}
      s.layout = { ...layout, direction: d }
    }),
    /*#__PURE__*/ R.classDefLine("classes", (s) => s.rules),
    /*#__PURE__*/ R.styleLine("classes", (s) => s.rules, (id) => named(id).id),
    cssClass,
    note,
    /*#__PURE__*/ R.rest("class", (s, t, cx) => void declare(s, t, cx)),
    /*#__PURE__*/ link("click"),
    /*#__PURE__*/ link("link"),
    /*#__PURE__*/ link("callback"),
    /*#__PURE__*/ R.accTitle(),
    /*#__PURE__*/ R.accDescr(),
    stmt
  ],
  blocks: [bodyBlock, spaceBlock],
  lines: R.braced,
  finish,
  writeFront: (m) => R.graphFront(m, "classes", (id) => Array.some(m.classes, (c) => c.id === id)),
  write
})

export const mermaid = /*#__PURE__*/ Mermaid.make(ClassDiagram, grammar)
