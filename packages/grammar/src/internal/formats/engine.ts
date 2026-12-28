/** Reads a text into the fields of a model by a form's lines, and writes a model by the same lines. */
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as RegExp from "effect/RegExp"
import * as Result from "effect/Result"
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

/**
 * For a collection, the field that says which group holds a part, and the collections those groups are in: none when no
 * line opens such a group, and the field is a line's own to say.
 */
const holdersOf = (kind: Kind, form: Form) => {
  const nests = Array.flatMap(form.statements, (s) => (s.holds && s.coll !== undefined ? [s.coll] : []))
  const of = (coll: string) =>
    Option.getOrUndefined(
      Option.filter(Part.parentRef(kind.catalog, coll), (r) => Array.some(r.to, (c) => nests.includes(c)))
    )
  const all = new Map(Array.map(kind.collections, ({ key }) => [key, of(key)]))
  return (coll: string) => all.get(coll)
}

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
  holderOf: ReturnType<typeof holdersOf>,
  coll: string,
  parts: (coll: string) => ReadonlyArray<Fields>,
  asRead = false
): ReadonlyArray<Fields> => {
  const all = parts(coll)
  const holder = holderOf(coll)
  if (holder === undefined || asRead) return all
  const held = grouped(all, (p) => p[holder.field])
  const walk = (id: unknown): ReadonlyArray<Fields> =>
    Array.flatMap(held.get(id) ?? [], (p) => [p, ...(p["id"] === undefined ? [] : walk(p["id"]))])
  const out = holder.to.includes(coll)
    ? walk(undefined)
    : Array.flatMap(
      [undefined, ...Array.map(ordered(holderOf, holder.to[0] ?? "", parts), idOf)],
      (g) => held.get(g) ?? []
    )
  return out.length === all.length ? out : all
}

/** A character's code that ends a line, `#35;`, and not a colour, `fill:#333;`. */
const CODE = /(?:(?<!(?:fill|color|stroke|background)\s*:\s*)#|&)\w+;$/i
/** A line without the `%%` comment that ends it, if one does outside quotes. */
const unnoted = (t: string): string => {
  const [said = ""] = [...String.matchAll(t, /"[^"]*(?:"|$)|\s%%[^\n]*/g)].at(-1) ?? []
  const noted = !String.startsWith(said, "\"") && String.endsWith(t, said)
  return noted ? String.trimEnd(String.slice(t, 0, t.length - said.length)) : t
}
/** A line without the `;` it ends in, all but that of a character's code. */
const unended = (t: string): string => {
  if (!String.endsWith(t, ";")) return t
  let end = t.length
  while (/[\s;]/.test(t[end - 1] ?? "")) end--
  const bare = String.slice(t, 0, end)
  return CODE.test(`${bare};`) ? `${bare};` : bare
}

type Open = { readonly part: Fields; readonly block: Block; readonly at: Span; readonly seen: Array<[string, Fields]> }

/** What a line of many passes over where no item starts: quotes or backticks to their end, or else a whole word. */
const PASSED = "\"[^\"]*(?:\"|$)|`[^`]*(?:`|$)|[^\\s\"`]+"

/** Reads a text into the fields of a model, with each part's span; what no line reads is a `syntax` problem. */
export const read = (kind: Kind, form: Form) => {
  const holderOf = holdersOf(kind, form)
  const flags = `su${form.ignoreCase ? "i" : ""}`
  const compiled = new Map<Body | Statement | Form, globalThis.RegExp>()
  const regex = (of: Body | Statement | Form, re: string): globalThis.RegExp => {
    const many = "many" in of && of.many === true
    const known = compiled.get(of) ??
      new RegExp.RegExp(many ? `(?:${re})|(${PASSED})` : `^${re}$`, many ? `${flags}g` : flags)
    compiled.set(of, known)
    return known
  }
  const header = form.header ?? words("", [[undefined, form.keyword, ...(form.aliases ?? [])]])
  const required = Array.map(Array.filter(fieldsOf(kind), (p) => !SchemaAST.isOptional(p.type)), (p) => p.name)
  const inOrder = Array.flatMap(form.statements, (s) => (s.mention || s.asRead ? [s.coll] : []))
  const inTurn = Array.sortWith(form.statements, (s) => s.last === true, Order.Boolean)
  const keyings = new Map(Array.map(kind.collections, (c) => [c.key, c]))
  const keyOf = (coll: string, part: Fields): string => {
    const { ends, id = "id" } = keyings.get(coll) ?? {}
    return part[id] === undefined && ends ? `${str(part[ends[0]])}->${str(part[ends[1]])}` : str(part[id])
  }
  return (text: string, front: Fields = {}) => {
    const problems: Array<Problem.Problem> = []
    const colls = new Map<string, Array<Fields>>()
    const ids = new Map<string, Fields>()
    const spans = new Map<Fields, Span>()
    const open: Array<Open> = []
    const later: Array<() => void> = []
    const model: Fields = {}
    const readings = new Map<string, Reading>()
    let failed = 0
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
        const holder = holderOf(coll)
        if (top && part !== top.part && holder?.to.includes(top.block.coll)) part[holder.field] ??= top.part["id"]
      }
    }
    const cx: Reading = {
      front,
      model,
      coll: "",
      of: (coll) => {
        const known = readings.get(coll) ?? { ...cx, coll }
        readings.set(coll, known)
        return known
      },
      parts,
      find: (coll, id) => ids.get(`${coll}/${id}`),
      add: (coll, part) => {
        parts(coll).push(part)
        spans.set(part, span)
        const key = `${coll}/${keyOf(coll, part)}`
        if (!ids.has(key)) ids.set(key, part)
        return see(coll, part)
      },
      named: (coll, name) => {
        const known = cx.find(coll, name.id)
        const { fresh = false } = open.at(-1)?.block ?? {}
        if (known && !fresh) see(coll, known)
        return known ? merge(known, { ...name, label: undefined }) : cx.add(coll, merge({}, name))
      },
      inside: () => open.at(-1)?.part,
      column: () => span.column,
      drop: (coll, is) => {
        const [gone, kept] = Array.partition(parts(coll), (p) => (is(p) ? Result.succeed(p) : Result.fail(p)))
        for (const p of gone) if (cx.find(coll, keyOf(coll, p)) === p) ids.delete(`${coll}/${keyOf(coll, p)}`)
        colls.set(coll, kept)
      },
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
      report: (p, part) => void problems.push(p.span ? p : { ...p, span: (part && spans.get(part)) ?? span }),
      fail: (message) => {
        failed++
        cx.report(Problem.make("syntax", "", `line ${span.line}: ${message}`, { severity: "error" }))
        return undefined
      },
      failed: () => failed
    }
    /** Reads a line `t`; `line` is how it was written, which a problem quotes. */
    const step = (t: string, line = t): void => {
      const top = open.at(-1)
      const said = unended(t)
      const lineOf = (s: { readonly whole?: boolean | undefined }) => (s.whole || form.whole?.test(t) ? t : said)
      // A block's end ends the sections in it too.
      const closes = Array.findLastIndex(open, (o) => o.block.close !== undefined).pipe(Option.getOrElse(() => 0))
      if ((form.ignoreCase ? String.toLowerCase(said) : said) === open[closes]?.block.close) {
        while (open.length > closes) leave()
        return
      }
      for (const b of top?.block.body ?? []) {
        const re = regex(b, b.line.re)
        // In a line of many, a match with its last group is what is passed over.
        const got = b.many
          ? Array.filter([...String.matchAll(lineOf(b), re)], (g) => g.at(-1) === undefined)
          : Array.fromNullishOr(re.exec(lineOf(b)))
        if (top && got.length > 0) return Array.forEach(got, (g) => b.read(top.part, g.slice(1), cx))
      }
      for (const s of top?.block.body && !top.block.holds ? [] : inTurn) {
        const got = regex(s, s.line.re).exec(lineOf(s))
        if (got && s.read(got.slice(1), cx) !== false) return
      }
      // Where no statement holds the comment a line ends in or the `;` round it, the line is read without them.
      const bare = String.replace(unnoted(said), /^[;\s]+/, "")
      if (bare !== t) return step(bare, line)
      cx.fail(
        Array.some(form.statements, (s) => s.close === said)
          ? `${said} closes no block`
          : `does not read: ${brief(line)}; expected ${form.expects}`
      )
    }
    let headed = false
    for (const l of form.lines(text)) {
      const t = String.trim(form.comments ? unnoted(l.text) : l.text)
      if (unended(t) === "" || String.startsWith(t, "%%")) continue
      span = spanOf(l)
      const got = headed ? null : regex(form, header.re).exec(unended(unnoted(t)))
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
      const groups = Array.filter(holderOf(key)?.to ?? [], (c) => c !== key)
      if (groups.length > 0) cx.drop(key, (p) => Array.some(groups, (g) => cx.find(g, idOf(p)) !== undefined))
    }
    for (const run of later) run()
    const found = Array.map(
      kind.collections,
      ({ key }) => [key, ordered(holderOf, key, parts, inOrder.includes(key))] as const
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
export const write = (kind: Kind, form: Form) => (model: Fields, report: Writing["report"]): string => {
  const holderOf = holdersOf(kind, form)
  const out: Array<string> = []
  const said = new Map<string, Array<Fields>>()
  let depth = 0
  const holding = new Map(Array.map(kind.collections, ({ key }) => {
    const holder = holderOf(key)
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
  // What no section holds comes before the first of them.
  const [early, after] = Array.span(form.statements, (s) => !s.sections)
  const sections = Array.flatMap(after, (s) => (s.sections ? [s.coll] : []))
  const isLoose = (s: Statement) =>
    !s.sections && Array.some(holderOf(s.coll ?? "")?.to ?? [], (c) => sections.includes(c))
  const inPlace = [...early, ...Array.sortWith(after, (s) => !isLoose(s), Order.Boolean)]
  const scope = (group: Fields | undefined): void => {
    for (const s of inPlace) {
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
    report,
    parts: (coll) => said.get(coll) ?? [],
    held,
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
