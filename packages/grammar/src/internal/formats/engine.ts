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
  const last = l.endLine === l.line ? l.text : Array.lastNonEmpty(String.split(l.text, "\n"))
  return {
    line: l.line,
    column: column + l.text.length - String.trimStart(l.text).length,
    endLine: l.endLine,
    endColumn: column + last.length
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
  if (!String.includes(t, "%%")) return t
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

/** What a line of many passes over where no item starts: quotes or backticks to their end, or else a whole word. */
const PASSED = "\"[^\"]*(?:\"|$)|`[^`]*(?:`|$)|[^\\s\"`]+"

/** A form ready to read texts by: what is the same for all of them. */
type Prepared = ReturnType<typeof prepared>
const prepared = (kind: Kind, form: Form) => {
  const flags = `su${form.ignoreCase ? "i" : ""}`
  const compiled = new Map<Body | Statement | Form, globalThis.RegExp>()
  const keyings = new Map(Array.map(kind.collections, (c) => [c.key, c]))
  return {
    kind,
    form,
    holderOf: holdersOf(kind, form),
    /** A line's regex, made once. */
    regex: (of: Body | Statement | Form, re: string): globalThis.RegExp => {
      const known = compiled.get(of)
      if (known) return known
      const many = "many" in of && of.many === true
      const made = new RegExp.RegExp(many ? `(?:${re})|(${PASSED})` : `^${re}$`, many ? `${flags}g` : flags)
      compiled.set(of, made)
      return made
    },
    header: form.header ?? words("", [[undefined, form.keyword, ...(form.aliases ?? [])]]),
    /** The fields a model has also when they are empty. */
    required: Array.map(Array.filter(fieldsOf(kind), (p) => !SchemaAST.isOptional(p.type)), (p) => p.name),
    /** The collections whose parts stay in the order they are read in. */
    inOrder: Array.flatMap(form.statements, (s) => (s.mention || s.asRead ? [s.coll] : [])),
    /** The statements in the order a line is tried on them. */
    inTurn: Array.sortWith(form.statements, (s) => s.last === true, Order.Boolean),
    keyOf: (coll: string, part: Fields): string => {
      const { ends, id = "id" } = keyings.get(coll) ?? {}
      return part[id] === undefined && ends ? `${str(part[ends[0]])}->${str(part[ends[1]])}` : str(part[id])
    }
  }
}

/** The parts read so far: each collection's in order, the first by each key, and where each was read. */
const partsRead = ({ keyOf }: Prepared) => {
  const colls = new Map<string, Array<Fields>>()
  const keyed = new Map<string, Map<string, Fields>>()
  const spans = new Map<Fields, Span>()
  const of = (coll: string): Array<Fields> => {
    const known = colls.get(coll) ?? []
    colls.set(coll, known)
    return known
  }
  const find = (coll: string, id: string) => keyed.get(coll)?.get(id)
  return {
    of,
    find,
    spanOf: (part: Fields) => spans.get(part),
    add: (coll: string, part: Fields, at: Span): void => {
      of(coll).push(part)
      spans.set(part, at)
      const key = keyOf(coll, part)
      const known = keyed.get(coll) ?? new Map<string, Fields>()
      keyed.set(coll, known)
      if (!known.has(key)) known.set(key, part)
    },
    drop: (coll: string, is: (part: Fields) => boolean): void => {
      const [gone, kept] = Array.partition(of(coll), (p) => (is(p) ? Result.succeed(p) : Result.fail(p)))
      for (const p of gone) if (find(coll, keyOf(coll, p)) === p) keyed.get(coll)?.delete(keyOf(coll, p))
      colls.set(coll, kept)
    },
    /** Puts a collection's parts in the order of `all`. */
    sort: (coll: string, all: ReadonlyArray<Fields>) => void colls.set(coll, [...all])
  }
}

type Open = { readonly part: Fields; readonly block: Block; readonly at: Span; readonly seen: Array<[string, Fields]> }

/** The blocks a line is in, the innermost last. */
const openBlocks = ({ holderOf }: Prepared) => {
  const open: Array<Open> = []
  /** Closes the innermost block: its part holds what was seen in it and no other holds. */
  const leave = (): void => {
    const top = open.pop()
    for (const [coll, part] of top?.seen ?? []) {
      const holder = holderOf(coll)
      if (top && part !== top.part && holder?.to.includes(top.block.coll)) part[holder.field] ??= top.part["id"]
    }
  }
  return {
    all: open,
    leave,
    see: (coll: string, part: Fields) => void open.at(-1)?.seen.push([coll, part]),
    until: (block: Block, column: number): void => {
      const over = (o: Open) =>
        block.tree ? o.at.column >= column : o.block.close === undefined && o.block.coll === block.coll
      for (let top = open.at(-1); top && over(top); top = open.at(-1)) leave()
    }
  }
}

const START: Span = { line: 1, column: 1, endLine: 1, endColumn: 1 }

/** A text as it is read: its parts, its open blocks, what is said of its lines, and what their own code reads into. */
type Text = ReturnType<typeof textOf>
const textOf = (ready: Prepared, front: Fields) => {
  const parts = partsRead(ready)
  const open = openBlocks(ready)
  const readings = new Map<string, Reading>()
  const told = {
    /** Where the line being read is. */
    span: START,
    failed: 0,
    problems: Array.empty<Problem.Problem>(),
    /** What waits for the last line, and the line that asked for it. */
    later: Array.empty<readonly [at: Span, run: () => void]>()
  }
  const cx: Reading = {
    front,
    model: {},
    coll: "",
    of: (coll) => {
      const known = readings.get(coll) ?? { ...cx, coll }
      readings.set(coll, known)
      return known
    },
    parts: parts.of,
    find: parts.find,
    add: (coll, part) => {
      parts.add(coll, part, told.span)
      open.see(coll, part)
      return part
    },
    named: (coll, name) => {
      const known = parts.find(coll, name.id)
      if (known && !open.all.at(-1)?.block.fresh) open.see(coll, known)
      return known ? merge(known, { ...name, label: undefined }) : cx.add(coll, merge({}, name))
    },
    inside: () => open.all.at(-1)?.part,
    column: () => told.span.column,
    drop: parts.drop,
    until: (block) => open.until(block, told.span.column),
    enter: (part, block) => void open.all.push({ part, block, at: told.span, seen: [] }),
    later: (run) => void told.later.push([told.span, run]),
    report: (p, part) =>
      void told.problems.push(p.span ? p : { ...p, span: (part && parts.spanOf(part)) ?? told.span }),
    fail: (message) => {
      told.failed++
      cx.report(Problem.make("syntax", "", `line ${told.span.line}: ${message}`, { severity: "error" }))
      return undefined
    },
    failed: () => told.failed
  }
  return { ready, parts, open, told, cx }
}

/** Whether the line `said` ends a block, and then the sections in it too. */
const closes = ({ open, ready: { form } }: Text, said: string): boolean => {
  const last = Array.findLastIndex(open.all, (o) => o.block.close !== undefined).pipe(Option.getOrElse(() => 0))
  if ((form.ignoreCase ? String.toLowerCase(said) : said) !== open.all[last]?.block.close) return false
  while (open.all.length > last) open.leave()
  return true
}

/** Whether the lines of the innermost block's own body read what `lineOf` gives each. */
const inBody = ({ cx, open, ready }: Text, lineOf: (b: Body) => string): boolean => {
  const { block, part = {} } = open.all.at(-1) ?? {}
  return Array.some(block?.body ?? [], (b) => {
    const re = ready.regex(b, b.line.re)
    // In a line of many, a match with its last group is what is passed over.
    const got = b.many
      ? Array.filter([...String.matchAll(lineOf(b), re)], (g) => g.at(-1) === undefined)
      : Array.fromNullishOr(re.exec(lineOf(b)))
    Array.forEach(got, (g) => b.read(part, g.slice(1), cx))
    return got.length > 0
  })
}

/** Reads a line `t`; `line` is how it was written, which a problem quotes. */
const step = (text: Text, t: string, line = t): void => {
  const { cx, open, ready: { form, inTurn, regex } } = text
  const said = unended(t)
  const own = form.whole?.test(t) ? t : said
  const lineOf = (s: { readonly whole?: boolean | undefined }) => (s.whole ? t : own)
  if (open.all.length > 0 && (closes(text, said) || inBody(text, lineOf))) return
  const { block } = open.all.at(-1) ?? {}
  for (const s of block?.body && !block.holds ? [] : inTurn) {
    const got = regex(s, s.line.re).exec(lineOf(s))
    if (got && s.read(got.slice(1), cx) !== false) return
  }
  // Where no statement holds the comment a line ends in or the `;` round it, the line is read without them.
  const bare = String.replace(unnoted(said), /^[;\s]+/, "")
  if (bare !== t) return step(text, bare, line)
  const closing = Array.some(form.statements, (s) => s.close === said)
  cx.fail(closing ? `${said} closes no block` : `does not read: ${brief(line)}; expected ${form.expects}`)
}

/** Once every line is read: ends what is open, runs what waited, and puts each collection into the model in order. */
const finish = ({ cx, open, parts, ready, told }: Text): void => {
  const { form, holderOf, inOrder, kind, required } = ready
  for (let top = open.all.at(-1); top; top = open.all.at(-1)) {
    told.span = top.at
    if (top.block.close !== undefined) cx.fail(`the block opened here has no ${top.block.close}`)
    open.leave()
  }
  // A name that turned out to be a group's stood for no part of its own.
  for (const { key } of kind.collections) {
    const groups = Array.filter(holderOf(key)?.to ?? [], (c) => c !== key)
    if (groups.length > 0) cx.drop(key, (p) => Array.some(groups, (g) => cx.find(g, idOf(p)) !== undefined))
  }
  for (const [at, run] of told.later) {
    told.span = at
    run()
  }
  const found = Array.map(
    kind.collections,
    ({ key }) => [key, ordered(holderOf, key, parts.of, inOrder.includes(key))] as const
  )
  for (const [key, all] of found) {
    parts.sort(key, all)
    if (all.length > 0 || required.includes(key)) cx.model[key] = all
  }
  for (const s of form.statements) s.done?.(cx)
}

/** Reads a text into the fields of a model, with each part's span; what no line reads is a `syntax` problem. */
export const read = (kind: Kind, form: Form) => {
  const ready = prepared(kind, form)
  return (text: string, front: Fields = {}) => {
    const reading = textOf(ready, front)
    const { cx, parts, told } = reading
    let headed = false
    for (const l of form.lines(text)) {
      const t = String.trim(form.comments ? unnoted(l.text) : l.text)
      if (unended(t) === "" || String.startsWith(t, "%%")) continue
      told.span = spanOf(l)
      const got = headed ? null : ready.regex(form, ready.header.re).exec(unended(unnoted(t)))
      headed = true
      if (got) ready.header.read(cx.model, got.slice(1), cx)
      else step(reading, t)
    }
    finish(reading)
    const spanned = ({ key }: Part.Keying) =>
      [key, Array.map(partsOf(cx.model, key), (p) => parts.spanOf(p) ?? told.span)] as const
    return { model: cx.model, problems: told.problems, spans: new Map(Array.map(kind.collections, spanned)) }
  }
}

/** The parts of a collection that a group of the model holds; with no group, those that none holds. */
const heldIn = (kind: Kind, holderOf: Prepared["holderOf"], model: Fields) => {
  const holding = new Map(Array.map(kind.collections, ({ key }) => {
    const holder = holderOf(key)
    const ids = new Set(Array.map(Array.flatMap(holder?.to ?? [], (c) => partsOf(model, c)), (g) => g["id"]))
    const of = (p: Fields) => (holder && ids.has(p[holder.field]) ? p[holder.field] : undefined)
    return [key, grouped(partsOf(model, key), of)] as const
  }))
  return (coll: string, group: Fields | undefined): ReadonlyArray<Fields> =>
    // A group with no id holds nothing: no part can name it.
    group && group["id"] === undefined ? [] : holding.get(coll)?.get(group?.["id"]) ?? []
}

/** A form's statements in the order they are written: what no section holds comes before the first of them. */
const inPlace = ({ statements }: Form, holderOf: Prepared["holderOf"]): ReadonlyArray<Statement> => {
  const [early, after] = Array.span(statements, (s) => !s.sections)
  const sections = Array.flatMap(after, (s) => (s.sections ? [s.coll] : []))
  const loose = ({ coll = "", sections: own }: Statement) =>
    !own && Array.some(holderOf(coll)?.to ?? [], (c) => sections.includes(c))
  return [...early, ...Array.sortWith(after, (s) => !loose(s), Order.Boolean)]
}

/**
 * The parts a statement writes of a group, each with its collection: its own collection's, or both of two that are written
 * as they were read, each group where the first part it holds comes.
 */
const writtenBy = ({ statements }: Form, model: Fields, held: ReturnType<typeof heldIn>) => {
  const asRead = Array.dedupe(Array.flatMap(statements, (s) => (s.asRead && s.coll ? [s.coll] : [])))
  const [parts = "", groups = ""] = asRead
  const place = new Map(Array.flatMap(asRead, (c) => Array.map(partsOf(model, c), (p, i) => [p, i] as const)))
  const first = (g: Fields): number =>
    Math.min(...Array.map(held(parts, g), (p) => place.get(p) ?? 0), ...Array.map(held(groups, g), first))
  const of = (coll: string, all: ReadonlyArray<Fields>) => Array.map(all, (p) => [coll, p] as const)
  return ({ asRead, coll = "", mention }: Statement, group: Fields | undefined) => {
    if (!asRead) return of(coll, mention ? partsOf(model, coll) : held(coll, group))
    let rest = coll === parts ? held(parts, group) : []
    const before = Array.flatMap(coll === parts ? held(groups, group) : [], (g) => {
      const to = first(g)
      const [read, after] = Array.span(rest, (p) => to < Infinity && (place.get(p) ?? 0) < to)
      rest = after
      return [...of(parts, read), ...of(groups, [g])]
    })
    return [...before, ...of(parts, rest)]
  }
}

/** Writes a model's lines: the header, then each statement's lines in turn, a group's inside it. */
export const write = (kind: Kind, form: Form) => (model: Fields, report: Writing["report"]): string => {
  const holderOf = holdersOf(kind, form)
  const held = heldIn(kind, holderOf, model)
  const partsBy = writtenBy(form, model, held)
  const statements = inPlace(form, holderOf)
  const firsts = Array.dedupeWith(form.statements, (a, b) => a.coll === b.coll)
  const said = new Map(Array.map(firsts, ({ coll }) => [coll, Array.empty<Fields>()]))
  const out: Array<string> = []
  let depth = 0
  const put = ([coll, part]: readonly [string, Fields]): void => {
    if (Array.some(form.statements, (s) => s.coll === coll && s.part?.(part, at) === true)) said.get(coll)?.push(part)
  }
  const scope = (group: Fields | undefined): void => {
    for (const s of statements) {
      s.write?.(at, group)
      const { coll, mention } = s
      if (!coll || !firsts.includes(s)) continue
      if (mention && group) Array.forEach(held(coll, group), (p) => at.line(mention(p)))
      else Array.forEach(partsBy(s, group), put)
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
