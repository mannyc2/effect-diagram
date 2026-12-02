/**
 * Class diagram, part 4 of 4: the Mermaid grammar and codec.
 *
 * Lines: `classDiagram` (or `classDiagram-v2`), `direction`, `class` with a generic (`~T~`), a label (`["..."]`), a
 * style class (`:::name`), an annotation and a body of members and annotations; `Name : member`; `<<annotation>>
 * Name`; relations with their ends (`<|`, `*`, `o`, `<`, `()` and the mirrored), solid or dotted, counts in quotes
 * and a label after `:`; `namespace` blocks, nested or dotted (`A.B` is B inside A); `note` and `note for`; `link`
 * and `click ... href` (a link); `style`, `classDef` and `cssClass` (look rules and classes); `accTitle` and
 * `accDescr`. A name in backticks keeps its text as the label and drops what an id cannot hold. `()` makes the name
 * at that end a lollipop (`interface0`, `interface1`, ...). Callbacks, tooltips and targets are reported `lossy`.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import {
  accDescr,
  accTitle,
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
import { ClassDiagram } from "./index.ts"
import type { ClassDiagram as Model } from "./model.ts"

type Mut<T> = { -readonly [K in keyof T]: T[K] }
type Cls = Mut<Model["classes"][number]>
type Rel = Mut<Model["relations"][number]>
type Space = Mut<NonNullable<Model["namespaces"]>[number]>
type Note = Mut<NonNullable<Model["notes"]>[number]>
type End = NonNullable<Rel["head"]>
type P = Grammar.Pattern<Model>
type Row = Grammar.Row<Model>
type Cx = Grammar.Context<Model>

/** What a read keeps besides the model: classes by id in the order named, and the rest in line order. */
interface State {
  readonly classes: Map<string, Cls>
  readonly relations: Array<Rel>
  readonly spaces: Map<string, Space>
  readonly notes: Array<Note>
  readonly rules: Array<Look.Rule>
  layout?: Layout.Settings
  lollipops: number
}
const isState = (u: unknown): u is State => typeof u === "object" && u !== null && "classes" in u
const stateOf = (cx: Cx): State => {
  const s = cx.state["s"]
  if (isState(s)) return s
  const fresh: State = { classes: new Map(), relations: [], spaces: new Map(), notes: [], rules: [], lollipops: 0 }
  cx.state["s"] = fresh
  return fresh
}

// dprint-ignore: a relation: name, generic, count, tail, line, head, count, name, generic, label
const RELATION = /^(`[^`]+`|[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*)(?:~([^\s{[:"]*)~)?\s*(?:"([^"]*)"\s*)?(<\||\*|o|<|\(\))?(--|\.\.)(\|>|\*|o(?![\p{L}\p{N}_])|>|\(\))?\s*(?:"([^"]*)"\s*)?(`[^`]+`|[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*)(?:~([^\s{[:"]*)~)?\s*(?::\s*(.*))?$/u
// dprint-ignore: a class's line: name, generic, label, style class, annotation
const DECLARE = /^(`[^`]+`|[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*)(?:~([^\s{[:"]*)~)?\s*(?:\[\s*("[^"]*"|[^\]]*?)\s*\])?(?::::([\p{L}\p{N}_-]+))?\s*(?:<<(.+?)>>)?\s*$/u
const MEMBER = /^(`[^`]+`|[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*)\s*:\s*(.*)$/u
const ANNOTATION = /^<<(.+?)>>\s*(`[^`]+`|[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*)$/u
const PLAIN = /^[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*$/u
// dprint-ignore: tables
const TAIL: Readonly<Record<string, End>> = { "<|": "triangle", "*": "filled-diamond", o: "diamond", "<": "arrow" }
const HEAD: Readonly<Record<string, End>> = { "|>": "triangle", "*": "filled-diamond", o: "diamond", ">": "arrow" }

/** A name as an id: a backticked name drops what an id cannot hold, and keeps its text as the label. */
const named = (raw: string): { readonly id: string; readonly label?: string } => {
  if (!raw.startsWith("`")) return { id: raw }
  const text = raw.slice(1, -1)
  const id = text.replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^[_.-]+|_+$/g, "") || "class"
  return id === text ? { id } : { id, label: text }
}

/** The class a name gives, made where first named, inside the namespace open around the line. */
const classOf = (s: State, raw: string, cx: Cx): Cls => {
  const { id, label } = named(raw)
  const known = s.classes.get(id)
  if (known !== undefined) return known
  const c: Cls = label === undefined ? { id } : { id, label }
  const space = cx.blocks.findLast((b) => b.block === spaceBlock)?.state["id"]
  if (typeof space === "string") c.namespace = space
  s.classes.set(id, c)
  return c
}

const annotate = (c: Cls, word: string) => void (c.annotations = [...(c.annotations ?? []), word.trim()])
const member = (c: Cls, text: string) => {
  const t = text.trim()
  const ann = /^<<(.+)>>$/.exec(t)
  if (ann?.[1] !== undefined) annotate(c, ann[1])
  else if (t !== "") c.members = [...(c.members ?? []), t]
}

/** `Name~T~["label"]:::style <<annotation>>`: the class it declares. */
const declare = (text: string, cx: Cx): Cls => {
  const d = DECLARE.exec(text.trim()) ?? fail(`a class name, found "${text.trim().slice(0, 24)}"`)
  const c = classOf(stateOf(cx), d[1] ?? "", cx)
  if (d[2] !== undefined) c.generic = d[2]
  if (d[3] !== undefined) c.label = clean(d[3])
  if (d[4] !== undefined) classify(c, d[4])
  if (d[5] !== undefined) annotate(c, d[5])
  return c
}

const fail = (what: string): never => {
  throw new Error(`expected ${what}`)
}

/** The class at a relation's end, or a new lollipop named by it. */
const endOf = (s: State, raw: string, lollipop: boolean, cx: Cx): string => {
  if (!lollipop) return classOf(s, raw, cx).id
  const id = `interface${s.lollipops++}`
  s.classes.set(id, { id, label: named(raw).label ?? named(raw).id, kind: "lollipop" })
  return id
}

/** A statement: a relation, `Name : member`, or `<<annotation>> Name`. */
const statement = (text: string, cx: Cx): void => {
  const s = stateOf(cx)
  const r = RELATION.exec(text)
  if (r !== null) {
    const [, from = "", fromGen, fromLabel, tail = "", line, head = "", toLabel, to = "", toGen, label] = r
    const e: Rel = { from: endOf(s, from, tail === "()", cx), to: endOf(s, to, head === "()", cx) }
    if (fromGen !== undefined) classOf(s, from, cx).generic = fromGen
    if (toGen !== undefined) classOf(s, to, cx).generic = toGen
    if (HEAD[head] !== undefined) e.head = HEAD[head]
    if (TAIL[tail] !== undefined) e.tail = TAIL[tail]
    if (line === "..") e.line = "dashed"
    if (label !== undefined && label.trim() !== "") e.label = clean(label)
    if (fromLabel !== undefined) e.fromLabel = clean(fromLabel)
    if (toLabel !== undefined) e.toLabel = clean(toLabel)
    s.relations.push(e)
    return
  }
  const m = MEMBER.exec(text)
  if (m !== null) return member(classOf(s, m[1] ?? "", cx), m[2] ?? "")
  const a = ANNOTATION.exec(text)
  if (a !== null) return annotate(classOf(s, a[2] ?? "", cx), a[1] ?? "")
  fail(`a relation, a class or a member, found "${text.slice(0, 32)}"`)
}

/** Words and quoted strings, quotes kept. */
const words = (t: string): Array<string> => t.match(/"[^"]*"|\S+/g) ?? []

const header: P = {
  pattern: "{kw}",
  slots: { kw: { _tag: "Word", of: ["classDiagram-v2", "classDiagram"] } },
  read: (m) => m
}
const direction: P = {
  pattern: "direction {d:Word}",
  slots: { d: { _tag: "Word", of: ["TB", "TD", "BT", "LR", "RL"] } },
  read: (m, v, cx) => {
    const s = stateOf(cx)
    s.layout = { ...s.layout, direction: DIRECTIONS[String(v["d"])] ?? "TB" }
    return m
  }
}
const classLine = /*#__PURE__*/ rest<Model>("class", (m, t, cx) => (declare(t, cx), m))
const note = /*#__PURE__*/ rest<Model>("note", (m, t, cx) => {
  const s = stateOf(cx)
  const f = /^for\s+(\S+)\s+([\s\S]+)$/.exec(t.trim())
  const n: Note = { id: `note${s.notes.length}`, text: clean(f?.[2] ?? t) }
  if (f?.[1] !== undefined) n.for = classOf(s, f[1], cx).id
  s.notes.push(n)
  return m
})
/** `link Name "url"` and `click Name href "url"`; tooltips and targets are not kept, nor callbacks. */
const link = (word: string): P =>
  rest<Model>(word, (m, t, cx) => {
    const [name = "", ...more] = words(t)
    if (word === "click" && more[0] !== "href") {
      lossy(cx, `the click on ${name} calls a function`)
      return m
    }
    if (word === "click") more.shift()
    const url = more.shift() ?? ""
    if (word === "callback" || !url.startsWith("\"")) {
      lossy(cx, `the callback on ${name} is not kept`)
      return m
    }
    classOf(stateOf(cx), name, cx).link = clean(url)
    if (more.length > 0) lossy(cx, `the link's ${more.join(" ")} (tooltip or target) is not kept`)
    return m
  })
const style = /*#__PURE__*/ rest<Model>("style", (m, t, cx) => {
  const [name = "", ...css] = t.trim().split(/\s+/)
  stateOf(cx).rules.push({ when: { ids: [`classes/${named(name).id}`] }, set: styleOf(css.join(" "), cx) })
  return m
})
const classDef = /*#__PURE__*/ rest<Model>(
  "classDef",
  (m, t, cx) => (stateOf(cx).rules.push(...classDefs(t, "classes", cx)), m)
)
const cssClass = /*#__PURE__*/ rest<Model>("cssClass", (m, t, cx) => {
  const [ids = "", name = ""] = words(t)
  for (const id of clean(ids).split(",")) classify(classOf(stateOf(cx), id.trim(), cx), name)
  return m
})
const stmt: P = { pattern: "{s:Rest}", slots: {}, read: (m, v, cx) => (statement(String(v["s"]), cx), m) }

/** A class's body: every line but its close is a member or an annotation. */
const memberLine: P = {
  pattern: "{m:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const id = cx.blocks.at(-1)?.state["id"]
    const c = typeof id === "string" ? stateOf(cx).classes.get(id) : undefined
    if (c !== undefined) member(c, String(v["m"]))
    return m
  }
}
const bodyBlock: Grammar.Block<Model> = {
  open: {
    pattern: "class {rest:Rest}{",
    slots: {},
    read: (m, v, cx) => {
      const c = declare(String(v["rest"]), cx)
      Object.assign(cx.blocks.at(-1)?.state ?? {}, { id: c.id })
      return m
    }
  },
  close: "}",
  dividers: [memberLine]
}
/** `namespace A.B["label"] {`: B inside A, inside the namespace open around it. */
const spaceBlock: Grammar.Block<Model> = {
  open: {
    pattern: "namespace {rest:Rest}{",
    slots: {},
    read: (m, v, cx) => {
      const s = stateOf(cx)
      const [, name = "", label] = /^([^\s[]+)\s*(?:\[\s*("[^"]*"|[^\]]*?)\s*\])?\s*$/.exec(String(v["rest"]).trim()) ??
        fail("a namespace name")
      const outer = cx.blocks.findLast((b, i) => b.block === spaceBlock && i < cx.blocks.length - 1)?.state["id"]
      let id = typeof outer === "string" ? outer : ""
      for (const part of name.split(".")) {
        const parent = id
        id = parent === "" ? part : `${parent}.${part}`
        if (s.spaces.has(id)) continue
        const n: Space = id === part ? { id } : { id, label: part }
        if (parent !== "") n.parent = parent
        s.spaces.set(id, n)
      }
      if (label !== undefined) {
        const n = s.spaces.get(id)
        if (n !== undefined) n.label = clean(label)
      }
      Object.assign(cx.blocks.at(-1)?.state ?? {}, { id })
      return m
    }
  },
  close: "}"
}

/** Classes outside namespaces, then each namespace's in tree order, then lollipops: the order the writer keeps. */
const ordered = (s: State): Array<Cls> => {
  const all = [...s.classes.values()]
  const tree = (parent: string | undefined): Array<Cls> =>
    [...s.spaces.values()].filter((n) => n.parent === parent).flatMap((n) => [
      ...all.filter((c) => c.kind === undefined && c.namespace === n.id),
      ...tree(n.id)
    ])
  return [
    ...all.filter((c) => c.kind === undefined && c.namespace === undefined),
    ...tree(undefined),
    ...all.filter((c) => c.kind !== undefined)
  ]
}

const finish = (m: Model, cx: Cx): Model => {
  const s = stateOf(cx)
  return {
    ...(m.title === undefined ? {} : { title: m.title }),
    ...(m.description === undefined ? {} : { description: m.description }),
    ...(s.layout === undefined ? {} : { layout: s.layout }),
    ...(s.rules.length === 0 ? {} : { look: { rules: s.rules } }),
    classes: ordered(s),
    relations: s.relations,
    ...(s.spaces.size === 0 ? {} : { namespaces: [...s.spaces.values()] }),
    ...(s.notes.length === 0 ? {} : { notes: s.notes })
  }
}

/**
 * Lines as written, a `{` ending its piece and a `}` a piece of its own (`class A {+x}` is three), outside quotes;
 * an `accDescr {` runs on to its `}`.
 */
const lines = (text: string): Array<Grammar.Line> => {
  const raw = text.split(/\r?\n/)
  const out: Array<Grammar.Line> = []
  for (let i = 0; i < raw.length; i++) {
    let t = raw[i] ?? ""
    const line = i + 1
    if (/^\s*accDescr\s*\{/.test(t)) {
      while (!t.includes("}") && i + 1 < raw.length) t += "\n" + raw[++i]
      out.push({ line, endLine: i + 1, text: t })
      continue
    }
    let [start, quoted] = [0, false]
    const push = (end: number) => {
      if (t.slice(start, end).trim() !== "") {
        out.push({ line, column: start + 1, endLine: line, text: t.slice(start, end) })
      }
      start = end
    }
    const split = (t.includes("{") || t.includes("}")) && !t.trimStart().startsWith("%%")
    for (let j = 0; split && j < t.length; j++) {
      const c = t.charAt(j)
      if (c === "\"") quoted = !quoted
      else if (!quoted && c === "{") push(j + 1)
      else if (!quoted && c === "}") {
        push(j)
        push(j + 1)
      }
    }
    push(t.length)
  }
  return out
}

// ---------------------------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------------------------

const nameOf = (id: string): string => (PLAIN.test(id) ? id : `\`${id}\``)
const TAILS: Readonly<Record<End, string>> = {
  none: "",
  arrow: "<",
  triangle: "<|",
  diamond: "o",
  "filled-diamond": "*"
}
const HEADS: Readonly<Record<End, string>> = {
  none: "",
  arrow: ">",
  triangle: "|>",
  diamond: "o",
  "filled-diamond": "*"
}

const rows = (m: Model, report: Grammar.Report): Array<Row> => {
  const said = (message: string) => report({ code: "lossy", severity: "info", at: "", message })
  const say = (s: string): Row => ({ pattern: stmt, values: { s } })
  const has = (id: string) => m.classes.some((c) => c.id === id)
  const styles = carry(m.look, (r) => ruleLine(r, "classes", has))
  const lollipops = new Map(m.classes.filter((c) => c.kind === "lollipop").map((c) => [c.id, c] as const))
  const spaces = m.namespaces ?? []
  const declared = (c: Model["classes"][number]): Row => {
    const head = `${nameOf(c.id)}${c.generic === undefined ? "" : `~${c.generic}~`}${
      c.label === undefined ? "" : `[${quote(c.label)}]`
    }`
    const body = [...(c.annotations ?? []).map((a) => `<<${a}>>`), ...(c.members ?? [])]
    if (body.some((b) => /[{}]/.test(b))) {
      report({ code: "unsupported", severity: "error", at: "", message: `a member of ${c.id} holds a brace` })
    }
    return body.length === 0
      ? { pattern: classLine, values: { rest: head } }
      : {
        pattern: bodyBlock.open,
        values: { rest: `${head} ` },
        children: body.map((b) => ({ pattern: memberRow, values: { m: b } }))
      }
  }
  const inside = (c: Model["classes"][number], space: string | undefined) =>
    space === undefined ? !spaces.some((n) => n.id === c.namespace) : c.namespace === space
  const classes = (space: string | undefined) =>
    m.classes.filter((c) => c.kind !== "lollipop" && inside(c, space)).map(declared)
  const tree = (parent: string | undefined): Array<Row> =>
    spaces.filter((n) => n.parent === parent || (parent === undefined && !spaces.some((p) => p.id === n.parent))).map(
      (n) => {
        const seg = n.parent !== undefined && n.id.startsWith(`${n.parent}.`) ? n.id.slice(n.parent.length + 1) : n.id
        if (seg.includes(".") || (n.parent !== undefined && seg === n.id)) {
          said(`the namespace ${n.id} is written as its path`)
        }
        const label = (n.label ?? n.id) === seg ? "" : `[${quote(n.label ?? n.id)}]`
        return {
          pattern: spaceBlock.open,
          values: { rest: `${seg}${label} ` },
          children: [...classes(n.id), ...tree(n.id)]
        }
      }
    )
  const body: Array<Row> = []
  if (m.description !== undefined && !m.description.includes("\n")) {
    body.push({ pattern: describeLine, values: { t: `: ${m.description}` } })
  }
  if (m.layout?.direction !== undefined) body.push({ pattern: direction, values: { d: m.layout.direction } })
  body.push(...classes(undefined), ...tree(undefined))
  let n = 0
  for (const r of m.relations) {
    const [a, b] = [lollipops.get(r.from), lollipops.get(r.to)]
    if (a !== undefined || b !== undefined) {
      const l = a ?? b
      if (l?.id !== `interface${n++}` || (a !== undefined && b !== undefined)) {
        said(`the lollipop ${l?.id} is renumbered`)
      }
      body.push(
        say(
          a !== undefined
            ? `${nameOf(a.label ?? a.id)} ()-- ${nameOf(r.to)}`
            : `${nameOf(r.from)} --() ${nameOf(b?.label ?? r.to)}`
        )
      )
      continue
    }
    const count = (t: string | undefined) => (t === undefined ? "" : ` ${quote(t)}`)
    const arrow = `${TAILS[r.tail ?? "none"]}${r.line === "dashed" ? ".." : "--"}${HEADS[r.head ?? "none"]}`
    const label = r.label === undefined ? "" : ` : ${r.label.replace(/\n/g, "<br>")}`
    body.push(say(`${nameOf(r.from)}${count(r.fromLabel)} ${arrow}${count(r.toLabel)} ${nameOf(r.to)}${label}`))
  }
  for (const [i, n] of (m.notes ?? []).entries()) {
    if (n.id !== `note${i}`) said(`the note ${n.id} is renumbered note${i}`)
    body.push({
      pattern: note,
      values: { rest: `${n.for === undefined ? "" : `for ${nameOf(n.for)} `}${quote(n.text)}` }
    })
  }
  for (const c of m.classes) {
    if (c.link !== undefined) body.push({ pattern: click, values: { rest: `${nameOf(c.id)} href ${quote(c.link)}` } })
    for (const name of c.class?.split(" ") ?? []) {
      body.push({ pattern: cssClass, values: { rest: `"${c.id}" ${name}` } })
    }
  }
  for (const l of styles.lines) body.push(say(l))
  return [{ pattern: header, values: { kw: "classDiagram" }, children: body }]
}
const memberRow: P = { pattern: "{m:Rest}", slots: {}, read: (m) => m }
const click = /*#__PURE__*/ link("click")
const describeLine: P = /*#__PURE__*/ accDescr<Model>()

/** The class diagram grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "classDiagram",
  aliases: ["classDiagram-v2"],
  empty: () => ({ classes: [], relations: [] }),
  patterns: [
    header,
    direction,
    classDef,
    style,
    cssClass,
    note,
    classLine,
    click,
    /*#__PURE__*/ link("link"),
    /*#__PURE__*/ link("callback"),
    /*#__PURE__*/ accTitle<Model>(),
    describeLine,
    stmt
  ],
  blocks: [bodyBlock, spaceBlock],
  lines,
  finish,
  writeFront: (m) => {
    const { direction: _, ...layout } = m.layout ?? {}
    const has = (id: string) => m.classes.some((c) => c.id === id)
    return {
      ...(m.title === undefined ? {} : { title: m.title }),
      ...(m.description?.includes("\n") === true ? { description: m.description } : {}),
      layout: Object.keys(layout).length === 0 ? undefined : layout,
      look: carry(m.look, (r) => ruleLine(r, "classes", has)).look
    }
  },
  rows
})

export const mermaid = /*#__PURE__*/ Mermaid.make(ClassDiagram, grammar)
