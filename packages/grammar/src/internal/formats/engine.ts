/** Reads a text into the fields of a model by a form's lines, and writes a model by the same lines. */
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as RegExp from "effect/RegExp"
import type * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import * as String from "effect/String"
import {
  type Block,
  type Body,
  type Fields,
  idOf,
  type Line,
  merge,
  type Reading,
  type Statement,
  str,
  words,
  type Writing
} from "./pieces.ts"
import { brief, type Form, partsOf } from "./statements.ts"

type Span = Problem.Span

/** What a form needs to know of a diagram type. */
export interface Kind {
  readonly schema: Schema.Top
  readonly catalog: Part.Catalog
  readonly collections: ReadonlyArray<Part.Keying>
}

/** The fields of a model, as its Schema has them. */
export const fieldsOf = ({ schema }: Pick<Kind, "schema">) =>
  SchemaAST.isObjects(schema.ast) ? schema.ast.propertySignatures : []

/** The field that says which part holds a part of `coll`, and in which collections that part is. */
const holderOf = (kind: Kind, coll: string) => Option.getOrUndefined(Part.parentRef(kind.catalog, coll))

const spanOf = (l: Line): Span => {
  const column = l.column ?? 1
  return {
    line: l.line,
    column: column + l.text.length - String.trimStart(l.text).length,
    endLine: l.endLine,
    endColumn: column + Array.lastNonEmpty(String.split(l.text, "\n")).length
  }
}

/** Items by a key, in order. */
const grouped = <A>(all: ReadonlyArray<A>, key: (a: A) => unknown): Map<unknown, Array<A>> => {
  const by = new Map<unknown, Array<A>>()
  for (const a of all) {
    const known = by.get(key(a))
    if (known) known.push(a)
    else by.set(key(a), [a])
  }
  return by
}

/** A collection in the order its lines are written: what no group holds, then what each group holds, by group. */
const ordered = (
  kind: Kind,
  coll: string,
  parts: (coll: string) => ReadonlyArray<Fields>,
  asRead = false
): ReadonlyArray<Fields> => {
  const all = parts(coll)
  const holder = holderOf(kind, coll)
  if (holder === undefined || asRead) return all
  const held = grouped(all, (p) => p[holder.field])
  const walk = (id: unknown): ReadonlyArray<Fields> =>
    Array.flatMap(held.get(id) ?? [], (p) => [p, ...(p["id"] === undefined ? [] : walk(p["id"]))])
  const out = holder.to.includes(coll)
    ? walk(undefined)
    : Array.flatMap([undefined, ...Array.map(ordered(kind, holder.to[0] ?? "", parts), idOf)], (g) => held.get(g) ?? [])
  return out.length === all.length ? out : all
}

type Open = { readonly part: Fields; readonly block: Block; readonly at: Span; readonly seen: Array<[string, Fields]> }

/** Reads a text into the fields of a model, with each part's span; what no line reads is a `syntax` problem. */
export const read = (kind: Kind, form: Form) => {
  const flags = `su${form.ignoreCase ? "i" : ""}`
  const compiled = new Map<Body | Statement | Form, globalThis.RegExp>()
  const regex = (of: Body | Statement | Form, re: string): globalThis.RegExp => {
    const many = "many" in of && of.many === true
    const known = compiled.get(of) ?? new RegExp.RegExp(many ? re : `^${re}\\s*;?$`, many ? `${flags}g` : flags)
    compiled.set(of, known)
    return known
  }
  const header = form.header ?? words("", [[undefined, form.keyword, ...(form.aliases ?? [])]])
  const required = Array.map(Array.filter(fieldsOf(kind), (p) => !SchemaAST.isOptional(p.type)), (p) => p.name)
  const inOrder = Array.flatMap(form.statements, (s) => (s.mention || s.asRead ? [s.coll] : []))
  const inTurn = Array.sortWith(form.statements, (s) => s.last === true, Order.Boolean)
  const ends = new Map(Array.map(kind.collections, (c) => [c.key, c.ends]))
  const keyOf = (coll: string, part: Fields): string => {
    const [from, to] = ends.get(coll) ?? []
    return part["id"] === undefined && from !== undefined && to !== undefined
      ? `${str(part[from])}->${str(part[to])}`
      : idOf(part)
  }
  return (text: string) => {
    const problems: Array<Problem.Problem> = []
    const colls = new Map<string, Array<Fields>>()
    const ids = new Map<string, Fields>()
    const spans = new Map<Fields, Span>()
    const open: Array<Open> = []
    const later: Array<() => void> = []
    const model: Fields = {}
    let span: Span = { line: 1, column: 1, endLine: 1, endColumn: 1 }
    const parts = (coll: string): Array<Fields> => {
      const known = colls.get(coll) ?? []
      colls.set(coll, known)
      return known
    }
    const see = (coll: string, part: Fields): Fields => {
      open.at(-1)?.seen.push([coll, part])
      return part
    }
    const leave = (): void => {
      const top = open.pop()
      for (const [coll, part] of top?.seen ?? []) {
        const holder = holderOf(kind, coll)
        if (top && part !== top.part && holder?.to.includes(top.block.coll)) part[holder.field] ??= top.part["id"]
      }
    }
    const cx: Reading = {
      model,
      coll: "",
      parts,
      find: (coll, id) => ids.get(`${coll}/${id}`),
      add: (coll, part) => {
        parts(coll).push(part)
        spans.set(part, span)
        const key = `${coll}/${keyOf(coll, part)}`
        if (!ids.has(key)) ids.set(key, part)
        return see(coll, part)
      },
      named: (coll, { label, ...said }) => {
        const known = cx.find(coll, said.id)
        if (known && open.at(-1)?.block.fresh !== true) see(coll, known)
        return known ? merge(known, said) : cx.add(coll, merge({}, { ...said, label }))
      },
      inside: () => open.at(-1)?.part,
      until: (block) => {
        const over = (o: Open) =>
          block.tree ? o.at.column >= span.column : o.block.close === undefined && o.block.coll === block.coll
        for (let top = open.at(-1); top && over(top); top = open.at(-1)) leave()
      },
      enter: (part, block) => void open.push({ part, block, at: span, seen: [] }),
      later: (run) => {
        const at = span
        later.push(() => {
          span = at
          run()
        })
      },
      report: (p) => void problems.push(p.span ? p : { ...p, span }),
      fail: (message) => {
        cx.report(Problem.make("syntax", "", `line ${span.line}: ${message}`, { severity: "error" }))
        return undefined
      }
    }
    const step = (t: string): void => {
      const top = open.at(-1)
      const said = String.replace(t, /\s*;$/, "")
      if (top?.block.close !== undefined && (form.ignoreCase ? String.toLowerCase(said) : said) === top.block.close) {
        return leave()
      }
      for (const b of top?.block.body ?? []) {
        const re = regex(b, b.line.re)
        const got = b.many ? [...String.matchAll(t, re)] : Array.fromNullishOr(re.exec(t))
        if (top && got.length > 0) return Array.forEach(got, (g) => b.read(top.part, g.slice(1), cx))
      }
      for (const s of top?.block.body && !top.block.holds ? [] : inTurn) {
        const got = regex(s, s.line.re).exec(t)
        if (got && s.read(got.slice(1), cx) !== false) return
      }
      cx.fail(
        Array.some(form.statements, (s) => s.close === said)
          ? `${said} closes no block`
          : `does not read: ${brief(t)}; expected ${form.expects}`
      )
    }
    let headed = false
    for (const l of form.lines(text)) {
      const t = String.trim(l.text)
      if (t === "" || String.startsWith(t, "%%")) continue
      span = spanOf(l)
      const got = headed ? null : regex(form, header.re).exec(t)
      headed = true
      if (got) header.read(model, got.slice(1), cx)
      else step(t)
    }
    for (let top = open.at(-1); top; top = open.at(-1)) {
      span = top.at
      if (top.block.close !== undefined) cx.fail(`the block opened here has no ${top.block.close}`)
      leave()
    }
    // A name that turned out to be a group's stood for no part of its own.
    for (const { key } of kind.collections) {
      const groups = Array.filter(holderOf(kind, key)?.to ?? [], (c) => c !== key)
      const isGroup = (p: Fields) => Array.some(groups, (g) => cx.find(g, idOf(p)) !== undefined)
      for (const p of Array.filter(parts(key), isGroup)) ids.delete(`${key}/${idOf(p)}`)
      colls.set(key, Array.filter(parts(key), (p) => !isGroup(p)))
    }
    for (const run of later) run()
    const found = Array.map(
      kind.collections,
      ({ key }) => [key, ordered(kind, key, parts, inOrder.includes(key))] as const
    )
    for (const [key, all] of found) {
      colls.set(key, [...all])
      if (all.length > 0 || required.includes(key)) model[key] = all
    }
    for (const s of form.statements) s.done?.(cx)
    const spanned = ({ key }: Part.Keying) =>
      [key, Array.map(partsOf(model, key), (p) => spans.get(p) ?? span)] as const
    return { model, problems, spans: new Map(Array.map(kind.collections, spanned)) }
  }
}

/** Writes a model's lines: the header, then each statement's lines in turn, a group's inside it. */
export const write = (kind: Kind, form: Form) => (model: Fields): string => {
  const out: Array<string> = []
  const said = new Map<string, Array<Fields>>()
  let depth = 0
  const holding = new Map(Array.map(kind.collections, ({ key }) => {
    const holder = holderOf(kind, key)
    const ids = new Set(Array.map(Array.flatMap(holder?.to ?? [], (c) => partsOf(model, c)), (g) => g["id"]))
    const of = (p: Fields) => (holder && ids.has(p[holder.field]) ? p[holder.field] : undefined)
    return [key, grouped(partsOf(model, key), of)] as const
  }))
  /** The parts of a collection that `group` holds; with none, those no group holds. */
  const held = (coll: string, group: Fields | undefined): ReadonlyArray<Fields> =>
    // A group with no id holds nothing: no part can name it.
    group && group["id"] === undefined ? [] : holding.get(coll)?.get(group?.["id"]) ?? []
  const put = (coll: string, part: Fields): void => {
    if (!Array.some(form.statements, (s) => s.coll === coll && s.part?.(part, at) === true)) return
    const done = said.get(coll) ?? []
    said.set(coll, done)
    done.push(part)
  }
  const inTurn = Array.dedupe(Array.flatMap(form.statements, (s) => (s.asRead && s.coll ? [s.coll] : [])))
  const place = new Map(Array.flatMap(inTurn, (c) => Array.map(partsOf(model, c), (p, i) => [p, i] as const)))
  /** The parts and the groups that `group` holds, each group where the first part it holds comes. */
  const mixed = ([coll = "", groups = ""]: ReadonlyArray<string>, group: Fields | undefined): void => {
    const first = (g: Fields): number =>
      Math.min(...Array.map(held(coll, g), (p) => place.get(p) ?? 0), ...Array.map(held(groups, g), first))
    let rest = held(coll, group)
    for (const g of held(groups, group)) {
      const to = first(g)
      const [before, after] = Array.span(rest, (p) => to < Infinity && (place.get(p) ?? 0) < to)
      Array.forEach(before, (p) => put(coll, p))
      put(groups, g)
      rest = after
    }
    Array.forEach(rest, (p) => put(coll, p))
  }
  const sectionsLast = Array.sortWith(form.statements, (s) => s.sections === true, Order.Boolean)
  const scope = (group: Fields | undefined): void => {
    for (const s of sectionsLast) {
      s.write?.(at, group)
      const { coll = "", mention } = s
      if (coll === "" || Array.findFirst(form.statements, (l) => l.coll === coll).pipe(Option.getOrUndefined) !== s) {
        continue
      }
      if (mention && group) Array.forEach(held(coll, group), (p) => at.line(mention(p)))
      else if (!s.asRead) Array.forEach(mention ? partsOf(model, coll) : held(coll, group), (p) => put(coll, p))
      else if (coll === inTurn[0]) mixed(inTurn, group)
    }
  }
  const at: Writing = {
    model,
    parts: (coll) => said.get(coll) ?? [],
    line: (t, back = 0) => void out.push(String.repeat("  ", depth - back) + String.trimEnd(t)),
    block: (head, body, close) => {
      at.line(head)
      depth++
      body()
      depth--
      if (close !== undefined) at.line(close)
    },
    inside: scope
  }
  at.block(form.header?.write(model, at) ?? form.keyword, () => scope(undefined))
  return Array.join(out, "\n")
}
