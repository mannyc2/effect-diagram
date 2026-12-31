/**
 * Checks shared by `Diagram` (check, problems, salvage) and `Patch` (apply re-checks): Schema issues flattened to
 * problems with id-pointers, the catalog's duplicate and dangling id checks with their fixes, the part cap, and
 * salvage. Effect keeps an AST's parser and `Part.catalog` its catalog, so nothing here is kept from call to call.
 */
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Formatter from "effect/Formatter"
import { pipe } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import * as SchemaIssue from "effect/SchemaIssue"
import * as String from "effect/String"
import * as Kernel from "../../Kernel.ts"
import * as Part from "../../Part.ts"
import * as Problem from "../../Problem.ts"
import * as Keys from "./keys.ts"
import * as PlainPatch from "./patch.ts"

type Path = Keys.Path
type Codec<M> = Schema.Codec<M, unknown>
type PropPath = ReadonlyArray<PropertyKey>
type Budget = Partial<Kernel.Limits> | undefined
type Problems = ReadonlyArray<Problem.Problem>
type Writer = ReturnType<typeof PlainPatch.writer>

export const format = /*#__PURE__*/ SchemaIssue.makeFormatterDefault()
const isCode = /*#__PURE__*/ Schema.is(Problem.CodeSchema)
const isPatch = /*#__PURE__*/ Schema.is(PlainPatch.Patch)
const STRICT: SchemaAST.ParseOptions = { errors: "all", onExcessProperty: "error" }
const ALL: SchemaAST.ParseOptions = { errors: "all" }

const decoder = (ast: SchemaAST.AST, options?: SchemaAST.ParseOptions) =>
  Schema.decodeUnknownResult(Schema.make<Schema.Codec<unknown, unknown>>(ast), options)

/** A literal's value, or every member's when a union is all literals; else none. */
const literals = (ast: SchemaAST.AST): ReadonlyArray<unknown> => {
  const all = SchemaAST.isUnion(ast) ? ast.types : [ast]
  return Array.every(all, SchemaAST.isLiteral) ? Array.map(all, (t) => t.literal) : []
}

/** A union member's tags: each literal field, with its values. */
const tagsOf = (ast: SchemaAST.AST): ReadonlyMap<string, ReadonlyArray<unknown>> =>
  new Map(Array.flatMap(SchemaAST.isObjects(ast) ? ast.propertySignatures : [], (ps) => {
    const values = literals(ps.type)
    return values.length === 0 ? [] : [[globalThis.String(ps.name), values] as const]
  }))

/**
 * The member of a tagged union a value is, or no member when its tag is none of the choices; undefined when no tag
 * tells. A tag is a literal field every member has but the names among them, which no value with fields is.
 */
const memberOf = (union: SchemaAST.Union, value: unknown) => {
  if (!Keys.isRec(value)) return undefined
  const forms = Array.filter(union.types, (ast) => literals(ast).length === 0)
  const members = Array.map(forms, (ast) => ({ ast, tags: tagsOf(ast) }))
  for (const key of members[0]?.tags.keys() ?? []) {
    if (!Array.every(members, (m) => m.tags.has(key))) continue
    const hits = Array.filter(members, (m) => m.tags.get(key)?.includes(value[key]) === true)
    if (hits.length < 2) {
      return {
        key,
        member: hits[0]?.ast,
        choices: Array.flatMap(members, (m) => m.tags.get(key) ?? [])
      }
    }
  }
  return undefined
}

/** The names of an object Schema's fields; none for any other Schema. */
const fieldsOf = (ast: SchemaAST.AST): ReadonlyArray<string> =>
  Array.map(SchemaAST.isObjects(ast) ? ast.propertySignatures : [], (ps) => globalThis.String(ps.name))

/** An error problem. */
export const error = (code: Problem.Problem["code"], at: string, message: string, more?: Partial<Problem.Problem>) =>
  Problem.make(code, at, message, { severity: "error", ...more })

/** A failed result with one `wrong-value` problem. */
export const wrong = (at: string, message: string) => Result.fail(Problem.invalid([error("wrong-value", at, message)]))

/** A value as a message quotes it: its first letters, as who reads the message has the value. */
const shown = (value: unknown): string => {
  const said = value === undefined ? "nothing" : Formatter.format(value)
  return said.length > 80 ? `${String.slice(said, 0, 79)}…` : said
}

/** Names as a message lists them: a list too long to read by its first few, as `expected` holds them all. */
const listed = (names: ReadonlyArray<string>): string =>
  names.length > 16
    ? `${Array.join(Array.take(names, 8), ", ")} and ${names.length - 8} more`
    : Array.join(names, ", ")

/** Words that name one thing, here or in Mermaid, Graphviz and the chart libraries. */
const SAME: ReadonlyArray<ReadonlyArray<string>> = [
  ["label", "text", "name", "title", "caption"],
  ["from", "source", "src", "start"],
  ["to", "target", "dst", "destination", "end"],
  ["box", "rect", "rectangle", "square", "process"],
  ["diamond", "decision", "rhombus"],
  ["cylinder", "database", "db"],
  ["doc", "document"]
]

/**
 * The name that was meant: the nearest within `Keys.suggest`'s reach (a misspelling), else the only one that says the
 * same in other words (`SAME`). None past that, as a dangling name has no retarget there: a far name is a guess.
 */
const meant = (name: string, names: ReadonlyArray<string>, most?: number): Option.Option<string> =>
  Option.orElse(Keys.suggest(name, names, { most }), () =>
    pipe(
      Array.findFirst(SAME, (words) => words.includes(name)),
      Option.map((words) => Array.filter(names, (n) => words.includes(n))),
      Option.filter((here) => here.length === 1),
      Option.flatMap(Array.head)
    ))

/** A value none of the choices: the choices, and as the fix the one that was meant. */
const choice = (at: string, value: unknown, choices: ReadonlyArray<unknown>): Problem.Problem => {
  const names = Array.map(choices, (c) => globalThis.String(c))
  const said = `${shown(value)} is not one of ${listed(names)}`
  return Option.match(Predicate.isString(value) ? meant(value, names) : Option.none(), {
    onNone: () => error("wrong-value", at, said, { expected: names }),
    onSome: (name) =>
      error("wrong-value", at, `${said}; the nearest is ${name}`, {
        expected: names,
        fix: [{
          op: "replace",
          path: at,
          value: Keys.toJson(choices[names.indexOf(name)]),
          description: `replaces it with ${name}`
        }]
      })
  })
}

const unexpectedKey = (ast: SchemaAST.AST, name: string, parent: unknown, at: string): Problem.Problem => {
  const known = fieldsOf(ast)
  // Within two edits, and not a field the parent sets already: the move would overwrite it.
  const near = Option.filter(meant(name, known, 2), (n) => Keys.isRec(parent) && !Record.has(parent, n))
  return Option.match(near, {
    onNone: () => Problem.make("unknown-field", at, `${name} is not a field`, { expected: known }),
    onSome: (n) =>
      Problem.make("unknown-field", at, `${name} is not a field; did you mean ${n}?`, {
        expected: known,
        fix: [{ op: "remove", path: at }, {
          op: "add",
          path: Keys.pointer([...Array.dropRight(Keys.tokens(at), 1), n]),
          value: Keys.toJson(Keys.valueAt(parent, [name])),
          description: `moves ${name} to ${n}`
        }]
      })
  })
}

/**
 * A failed filter's problem: the code, message, fix and related parts its annotations give, else `wrong-value` and what
 * the filter expects, where it says that.
 */
const invalidValue = (node: SchemaIssue.InvalidValue, at: string, expected?: string): Problem.Problem => {
  const a: Keys.Rec = node.annotations ?? {}
  const { "diagram/code": c, "diagram/fix": f, "diagram/related": r, message: m } = a
  const more = { ...(isPatch(f) ? { fix: f } : {}), ...(Keys.isStrings(r) ? { related: r } : {}) }
  const words = expected === undefined || a["expected"] !== undefined ? format(node) : `Expected ${expected}`
  return error(isCode(c) ? c : "wrong-value", at, typeof m === "string" ? m : words, more)
}

/** A value that is none of a union's `kinds`, in words: Effect's own, or the fields of the objects it may be. */
const noKind = (node: SchemaIssue.AnyOf, kinds: ReadonlyArray<SchemaAST.AST>): string => {
  if (node.issues.length === 0) return format(node)
  const forms = Array.map(Array.filter(kinds, SchemaAST.isObjects), (t) => `{${Array.join(fieldsOf(t), ", ")}}`)
  const such = forms.length === 0 ? "" : `, such as ${Array.join(forms, " or ")}`
  return `matches none of the ${kinds.length} kinds here${such}`
}

/** An issue's kinds, matched by tag (exhaustive); taken from the proxy once, here, not built again for each node. */
const { $match: matchIssue } = /*#__PURE__*/ Data.taggedEnum<SchemaIssue.Issue>()

/** Flattens an issue into problems, each at its id-pointer; a tagged union's value is checked again as its member. */
const fromIssue = (
  issue: SchemaIssue.Issue,
  doc: unknown,
  colls: ReadonlyArray<Keys.Coll>,
  options: SchemaAST.ParseOptions
): Problems => {
  const memo = new Map<unknown, Path>()
  const at = (path: PropPath) => Keys.tokenPath(colls, doc, path, false, memo)
  /** A value of the wrong type or kind: the choices when the schema is literals, else as `otherwise` says it. */
  const mismatch = (ast: SchemaAST.AST | undefined, path: PropPath, otherwise: () => Problems): Problems => {
    const choices = ast === undefined ? [] : literals(ast)
    return choices.length === 0 ? otherwise() : [choice(at(path), Keys.valueAt(doc, path), choices)]
  }
  const formatted = (node: SchemaIssue.InvalidType | SchemaIssue.OneOf | SchemaIssue.Forbidden, path: PropPath) =>
    mismatch("ast" in node ? node.ast : undefined, path, () => [error("wrong-value", at(path), format(node))])
  /** The problems of the kind the value comes nearest to, the one with the fewest; none where two are as near. */
  const nearest = (kinds: ReadonlyArray<Problems>): Problems | undefined => {
    const [best, next] = Array.sortWith(kinds, (found) => found.length, Order.Number)
    return best?.length === next?.length && Array.some(best ?? [], Problem.isError) ? undefined : best
  }
  const anyOf = (node: SchemaIssue.AnyOf, path: PropPath): Problems => {
    const { ast, issues } = node
    const value = Keys.valueAt(doc, path)
    const as = (member: SchemaAST.AST): Problems =>
      Result.match(decoder(member, options)(value), { onFailure: (e) => walk(e.issue, path), onSuccess: () => [] })
    const tagged = memberOf(ast, value)
    if (tagged?.member !== undefined) return as(tagged.member)
    if (tagged !== undefined) {
      const tag = [...path, tagged.key]
      return [choice(at(tag), Keys.valueAt(doc, tag), tagged.choices)]
    }
    return mismatch(ast, path, () => {
      if (issues.length === 1 && issues[0] !== undefined) return walk(issues[0], path)
      // A field that may be left out takes `undefined`, which is no kind of value.
      const kinds = Array.filter(ast.types, (t) => !SchemaAST.isUndefined(t))
      const alike = kinds.length === 1 ? kinds : Array.filter(
        kinds,
        (t) => Keys.isRec(value) && Array.some(fieldsOf(t), (name) => Record.has(value, name))
      )
      return nearest(Array.map(alike, as)) ?? [error("wrong-value", at(path), noKind(node, kinds))]
    })
  }
  const walk = (node: SchemaIssue.Issue, path: PropPath): Problems => {
    const last = globalThis.String(path.at(-1) ?? "")
    return matchIssue(node, {
      Pointer: (n) => walk(n.issue, [...path, ...n.path]),
      Composite: (n) => Array.flatMap(n.issues, (i) => walk(i, path)),
      Filter: (n) =>
        Predicate.isTagged(n.issue, "InvalidValue")
          ? [invalidValue(n.issue, at(path), n.filter.annotations?.expected)]
          : walk(n.issue, path),
      Encoding: (n) => walk(n.issue, path),
      AnyOf: (n) => anyOf(n, path),
      MissingKey: () => [error("missing-field", at(path), `${last} is required`)],
      UnexpectedKey: (n) => [unexpectedKey(n.ast, last, Keys.valueAt(doc, Array.dropRight(path, 1)), at(path))],
      InvalidValue: (n) => [invalidValue(n, at(path))],
      InvalidType: (n) => formatted(n, path),
      OneOf: (n) => formatted(n, path),
      Forbidden: (n) => formatted(n, path)
    })
  }
  return walk(issue, [])
}

/** Whether an encoded element decodes as a part of collection `key`, in any member of the model that declares it. */
export type Decodes = (key: string, element: unknown) => boolean

/** A model Schema's `Decodes`. */
export const elementTests = (schema: Schema.Top): Decodes => {
  const tests = Array.flatMap(
    Keys.collectionsIn(schema.ast),
    ({ array, key }) => Array.map(array.rest, (item) => ({ key, decode: decoder(item) }))
  )
  return (key, element) => Array.some(tests, (t) => t.key === key && Result.isSuccess(t.decode(element)))
}

/** Deduplicates paths and drops any path whose strict ancestor is also present, sorted descending for safe removal. */
export const prunePaths = (paths: ReadonlyArray<Path>): Array<Path> => {
  const unique = new Map(Array.map(paths, (p) => [Keys.pointer(p), p] as const))
  const isInside = (p: Path) => Array.some(p, (_, i) => i > 0 && unique.has(Keys.pointer(Array.take(p, i))))
  return Array.sort(Array.filter(Array.fromIterable(unique.values()), (p) => !isInside(p)), Keys.descending)
}

/**
 * Whether removing paths inside an element breaks it: it decoded as its kind before and does not after. A reference
 * optional in one union member can be required in another, so a deep remove asks the element before it unsets.
 */
export const breaks = (decodes: Decodes, key: string, element: unknown, inner: ReadonlyArray<Path>): boolean => {
  if (!decodes(key, element)) return false
  const ops = Array.map(prunePaths(inner), (p): PlainPatch.Operation => ({ op: "remove", path: Keys.pointer(p) }))
  const after = PlainPatch.apply([], element, ops)
  return Result.isFailure(after) || !decodes(key, after.success.doc)
}

type Reference = ReturnType<typeof Keys.references>[number]

/**
 * What a reference's removal takes from the element that holds it: the smallest prefix of its path that leaves the
 * element valid (an array entry, record key, optional field, or optional container), or `[]` when the part itself
 * must go.
 */
export const holder = ({ e, path, site }: Reference, decodes: Decodes): Path => {
  const whole = site.optional || site.at.at(-1) === "*"
  const entry = Option.getOrElse(Array.findLastIndex(path, Predicate.isNumber), () => -1)
  for (let n = whole ? path.length : entry + 1; n > 0; n--) {
    const taken = Array.take(path, n)
    if (!breaks(decodes, site.from, e, [taken])) return taken
  }
  return []
}

/** One collection as the input holds it: each element's key and token, which keys are ids, and those ids. */
interface Keyed {
  readonly coll: Keys.Coll
  readonly keys: ReadonlyArray<string>
  readonly tokens: ReadonlyArray<string | number>
  readonly own: ReadonlyArray<boolean>
  readonly ids: ReadonlySet<string>
}

const keyed = (cat: Part.Catalog, doc: unknown): Array<Keyed> =>
  Array.map(Keys.collsOf(cat), (coll) => {
    const elements = Keys.elementsOf(doc, coll.key)
    const keys = Keys.keysOf(elements, coll)
    // A reference names an id: a key by place (`#3`, `a->b`) moves when parts are removed or reordered.
    const own = Array.map(elements, (e) => typeof Keys.valueAt(e, [coll.id]) === "string")
    const ids = new Set(Array.filter(keys, (_, i) => own[i] === true))
    return { coll, keys, tokens: Keys.tokensOf(keys), own, ids }
  })

/**
 * Duplicate ids, within a collection and across the collections a multi-collection `Part.ref([...])` names together:
 * each later one's fix renames it to the first free `id-n`.
 */
const duplicates = (cat: Part.Catalog, all: ReadonlyArray<Keyed>): Problems => {
  const taken = new Map(Array.map(all, (k) => [k.coll.key, new Set(k.keys)] as const))
  return Array.flatMap(all, ({ coll, keys, own, tokens }, index) => {
    // The collections whose ids share one namespace with this one's, itself among them.
    const peers = [coll.key, ...Array.flatMap(cat.refs, (r) => (r.to.includes(coll.key) ? r.to : []))]
    const used = (name: string) => Array.some(peers, (key) => taken.get(key)?.has(name) === true)
    const earlier = Array.filter(Array.take(all, index), (k) => peers.includes(k.coll.key))
    // In document order: each rename takes its new id before the next is chosen.
    return Array.flatMap(keys, (key, i): Problems => {
      const token = tokens[i] ?? i
      // `tokensOf` gives its key only to the first of equal keys.
      const other = Array.findFirst(earlier, (k) => token === key && k.ids.has(key))
      if (own[i] !== true || (token === key && Option.isNone(other))) return []
      let n = 2
      while (used(`${key}-${n}`)) n++
      const value = `${key}-${n}`
      taken.get(coll.key)?.add(value)
      const where = Option.match(other, { onNone: () => "", onSome: (k) => ` in ${k.coll.key}` })
      return [error("duplicate-id", Keys.pointer([coll.key, token]), `${coll.key} ${key} is already used${where}`, {
        fix: [{
          op: "replace",
          path: Keys.pointer([coll.key, token, coll.id]),
          value,
          description: `renames the later ${key} to ${value}`
        }]
      })]
    })
  })
}

const idsIn = (all: ReadonlyArray<Keyed>, to: ReadonlyArray<string>): Array<string> =>
  Array.flatMap(to, (key) => Array.flatMap(all, (k) => (k.coll.key === key ? [...k.ids] : [])))

/** The references that name no part, on raw or decoded input. */
const danglingIn = (cat: Part.Catalog, doc: unknown, all: ReadonlyArray<Keyed>) => {
  const isDangling = (ref: Reference): ref is Reference & { readonly v: string } => {
    const { site, v } = ref
    return typeof v === "string" && !Array.some(all, (k) => site.to.includes(k.coll.key) && k.ids.has(v))
  }
  return Array.filter(Keys.references(cat.refs, doc), isDangling)
}

/** How many ids a dangling name's problem lists, the nearest where there are more: each listed every id of the model. */
const LISTED = 20

/**
 * How many pairs of letters are compared for the ids nearest a model's dangling names, some 0.2 s of work: a thousand
 * names of eighty letters against as many ids took 13 s.
 */
const COMPARED = 5e7

/**
 * How many letters of ids are read to pass over those too far to compare, some 0.5 s of work. A model of 2,000 parts
 * named by file paths is under it: for both ends of a thousand edges, a thousand ids of sixty letters are 120 million.
 * Only longer ids go past it: of a thousand with a thousand letters each, 150 names have the nearest.
 */
const READ = 1.5e8

/**
 * Each reference that names no part. It retargets to its nearest id only within `reach` edits (by default
 * `Keys.suggest`'s: a third of its length, none for one letter); past it, its fix is salvage's removal. Past `COMPARED`
 * or `READ` a name is told with no ids and no fix, as a removal would be a guess: it gets them once those before it are
 * mended.
 */
const dangling = (cat: Part.Catalog, doc: unknown, all: ReadonlyArray<Keyed>, schema: Schema.Top, reach?: number) => {
  const refs = danglingIn(cat, doc, all)
  if (refs.length === 0) return []
  const decodes = elementTests(schema)
  const nearest = Keys.finder(LISTED, COMPARED, READ)
  return Array.map(refs, (ref): Problem.Problem => {
    const { e, i, path, site, v } = ref
    const from = Option.getOrUndefined(Array.findFirst(all, (k) => k.coll.key === site.from))
    // A reference to its own collection does not retarget to the part that holds it.
    const itself = site.to.includes(site.from) ? from?.keys[i] : undefined
    const candidates = Array.filter(idsIn(all, site.to), (id) => id !== itself)
    // The id an edge's other end names loses ties: a retarget there makes a loop.
    const avoid = pipe(
      Array.findFirst(from?.coll.ends ?? [], (end) => end !== path[0]),
      Option.map((end) => Keys.valueAt(e, [end])),
      Option.filter(Predicate.isString),
      Option.getOrUndefined
    )
    const part = [site.from, from?.tokens[i] ?? i]
    const there = Keys.pointer([...part, ...path])
    const field = Array.join(Array.filter(site.at, (t) => t !== "*"), ".")
    const said = `${field} names ${v}, which is no part of ${Array.join(site.to, " or ")}`
    const expected = nearest(v, candidates)
    if (Option.isNone(expected)) return error("dangling-ref", there, said)
    const near = Keys.suggest(v, expected.value, { avoid, most: reach })
    const fix = Option.match(near, {
      onSome: (to): PlainPatch.Operation => ({
        op: "replace",
        path: there,
        value: to,
        description: `retargets ${v} to ${to}, the nearest id`
      }),
      onNone: (): PlainPatch.Operation => {
        const gone = holder(ref, decodes)
        const description = gone.length === path.length ? `unsets the reference to ${v}` : `removes what must name ${v}`
        return { op: "remove", path: Keys.pointer([...part, ...gone]), description }
      }
    })
    return error("dangling-ref", there, said, { expected: expected.value, fix: [fix] })
  })
}

/** How many parts the input holds: every element of every collection. */
const parts = (cat: Part.Catalog, doc: unknown): number =>
  Number.sumAll(Array.map(cat.collections, (c) => Keys.elementsOf(doc, c.key).length))

/** The `too-large` error when `doc` holds more parts than `budget.maxParts`. */
export const overParts = (cat: Part.Catalog, doc: unknown, budget?: Budget): Option.Option<Problem.DiagramError> => {
  const { maxParts } = Kernel.limits(budget)
  const actual = parts(cat, doc)
  return actual > maxParts
    ? Option.some(new Problem.DiagramError({ reason: new Problem.TooLarge({ limit: "parts", max: maxParts, actual }) }))
    : Option.none()
}

/** Encodes a model through its Schema, falling back to the input if encoding fails. */
export const encode = <M>(schema: Codec<M>, value: unknown): unknown =>
  Result.getOrElse(Schema.encodeUnknownResult(schema)(value), () => value)

/** Where a model holds a value its Schema refuses: in a union, by every kind the value may be. */
const places = (issue: SchemaIssue.Issue): ReadonlyArray<PropPath> => {
  const each = (issues: ReadonlyArray<SchemaIssue.Issue>) => Array.flatMap(issues, places)
  const here = () => [[]]
  const inner = (node: { readonly issues: ReadonlyArray<SchemaIssue.Issue> }) =>
    node.issues.length === 0 ? here() : each(node.issues)
  return matchIssue(issue, {
    Pointer: (n) => Array.map(places(n.issue), (path) => [...n.path, ...path]),
    Encoding: (n) => places(n.issue),
    Filter: (n) => places(n.issue),
    Composite: inner,
    AnyOf: inner,
    MissingKey: () => [],
    UnexpectedKey: here,
    InvalidType: here,
    InvalidValue: here,
    Forbidden: here,
    OneOf: here
  })
}

/**
 * A model as its Schema reads it, by what the Schema says is wrong with it: a key that holds `undefined` where the
 * Schema refuses that is a key left out, as the models' types allow and as JSON writes it. One that may hold it stays.
 */
const written = (doc: unknown, issue: SchemaIssue.Issue): unknown => {
  const refused = Array.filter(places(issue), (path) => Keys.valueAt(doc, path) === undefined)
  return refused.length === 0 ? doc : Keys.unset(doc, refused)
}

/**
 * Decodes and checks: every problem, warnings included, and the model when it has no errors. A key that holds
 * `undefined` where none may be is a key left out (`written`).
 */
export const inspect = <M>(schema: Codec<M>, input: unknown, reach?: number) => {
  const cat = Part.catalog(schema)
  const decode = Schema.decodeUnknownResult(schema, STRICT)
  const first = decode(input)
  const doc = Result.isFailure(first) ? written(input, first.failure.issue) : input
  const strict = doc === input ? first : decode(doc)
  const all = keyed(cat, doc)
  const problems = [
    ...(Result.isFailure(strict) ? fromIssue(strict.failure.issue, doc, Keys.collsOf(cat), STRICT) : []),
    ...duplicates(cat, all),
    ...dangling(cat, doc, all, schema, reach)
  ]
  if (Array.some(problems, Problem.isError)) return { model: undefined, problems }
  const model = Result.isSuccess(strict) ? strict : Schema.decodeUnknownResult(schema, ALL)(doc)
  if (Result.isSuccess(model)) return { model: model.success, problems }
  // A part of the Schema refuses a key it doesn't know (`Motion.SpecSchema`): there an unknown field is the error.
  const refused = Array.map(fromIssue(model.failure.issue, doc, Keys.collsOf(cat), STRICT), (p) => p.at)
  const said = Array.map(problems, (p) => (refused.includes(p.at) ? { ...p, severity: "error" as const } : p))
  return { model: undefined, problems: said }
}

/** The check: the model, or every error at once; past `maxParts`, `too-large`. */
export const check = <M>(schema: Codec<M>, doc: unknown, budget?: Budget): Result.Result<M, Problem.DiagramError> =>
  Option.match(overParts(Part.catalog(schema), doc, budget), {
    onSome: (e) => Result.fail(e),
    onNone: () => {
      const { model, problems } = inspect(schema, doc)
      return model !== undefined
        ? Result.succeed(model)
        : Result.fail(Problem.invalid(Array.filter(problems, Problem.isError)))
    }
  })

/** Every problem; past `maxParts`, only `too-large`. */
export const problems = <M>(schema: Codec<M>, doc: unknown, budget?: Budget, reach?: number) =>
  Option.match(overParts(Part.catalog(schema), doc, budget), {
    onSome: ({ problems }) => ({ model: undefined, problems }),
    onNone: () => inspect(schema, doc, reach)
  })

/** Why input that is no plain JSON object is replaced whole. */
const notModel = (input: unknown): string => {
  if (Keys.isRec(input)) return "the model is not plain finite JSON"
  const kind = input === null ? "null" : Array.isArray(input) ? "array" : typeof input
  return `expected a JSON object, got ${kind}`
}

/**
 * Keeps the first `maxParts` parts of the writer's document, in document order (collections as the input lists them,
 * elements in turn): the `too-large` problem, when it held more.
 */
const trim = (w: Writer, cat: Part.Catalog, budget: Budget): Problems => {
  const doc = w.doc()
  const over = overParts(cat, doc, budget)
  if (Option.isNone(over)) return []
  let left = Kernel.limits(budget).maxParts
  for (const key of Keys.isRec(doc) ? Record.keys(doc) : []) {
    if (!Array.some(cat.collections, (c) => c.key === key)) continue
    const elements = Keys.elementsOf(doc, key)
    if (elements.length > left) w.push({ op: "replace", path: [key], value: Keys.toJson(Array.take(elements, left)) })
    left = Math.max(0, left - elements.length)
  }
  return over.value.problems
}

/** Removes what each dangling reference takes, round after round (100 at most); whether anything went. */
const dropDangling = (w: Writer, cat: Part.Catalog, decodes: Decodes): boolean => {
  for (let round = 0; round < 100; round++) {
    const doc = w.doc()
    const refs = danglingIn(cat, doc, keyed(cat, doc))
    const paths = prunePaths(Array.map(refs, (r): Path => [r.site.from, r.i, ...holder(r, decodes)]))
    if (Array.filter(paths, (path) => w.push({ op: "remove", path })).length === 0) return round > 0
  }
  return true
}

/** Whether an error is a value's own, of the wrong kind or missing, rather than a check's on the whole model. */
const isValue = ({ code }: Problem.Problem): boolean => code === "wrong-value" || code === "missing-field"

/**
 * Whether an error's own fix can't be wrong: it only takes something away. A value put in another's place is a guess,
 * as a dangling name's is: a step in a block that ended before it need not belong in the one open there.
 */
const isSure = ({ code, fix }: Problem.Problem): boolean =>
  code !== "dangling-ref" && Array.every(fix ?? [], ({ op }) => op === "remove")

/**
 * What goes from a document for one error: the value itself, or where there is none (a field that must be there) what
 * holds it; for a check's on the whole model, the field that closes a loop, else the smallest array entry that holds
 * its place.
 */
const goes = (doc: unknown, error: Problem.Problem): Path => {
  const tokens = Keys.tokens(error.at)
  const path = Array.map(
    tokens,
    (t, i) => (Array.isArray(Keys.valueAt(doc, Array.take(tokens, i))) ? globalThis.Number(t) : t)
  )
  if (isValue(error) || error.code === "cycle") {
    return Keys.valueAt(doc, path) === undefined ? Array.dropRight(path, 1) : path
  }
  return Array.take(path, 1 + Option.getOrElse(Array.findLastIndex(path, Predicate.isNumber), () => 0))
}

/** The rounds that mend a check's errors with care: its own fixes are taken, and its parts go one at a time. */
const CAREFUL = 10

/**
 * One round of repairs of a document that fails its Schema. Every wrong value goes, so a field that may be left out
 * goes alone, and one that may not takes what holds it the round after; a top field that must be there takes its value
 * in `empty`. Checks on the whole model run once every value is right: each error's own fix is taken where it is sure
 * (`isSure`), and where none applies the first error's part goes, as that may be all another part lacked: of two that
 * can't both be, one stays. After `CAREFUL` rounds half of the parts left go in each, so a model full of such errors
 * takes few rounds. Whether anything changed.
 */
const repair = (w: Writer, issue: SchemaIssue.Issue, empty: Keys.Rec, round: number): boolean => {
  const doc = w.doc()
  const errors = fromIssue(issue, doc, [], ALL)
  const checks = Array.filter(errors, (p) => !isValue(p))
  const values = Array.filter(errors, isValue)
  const fixes = Problem.fixes(Array.filter(checks, (p) => round < CAREFUL && isSure(p)))
  if (Array.filter(fixes, (op) => w.push(op)).length > 0) return true
  const due = [...values, ...Array.take(checks, round < CAREFUL ? 1 : Math.ceil(checks.length / 2))]
  // Each once: a type whose list may not be empty finds that value wrong too, and the example is all there is for it.
  const given = Array.map(w.out, ({ op, path }) => `${op} ${path}`)
  const lacking = Array.filter(Record.keys(empty), (key) => {
    const at = Keys.pointer([key])
    return Array.some(errors, (p) => p.at === at && Keys.valueAt(doc, [key]) === undefined) &&
      !Array.contains(given, `add ${at}`)
  })
  const ops = [
    ...Array.map(
      Array.filter(prunePaths(Array.map(due, (p) => goes(doc, p))), (path) => path.length > 0),
      (path) => ({ op: "remove" as const, path })
    ),
    ...Array.map(lacking, (key) => ({ op: "add" as const, path: [key], value: Keys.toJson(empty[key]) }))
  ]
  return Array.filter(ops, (op) => w.push(op)).length > 0
}

/** The operation that replaces a whole document. */
const whole = (value: unknown): PlainPatch.Operation => ({ op: "replace", path: "", value: Keys.toJson(value) })

/**
 * The largest drawable model: past `maxParts` the first parts in document order, duplicate ids renamed, references
 * that name nothing unset or their holders removed, then each value that still fails its Schema dropped, with what
 * holds it only where it must be there. Every problem found in the input is kept. A key that holds `undefined` is a key
 * left out, as `check` has it. `example` is the type's guide example.
 */
export const salvage = <M>(schema: Codec<M>, input: unknown, budget: Budget, example: unknown) => {
  const first = Schema.decodeUnknownResult(schema, ALL)(input)
  const given = Result.isFailure(first) ? written(input, first.failure.issue) : input
  const cat = Part.catalog(schema)
  const decodes = elementTests(schema)
  const fallback = encode(schema, example)
  const empty: Keys.Rec = Keys.isRec(fallback)
    ? { ...fallback, ...Record.fromIterableWith(cat.collections, (c) => [c.key, []]) }
    : {}
  const usable = Keys.isRec(given) && Keys.isJson(given)
  const w = PlainPatch.writer(Keys.collsOf(cat), usable ? given : empty)
  if (!usable) w.out.push(whole(empty))
  const { maxParts } = Kernel.limits(budget)
  const found = [
    ...(usable ? [] : [error("wrong-value", "", notModel(input))]),
    ...trim(w, cat, budget),
    ...(usable ? inspect(schema, w.doc()).problems : [])
  ]
  for (const op of Problem.fixes(Array.filter(found, (p) => p.code === "duplicate-id"))) w.push(op)
  dropDangling(w, cat, decodes)
  // A round takes every error, so a few do: one for each level a field is held at, and those of the whole model's checks.
  for (let round = 0; round <= maxParts + 100; round++) {
    const doc = w.doc()
    const r = Schema.decodeUnknownResult(schema, ALL)(doc)
    if (Result.isSuccess(r)) {
      if (dropDangling(w, cat, decodes)) continue
      return { model: r.success, applied: w.out, problems: found }
    }
    if (!repair(w, r.failure.issue, empty, round)) break
  }
  for (const last of [empty, fallback]) {
    const r = Schema.decodeUnknownResult(schema)(last)
    if (Result.isSuccess(r)) return { model: r.success, applied: [...w.out, whole(last)], problems: found }
  }
  // Unreachable for valid types: `Diagram.make` requires `guide.example: M`. Defect rather than returning invalid M.
  const model = pipe(
    Option.liftPredicate(example, Schema.is(schema)),
    Option.getOrThrowWith(() => new Error("salvage: the type's guide example is no model of the type"))
  )
  return { model, applied: [...w.out, whole(fallback)], problems: found }
}
