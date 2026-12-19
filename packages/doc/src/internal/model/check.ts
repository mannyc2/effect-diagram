/**
 * Checks shared by `Diagram` (check, problems, salvage) and `Patch` (apply re-checks): Schema issues flattened to
 * problems with id-pointers, the catalog's duplicate and dangling id checks with their fixes, the part cap, and
 * salvage.
 */
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Formatter from "effect/Formatter"
import { memoize, pipe } from "effect/Function"
import * as Iterable from "effect/Iterable"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import * as SchemaIssue from "effect/SchemaIssue"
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
const decoder = (ast: SchemaAST.AST, options?: SchemaAST.ParseOptions) =>
  Schema.decodeUnknownResult(Schema.make<Schema.Codec<unknown, unknown>>(ast), options)
const STRICT: SchemaAST.ParseOptions = { errors: "all", onExcessProperty: "error" }
const ALL: SchemaAST.ParseOptions = { errors: "all" }

/** A union member's decoders, each made once for each AST: loose, every error, and every error with no excess. */
const looseOf = /*#__PURE__*/ memoize((ast: SchemaAST.AST) => decoder(ast))
const allOf = /*#__PURE__*/ memoize((ast: SchemaAST.AST) => decoder(ast, ALL))
const strictOf = /*#__PURE__*/ memoize((ast: SchemaAST.AST) => decoder(ast, STRICT))

const literal = (ast: SchemaAST.AST): Option.Option<unknown> =>
  SchemaAST.isLiteral(ast) ? Option.some(ast.literal) : Option.none()

/** A literal's value, or every member's when a union is all literals. */
const literals = (ast: SchemaAST.AST): Option.Option<ReadonlyArray<unknown>> =>
  SchemaAST.isUnion(ast) ? Option.all(Array.map(ast.types, literal)) : Option.map(literal(ast), Array.of)

/** A path's last key, as text. */
const lastKey = (path: PropPath): string =>
  Option.match(Array.last(path), { onNone: () => "", onSome: (key) => globalThis.String(key) })

/** A union member's tags: each literal field, with its values. */
const tagsOf = (ast: SchemaAST.AST): ReadonlyMap<string, ReadonlyArray<unknown>> =>
  new Map(
    SchemaAST.isObjects(ast)
      ? Array.getSomes(Array.map(ast.propertySignatures, (ps) =>
        Option.map(literals(ps.type), (values) =>
          [globalThis.String(ps.name), values] as const)))
      : []
  )

/** The member of a tagged union a value is, or its tag field and the choices when its tag is none of them. */
type Tagged =
  | { readonly member: SchemaAST.AST; readonly key: string }
  | { readonly key: string; readonly got: unknown; readonly choices: ReadonlyArray<unknown> }

/**
 * The union member whose tag the value carries (s2-11), or the tag field and its choices when the value's tag is none
 * of them. A tag is a literal field every member has.
 */
const memberOf = (union: SchemaAST.Union, value: unknown): Option.Option<Tagged> => {
  if (!Keys.isRec(value)) return Option.none()
  const members = Array.map(union.types, (ast) => ({ ast, tags: tagsOf(ast) }))
  const keys = Option.match(Array.head(members), {
    onNone: (): Array<string> => [],
    onSome: (m) => Array.fromIterable(m.tags.keys())
  })
  return Array.findFirst(keys, (key): Option.Option<Tagged> => {
    if (!Array.every(members, (m) => m.tags.has(key))) return Option.none()
    const valuesOf = (m: (typeof members)[number]): ReadonlyArray<unknown> => m.tags.get(key) ?? []
    return Array.match(Array.filter(members, (m) => valuesOf(m).includes(value[key])), {
      onEmpty: () => Option.some({ key, got: value[key], choices: Array.flatMap(members, valuesOf) }),
      onNonEmpty: ([hit, ...more]) => (more.length === 0 ? Option.some({ member: hit.ast, key }) : Option.none())
    })
  })
}

/** An error problem. */
export const error = (code: Problem.Problem["code"], at: string, message: string, more?: Partial<Problem.Problem>) =>
  Problem.make(code, at, message, { severity: "error", ...more })

const invalid = (problems: Problems): Problem.DiagramError => {
  const [first = error("wrong-value", "", "the model did not decode"), ...rest] = problems
  return new Problem.DiagramError({ reason: new Problem.Invalid({ problems: [first, ...rest] }) })
}

/** A failed result with one `wrong-value` problem. */
export const wrong = (at: string, message: string) => Result.fail(invalid([error("wrong-value", at, message)]))

/**
 * A value none of the choices: the choices, and as the fix the nearest within `Keys.suggest`'s reach (a misspelling);
 * past it no fix, as a dangling name has no retarget there: a far choice is a guess.
 */
const choice = (at: string, value: unknown, choices: ReadonlyArray<unknown>): Problem.Problem => {
  const names = Array.map(choices, (c) => globalThis.String(c))
  const said = `${value === undefined ? "nothing" : Formatter.format(value)} is not one of ${Array.join(names, ", ")}`
  const near = Predicate.isString(value) ? Keys.suggest(value, names) : Option.none<string>()
  return Option.match(near, {
    onNone: () => error("wrong-value", at, said, { expected: names }),
    onSome: (name) => {
      const to = Keys.toJson(choices[names.indexOf(name)])
      const fix: PlainPatch.Patch = [{ op: "replace", path: at, value: to, description: `replaces it with ${name}` }]
      return error("wrong-value", at, `${said}; the nearest is ${name}`, { expected: names, fix })
    }
  })
}

const unexpectedKey = (issue: SchemaIssue.UnexpectedKey, path: PropPath, doc: unknown, at: string): Problem.Problem => {
  const name = lastKey(path)
  const parent = Keys.valueAt(doc, Array.dropRight(path, 1))
  const known = SchemaAST.isObjects(issue.ast)
    ? Array.map(issue.ast.propertySignatures, (p) => globalThis.String(p.name))
    : []
  // Within two edits, and not a field the parent sets already: the move would overwrite it.
  const near = Option.filter(
    Keys.suggest(name, known, { most: 2 }),
    (n) => Keys.isRec(parent) && !Record.has(parent, n)
  )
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

/** A failed filter's problem: the code, message, fix and related parts its annotations give, else `wrong-value`. */
const invalidValue = (node: SchemaIssue.InvalidValue, at: string): Problem.Problem => {
  const a: Keys.Rec = node.annotations ?? {}
  const { "diagram/code": c, "diagram/fix": f, "diagram/related": r, message: m } = a
  const more = { ...(isPatch(f) ? { fix: f } : {}), ...(Keys.isStrings(r) ? { related: r } : {}) }
  return error(isCode(c) ? c : "wrong-value", at, typeof m === "string" ? m : format(node), more)
}

/** An issue's kinds, matched by tag (exhaustive); taken from the proxy once, here, not built again for each node. */
const { $match: matchIssue } = /*#__PURE__*/ Data.taggedEnum<SchemaIssue.Issue>()

/** Flattens an issue into problems, each at its id-pointer. */
const fromIssue = (
  issue: SchemaIssue.Issue,
  doc: unknown,
  colls: ReadonlyArray<Keys.Coll>,
  strict = false
): Problems => {
  const memo = new Map<unknown, Path>()
  const at = (path: PropPath) => Keys.tokenPath(colls, doc, path, false, memo)
  const member = strict ? strictOf : allOf
  const anyOf = (node: SchemaIssue.AnyOf, path: PropPath): Problems => {
    const value = Keys.valueAt(doc, path)
    return Option.match(memberOf(node.ast, value), {
      onSome: (m): Problems =>
        "member" in m
          ? Result.match(member(m.member)(value), {
            onFailure: (e) => walk(e.issue, path),
            onSuccess: (): Problems => []
          })
          : [choice(at([...path, m.key]), m.got, m.choices)],
      onNone: () =>
        Option.match(literals(node.ast), {
          onSome: (choices): Problems => [choice(at(path), value, choices)],
          onNone: () =>
            node.issues.length === 1 && node.issues[0] !== undefined
              ? walk(node.issues[0], path)
              : [error("wrong-value", at(path), `matches none of the ${node.ast.types.length} kinds here`)]
        })
    })
  }
  /** A value of the wrong type or kind: the choices when the schema is literals, else the formatted issue. */
  const mismatch = (node: SchemaIssue.InvalidType | SchemaIssue.OneOf | SchemaIssue.Forbidden, path: PropPath) =>
    Option.match(Option.filter("ast" in node ? literals(node.ast) : Option.none(), Array.isReadonlyArrayNonEmpty), {
      onSome: (choices) => choice(at(path), Keys.valueAt(doc, path), choices),
      onNone: () => error("wrong-value", at(path), format(node))
    })
  const walk = (node: SchemaIssue.Issue, path: PropPath): Problems =>
    matchIssue(node, {
      Pointer: (n) => walk(n.issue, [...path, ...n.path]),
      Composite: (n) => Array.flatMap(n.issues, (i) => walk(i, path)),
      Filter: (n) => walk(n.issue, path),
      Encoding: (n) => walk(n.issue, path),
      AnyOf: (n) => anyOf(n, path),
      MissingKey: () => [error("missing-field", at(path), `${lastKey(path)} is required`)],
      UnexpectedKey: (n) => [unexpectedKey(n, path, doc, at(path))],
      InvalidValue: (n) => [invalidValue(n, at(path))],
      InvalidType: (n) => [mismatch(n, path)],
      OneOf: (n) => [mismatch(n, path)],
      Forbidden: (n) => [mismatch(n, path)]
    })
  return walk(issue, [])
}

/** A path's prefixes, shortest first: the path itself is the last. */
const prefixes = (path: Path): Array<Path> => Array.map(path, (_, i) => Array.take(path, i + 1))

/**
 * What a dangling reference's removal takes: the smallest prefix of `inPart` that leaves `element` valid (an array
 * entry, record key, optional field, or optional container), or `[]` when the part itself must go.
 */
export const holder = (site: Part.RefSite, inPart: Path, tests?: Tests, element?: unknown): Path => {
  const deepest: Path = Option.contains(Array.last(site.at), "*") || site.optional
    ? inPart
    : Option.match(Array.findLastIndex(inPart, Predicate.isNumber), {
      onNone: () => [],
      onSome: (i) => Array.take(inPart, i + 1)
    })
  if (tests === undefined || element === undefined) return deepest
  return pipe(
    Array.reverse(prefixes(deepest)),
    Array.findFirst((candidate) => !breaks(tests, site.from, element, [candidate])),
    Option.getOrElse((): Path => [])
  )
}

/** Per collection, tests that an encoded element decodes as its kind: one per model member that declares it. */
export type Tests = ReadonlyMap<string, ReadonlyArray<(element: unknown) => boolean>>

/** A model AST's tests, made once for each AST. */
const testsOf = /*#__PURE__*/ memoize((ast: SchemaAST.AST): Tests => {
  const out = new Map<string, Array<(element: unknown) => boolean>>()
  Keys.eachCollection(ast, (key, arr) => {
    const tests = Array.map(arr.rest, (item) => {
      const run = looseOf(item)
      return (element: unknown) => Result.isSuccess(run(element))
    })
    const known = out.get(key)
    if (known === undefined) out.set(key, tests)
    else known.push(...tests)
  })
  return out
})

export const elementTests = (schema: Schema.Top): Tests => testsOf(schema.ast)

type Decode<M> = (input: unknown) => Result.Result<M, Schema.SchemaError>

/**
 * A model Schema compiled once for every check of its documents (`compiled`): its catalog and collections, the
 * element tests, its decoders (strict: every error and no excess field; every error; loose, the first), its encoder
 * and guard. Each is what the checks made afresh on every call before; a plan is made once for each AST.
 */
export interface Compiled<M> {
  readonly cat: Part.Catalog
  readonly colls: ReadonlyArray<Keys.Coll>
  readonly tests: Tests
  readonly strict: Decode<M>
  readonly allErrors: Decode<M>
  readonly loose: Decode<M>
  readonly encode: (value: unknown) => Result.Result<unknown, Schema.SchemaError>
  readonly is: (u: unknown) => u is M
  /** The guide example encoded, and the empty document salvage starts from: made once for each example object. */
  readonly base: (example: unknown) => Base
}

/** What salvage falls back to: the example encoded, and that with every collection empty. */
interface Base {
  readonly fallback: unknown
  readonly empty: Keys.Rec
}

const compiledOf = /*#__PURE__*/ memoize((ast: SchemaAST.AST): Compiled<unknown> => {
  const schema = Schema.make<Codec<unknown>>(ast)
  const cat = Part.catalog(schema)
  const encodeResult = Schema.encodeUnknownResult(schema)
  const baseOf = (example: unknown): Base => {
    const fallback = Result.getOrElse(encodeResult(example), () => example)
    const empty: Keys.Rec = Keys.isRec(fallback)
      ? { ...fallback, ...Record.fromEntries(Array.map(cat.collections, (c) => [c.key, []] as const)) }
      : {}
    return { fallback, empty }
  }
  const bases = memoize((example: object) => baseOf(example))
  return {
    cat,
    colls: Keys.collsOf(cat),
    tests: testsOf(ast),
    strict: Schema.decodeUnknownResult(schema, STRICT),
    allErrors: Schema.decodeUnknownResult(schema, ALL),
    loose: Schema.decodeUnknownResult(schema),
    encode: encodeResult,
    is: Schema.is(schema),
    base: (example) => (Predicate.isObject(example) ? bases(example) : baseOf(example))
  }
})

/** A model Schema's plan (`Compiled`), made once for each AST: every check of its documents shares it. */
export const compiled = <M>(schema: Codec<M>): Compiled<M> =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- made from the AST alone, which is all a Schema decodes, encodes and catalogs by: its models are M
  compiledOf(schema.ast) as Compiled<M>

/** Deduplicates paths and drops any path whose strict ancestor is also present, sorted descending for safe removal. */
export const prunePaths = (paths: Iterable<Path>): Array<Path> => {
  const unique = new Map(Array.map(Array.fromIterable(paths), (p) => [Keys.pointer(p), p] as const))
  return pipe(
    Array.fromIterable(unique.values()),
    Array.filter((p) => !Array.some(Array.dropRight(prefixes(p), 1), (q) => unique.has(Keys.pointer(q)))),
    Array.sort(Keys.descending)
  )
}

/**
 * Whether removing paths inside an element breaks it: it decoded as its kind before and does not after. A reference
 * optional in one union member can be required in another, so a deep remove asks the element before it unsets.
 */
export const breaks = (tests: Tests, key: string, element: unknown, inner: ReadonlyArray<Path>): boolean => {
  const own = tests.get(key) ?? []
  if (!Array.some(own, (test) => test(element))) return false
  const ops = Array.map(prunePaths(inner), (p): PlainPatch.Operation => ({ op: "remove", path: Keys.pointer(p) }))
  const after = PlainPatch.apply([], element, ops)
  return !("doc" in after && Array.some(own, (test) => test(after.doc)))
}

/** One collection as the input holds it: each element's key and token, which keys are ids, and the keys taken. */
interface Keyed {
  readonly coll: Keys.Coll
  readonly keys: ReadonlyArray<string>
  readonly tokens: ReadonlyArray<string | number>
  readonly own: ReadonlyArray<boolean>
  readonly ids: ReadonlySet<string>
  /** Every key, and each new id a rename has taken. */
  readonly taken: Set<string>
}

const keyed = (colls: ReadonlyArray<Keys.Coll>, doc: unknown): Array<Keyed> =>
  Array.map(colls, (coll) => {
    const elements = Keys.elementsOf(doc, coll.key)
    const keys = Keys.keysOf(elements, coll)
    // A reference names an id: a key by place (`#3`, `a->b`) moves when parts are removed or reordered.
    const own = Array.map(elements, (e) => typeof Keys.valueAt(e, [coll.id]) === "string")
    const ids = new Set(Array.filter(keys, (_, i) => own[i] === true))
    return { coll, keys, tokens: Keys.tokensOf(keys), own, ids, taken: new Set(keys) }
  })

/** Per collection, the others a multi-collection `Part.ref([...])` names with it: their ids share one namespace. */
const peersOf = /*#__PURE__*/ memoize((cat: Part.Catalog): ReadonlyMap<string, ReadonlyArray<string>> => {
  const others = (key: string) =>
    Array.dedupe(Array.flatMap(cat.refs, (r) => (r.to.includes(key) ? Array.filter(r.to, (t) => t !== key) : [])))
  return new Map(Array.map(cat.collections, (c) => [c.key, others(c.key)] as const))
})

/** The first `id-n`, counting from 2, that is not `used`; the count has no end, so there is one. */
const freeName = (id: string, used: (name: string) => boolean): string =>
  pipe(
    Iterable.range(2),
    Iterable.map((n) => `${id}-${n}`),
    Iterable.findFirst((name) => !used(name)),
    Option.getOrElse(() => id)
  )

/**
 * Duplicate ids, within a collection and across the collections a multi-collection `Part.ref([...])` names together:
 * each later one's fix renames it to the first free `id-n`.
 */
const duplicates = (cat: Part.Catalog, all: ReadonlyArray<Keyed>): Problems =>
  Array.flatMap(all, (current, index) => {
    const { coll, keys, tokens, own, taken } = current
    const peers = peersOf(cat).get(coll.key) ?? []
    const isPeer = (k: Keyed) => peers.includes(k.coll.key)
    // Most collections share their ids with none.
    const shared = peers.length === 0 ? [] : Array.filter(all, isPeer)
    const earlier = Array.filter(Array.take(all, index), isPeer)
    const used = (name: string) => taken.has(name) || Array.some(shared, (k) => k.taken.has(name))
    /**
     * Where the id at `i` is used before it: `""` earlier in this collection (`tokensOf` gives its key only to the
     * first of equal keys), else the earlier collection that holds it; none for a key that is no id, or used first.
     */
    const usedBefore = (key: string, i: number): Option.Option<string> => {
      if (own[i] !== true) return Option.none()
      if (tokens[i] !== key) return Option.some("")
      return Option.map(Array.findFirst(earlier, (k) => k.ids.has(key)), (k) => k.coll.key)
    }
    // In document order: each rename takes its new id before the next is chosen.
    const rename = (key: string, i: number, where: string): Problem.Problem => {
      const value = freeName(key, used)
      taken.add(value)
      const token = tokens[i] ?? i
      const fix: PlainPatch.Patch = [{
        op: "replace",
        path: Keys.pointer([coll.key, token, coll.id]),
        value,
        description: `renames the later ${key} to ${value}`
      }]
      const inWhere = where === "" ? "" : ` in ${where}`
      return error("duplicate-id", Keys.pointer([coll.key, token]), `${coll.key} ${key} is already used${inWhere}`, {
        fix
      })
    }
    const renames = Array.map(keys, (key, i) => Option.map(usedBefore(key, i), (where) => rename(key, i, where)))
    return Array.getSomes(renames)
  })

type Reference = ReturnType<typeof Keys.references>[number]

/** A reference that names no part: its problem, and the index path salvage removes for it. */
interface Dangling {
  readonly problem: Problem.Problem
  readonly removal: Path
}

/**
 * References that name no part, on raw or decoded input. A dangling name retargets to its nearest id only within
 * `reach` edits (by default `Keys.suggest`'s: a third of its length, none for one letter); past it, its fix is
 * salvage's removal.
 */
const dangling = (
  refs: Part.Catalog["refs"],
  doc: unknown,
  all: ReadonlyArray<Keyed>,
  tests?: Tests,
  reach?: number,
  options?: { readonly suggest?: boolean | undefined }
): Array<Dangling> => {
  // Salvage takes only the removals: a retarget's nearest id is a search it never reads.
  const suggest = options?.suggest ?? true
  const byKey = new Map(Array.map(all, (k) => [k.coll.key, k] as const))
  const ids = (key: string): ReadonlySet<string> => byKey.get(key)?.ids ?? new Set()
  const isDangling = (ref: Reference): ref is Reference & { readonly v: string } => {
    const v = ref.v
    return typeof v === "string" && !Array.some(ref.site.to, (t) => ids(t).has(v))
  }
  return Array.map(Array.filter(Keys.references(refs, doc), isDangling), ({ site, e, i, path, v }): Dangling => {
    const from = Option.fromUndefinedOr(byKey.get(site.from))
    // A reference to its own collection does not retarget to the part that holds it.
    const itself = site.to.includes(site.from) ? Option.flatMap(from, (f) => Array.get(f.keys, i)) : Option.none()
    const candidates = Array.filter(
      Array.flatMap(site.to, (t) => Array.fromIterable(ids(t))),
      (c) => !Option.contains(itself, c)
    )
    // The id an edge's other end names loses ties: a retarget there makes a loop.
    const avoid = pipe(
      from,
      Option.flatMapNullishOr((f) => f.coll.ends),
      Option.flatMap((ends) => Array.findFirst(ends, (end) => end !== path[0])),
      Option.map((end) => Keys.valueAt(e, [end])),
      Option.filter(Predicate.isString)
    )
    const fit = suggest
      ? Keys.suggest(v, candidates, { avoid: Option.getOrUndefined(avoid), most: reach })
      : Option.none<string>()
    const tok = Option.getOrElse(Option.flatMap(from, (f) => Array.get(f.tokens, i)), () => i)
    const there = Keys.pointer([site.from, tok, ...path])
    const gone = holder(site, path, tests, e)
    const fix = Option.match(fit, {
      onSome: (to): PlainPatch.Operation => ({
        op: "replace",
        path: there,
        value: to,
        description: `retargets ${v} to ${to}, the nearest id`
      }),
      onNone: (): PlainPatch.Operation => ({
        op: "remove",
        path: Keys.pointer([site.from, tok, ...gone]),
        description: gone.length === path.length ? `unsets the reference to ${v}` : `removes what must name ${v}`
      })
    })
    const field = Array.join(Array.filter(site.at, (t) => t !== "*"), ".")
    const said = `${field} names ${v}, which is no part of ${Array.join(site.to, " or ")}`
    return {
      problem: error("dangling-ref", there, said, { expected: candidates, fix: [fix] }),
      removal: [site.from, i, ...gone]
    }
  })
}

/** Duplicate ids, then references that name no part. */
const refProblems = (cat: Part.Catalog, doc: unknown, tests?: Tests, reach?: number): Problems => {
  const all = keyed(Keys.collsOf(cat), doc)
  const refs = dangling(cat.refs, doc, all, tests, reach)
  return Array.appendAll(duplicates(cat, all), Array.map(refs, (d) => d.problem))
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
  Result.getOrElse(compiled(schema).encode(value), () => value)

/** A failure's reasons, told apart by tag; the guard is taken from the proxy once, here. */
const { $is: isReason } = /*#__PURE__*/ Data.taggedEnum<Problem.DiagramError["reason"]>()
const isTooLarge = /*#__PURE__*/ isReason("TooLarge")

const tooLargeProblem = (max: number, actual: number) =>
  error("too-large", "", `the model has ${actual} parts, past the budget's ${max}`, { expected: max })

/** Flattens a `DiagramError` into its problems (including `too-large`). */
export const problemsOf = (e: Problem.DiagramError): Problems =>
  isTooLarge(e.reason) ? [tooLargeProblem(e.reason.max, e.reason.actual)] : e.reason.problems

/** Decodes and checks: every problem, warnings included, and the model when it has no errors. */
export const inspect = <M>(schema: Codec<M>, doc: unknown, reach?: number) => {
  const plan = compiled(schema)
  const strict = plan.strict(doc)
  const problems = Array.appendAll(
    Result.match(strict, {
      onFailure: (e) => fromIssue(e.issue, doc, plan.colls, true),
      onSuccess: (): Problems => []
    }),
    refProblems(plan.cat, doc, plan.tests, reach)
  )
  if (Array.some(problems, Problem.isError)) return { model: undefined, problems }
  const loose = Result.isSuccess(strict) ? strict : plan.loose(doc)
  return { model: Result.getOrUndefined(loose), problems }
}

/** The check: the model, or every error at once; past `maxParts`, `too-large`. */
export const check = <M>(schema: Codec<M>, doc: unknown, budget?: Budget): Result.Result<M, Problem.DiagramError> =>
  Option.match(overParts(compiled(schema).cat, doc, budget), {
    onSome: (e) => Result.fail(e),
    onNone: () => {
      const { model, problems } = inspect(schema, doc)
      return model !== undefined ? Result.succeed(model) : Result.fail(invalid(Array.filter(problems, Problem.isError)))
    }
  })

/** Every problem; past `maxParts`, only `too-large`. */
export const problems = <M>(schema: Codec<M>, doc: unknown, budget?: Budget, reach?: number) =>
  Option.match(overParts(compiled(schema).cat, doc, budget), {
    onSome: (e) => ({ model: undefined, problems: problemsOf(e) }),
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
const trim = (w: Writer, cat: Part.Catalog, colls: ReadonlyArray<Keys.Coll>, maxParts: number): Problems => {
  const start = w.doc()
  const total = parts(cat, start)
  if (total <= maxParts) return []
  const listed = Array.filter(
    Keys.isRec(start) ? Record.keys(start) : [],
    (key) => Array.some(colls, (c) => c.key === key)
  )
  const [, cuts] = Array.mapAccum(listed, maxParts, (left, key) => {
    const elements = Keys.elementsOf(start, key)
    const cut = elements.length > left ? Option.some({ key, kept: Array.take(elements, left) }) : Option.none()
    return [Math.max(0, left - elements.length), cut] as const
  })
  Array.forEach(Array.getSomes(cuts), ({ key, kept }) => {
    w.push({ op: "replace", path: [key], value: Keys.toJson(kept) })
  })
  return [tooLargeProblem(maxParts, total)]
}

/** Removes what each dangling reference takes, round after round (100 at most); whether the first round removed any. */
const dropDangling = (w: Writer, cat: Part.Catalog, tests: Tests, rounds = 100): boolean => {
  const doc = w.doc()
  const all = keyed(Keys.collsOf(cat), doc)
  const removals = Array.map(dangling(cat.refs, doc, all, tests, undefined, { suggest: false }), (d) => d.removal)
  // Every removal is tried: `Array.some` would stop at the first that lands.
  const landed = Array.reduce(prunePaths(removals), false, (any, path) => w.push({ op: "remove", path }) || any)
  if (landed && rounds > 1) dropDangling(w, cat, tests, rounds - 1)
  return landed
}

/**
 * One repair of a document that fails its Schema: the first error's holder goes, where a loop closes (the cycle's own
 * fix), else the smallest array entry that holds it, else its top field. Whether the change landed.
 */
const dropLeaf = (w: Writer, doc: unknown, issue: SchemaIssue.Issue, empty: Keys.Rec): boolean => {
  const leaves = fromIssue(issue, doc, [])
  const leaf = Option.orElse(Array.findFirst(leaves, Problem.isError), () => Array.head(leaves))
  const tokens = Keys.tokens(Option.match(leaf, { onNone: () => "", onSome: (p) => p.at }))
  const path: Path = Array.map(
    tokens,
    (t, i) => (Array.isArray(Keys.valueAt(doc, Array.take(tokens, i))) ? globalThis.Number(t) : t)
  )
  const end = Option.exists(leaf, (p) => p.code === "cycle")
    ? Option.some(path.length - 1)
    : Array.findLastIndex(path, Predicate.isNumber)
  return pipe(
    Option.filter(end, Number.isGreaterThan(0)),
    Option.match({
      onSome: (i) => w.push({ op: "remove", path: Array.take(path, i + 1) }),
      onNone: () =>
        Option.match(Array.head(path), {
          onNone: () => false,
          // `add`, not `replace`: a field the input lacks takes the example's value too (a collection not yet written).
          onSome: (head) =>
            typeof head === "string" && Record.has(empty, head)
              ? w.push({ op: "add", path: [head], value: Keys.toJson(empty[head]) })
              : w.push({ op: "remove", path: [head] })
        })
    })
  )
}

/**
 * The largest drawable model: past `maxParts` the first parts in document order, duplicate ids renamed, references
 * that name nothing unset or their holders removed, then whatever still fails its Schema dropped, the smallest holder
 * first. Every problem found in the input is kept. `example` is the type's guide example.
 */
export const salvage = <M>(schema: Codec<M>, input: unknown, budget: Budget, example: unknown) => {
  const plan = compiled(schema)
  const { cat, colls, tests } = plan
  const { empty, fallback } = plan.base(example)
  const usable = Keys.isRec(input) && Keys.isJson(input)
  const w = PlainPatch.writer(colls, usable ? input : empty)
  if (!usable) w.out.push({ op: "replace", path: "", value: Keys.toJson(empty) })
  const { maxParts } = Kernel.limits(budget)
  const unusable = usable ? [] : [error("wrong-value", "", notModel(input))]
  const over = trim(w, cat, colls, maxParts)
  const found = [...unusable, ...over, ...(usable ? inspect(schema, w.doc()).problems : [])]
  const renames = Array.flatMap(found, (p) => (p.code === "duplicate-id" ? (p.fix ?? []) : []))
  Array.forEach(renames, (op) => {
    w.push(op)
  })
  dropDangling(w, cat, tests)
  const decode = plan.allErrors
  // A loop, not recursion: as many rounds as parts, one holder each, and a budget can allow many.
  for (let round = 0; round <= maxParts + 100; round++) {
    const doc = w.doc()
    const r = decode(doc)
    if (Result.isSuccess(r)) {
      if (dropDangling(w, cat, tests)) continue
      return { model: r.success, applied: w.out, problems: found }
    }
    if (!dropLeaf(w, doc, r.failure.issue, empty) || Keys.same(w.doc(), doc)) break
  }
  const restart = (value: unknown): Array<PlainPatch.Operation> => [
    ...w.out,
    { op: "replace", path: "", value: Keys.toJson(value) }
  ]
  const decodeLast = plan.loose
  return pipe(
    Array.findFirst(
      [empty, fallback],
      (last) =>
        Option.map(Result.getSuccess(decodeLast(last)), (model) => ({ model, applied: restart(last), problems: found }))
    ),
    Option.orElse(() =>
      plan.is(example)
        ? Option.some({ model: example, applied: restart(fallback), problems: found })
        : Option.none()
    ),
    // Unreachable for valid types: `Diagram.make` requires `guide.example: M`. Defect rather than returning invalid M.
    Option.getOrThrowWith(() => new Error("salvage: the type's guide example is no model of the type"))
  )
}
