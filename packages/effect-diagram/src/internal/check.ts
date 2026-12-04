/**
 * Checks shared by `Diagram` (check, problems, salvage) and `Patch` (apply re-checks): Schema issues flattened to
 * problems with id-pointers, the catalog's duplicate and dangling id checks with their fixes, the part cap, and
 * salvage.
 */
import * as Formatter from "effect/Formatter"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import type * as SchemaAST from "effect/SchemaAST"
import * as SchemaIssue from "effect/SchemaIssue"
import * as Part from "../Part.ts"
import * as Problem from "../Problem.ts"
import * as Keys from "./keys.ts"
import * as PlainPatch from "./patch.ts"
import * as Plain from "./run.ts"

type Path = Keys.Path
type Codec<M> = Schema.Codec<M, unknown>

export const format = /*#__PURE__*/ SchemaIssue.makeFormatterDefault()
const isCode = /*#__PURE__*/ Schema.is(Problem.CodeSchema)
const isPatch = /*#__PURE__*/ Schema.is(PlainPatch.Patch)

/** Tokens by collection array, for one pass over a document that does not change meanwhile. */
type Memo = Map<unknown, Path>

/** A literal's value, or every member's when a union is all literals; undefined otherwise. */
const literals = (ast: SchemaAST.AST): ReadonlyArray<unknown> | undefined => {
  if (ast._tag === "Literal") return [ast.literal]
  if (ast._tag !== "Union") return undefined
  const out = ast.types.flatMap((m) => (m._tag === "Literal" ? [m.literal] : []))
  return out.length === ast.types.length ? out : undefined
}

/** The literal fields of an object member, by key: a union member's possible tags. */
const literalsOf = (ast: SchemaAST.AST): Map<string, ReadonlyArray<unknown>> => {
  const out = new Map<string, ReadonlyArray<unknown>>()
  if (ast._tag !== "Objects") return out
  for (const ps of ast.propertySignatures) {
    const choices = literals(ps.type)
    if (choices !== undefined) out.set(String(ps.name), choices)
  }
  return out
}

/**
 * The union member whose tag the value carries (s2-11), or the tag field and its choices when the value's tag is none
 * of them. A tag is a literal field every member has.
 */
const memberOf = (union: SchemaAST.Union, value: unknown) => {
  if (!Keys.isRec(value)) return undefined
  const members = union.types.map((ast) => ({ ast, tags: literalsOf(ast) }))
  for (const key of members[0]?.tags.keys() ?? []) {
    if (!members.every((m) => m.tags.has(key))) continue
    const [hit, ...more] = members.filter((m) => m.tags.get(key)?.includes(value[key]))
    if (hit !== undefined && more.length === 0) return { member: hit.ast, key }
    if (hit === undefined) return { key, got: value[key], choices: members.flatMap((m) => m.tags.get(key) ?? []) }
  }
  return undefined
}

/** An error problem. */
export const error = (code: Problem.Problem["code"], at: string, message: string, more?: Partial<Problem.Problem>) => ({
  code,
  severity: "error" as const,
  at,
  message,
  ...more
})

/** A failed result with one `wrong-value` problem. */
export const wrong = (at: string, message: string) => Result.fail(invalid([error("wrong-value", at, message)]))

/**
 * A value none of the choices: the choices, and as the fix the nearest within `Keys.inReach` (a misspelling); past
 * it no fix, as a dangling name has no retarget there: a far choice is a guess.
 */
const choice = (at: string, value: unknown, choices: ReadonlyArray<unknown>): Problem.Problem => {
  const names = choices.map(String)
  const near = typeof value === "string" ? Keys.inReach(value, Keys.nearest(value, names)) : undefined
  const said = `${value === undefined ? "nothing" : Formatter.format(value)} is not one of ${names.join(", ")}`
  if (near === undefined) return error("wrong-value", at, said, { expected: names })
  const value_ = Keys.toJson(choices[names.indexOf(near)])
  return error("wrong-value", at, `${said}; the nearest is ${near}`, {
    expected: names,
    fix: [{ op: "replace", path: at, value: value_, description: `replaces it with ${near}` }]
  })
}

/** Flattens an issue into problems, each at its id-pointer. */
const fromIssue = (
  issue: SchemaIssue.Issue,
  path: ReadonlyArray<PropertyKey>,
  doc: unknown,
  colls: ReadonlyArray<Keys.Coll>,
  out: Array<Problem.Problem>,
  memo: Memo = new Map()
): void => {
  const at = () => Keys.tokenPath(colls, doc, path, false, memo)
  switch (issue._tag) {
    case "Pointer":
      return fromIssue(issue.issue, [...path, ...issue.path], doc, colls, out, memo)
    case "Composite":
      for (const i of issue.issues) fromIssue(i, path, doc, colls, out, memo)
      return
    case "Filter":
    case "Encoding":
      return fromIssue(issue.issue, path, doc, colls, out, memo)
    case "AnyOf": {
      const value = Keys.valueAt(doc, path)
      const m = memberOf(issue.ast, value)
      if (m !== undefined && "member" in m) {
        const r = Schema.decodeUnknownResult(Schema.make<Schema.Codec<unknown, unknown>>(m.member), { errors: "all" })(
          value
        )
        return Result.isFailure(r) ? fromIssue(r.failure.issue, path, doc, colls, out, memo) : undefined
      }
      if (m !== undefined) {
        return void out.push(choice(Keys.tokenPath(colls, doc, [...path, m.key], false, memo), m.got, m.choices))
      }
      // A plain union of literals (`Schema.Literals`): no member to pick, the value is a choice.
      const choices = literals(issue.ast)
      if (choices !== undefined) return void out.push(choice(at(), value, choices))
      const [only, ...others] = issue.issues
      if (only !== undefined && others.length === 0) return fromIssue(only, path, doc, colls, out, memo)
      return void out.push(error("wrong-value", at(), `matches none of the ${issue.ast.types.length} kinds here`))
    }
    case "MissingKey":
      return void out.push(error("missing-field", at(), `${String(path.at(-1))} is required`))
    case "UnexpectedKey": {
      const name = String(path[path.length - 1])
      const parent = Keys.valueAt(doc, path.slice(0, -1))
      const known = issue.ast._tag === "Objects" ? issue.ast.propertySignatures.map((p) => String(p.name)) : []
      const near = Keys.nearest(name, known)
      const there = at()
      const movable = near !== undefined && Keys.distance(name, near) <= 2 && Keys.isRec(parent) && !(near in parent)
      return void out.push({
        code: "unknown-field",
        severity: "warning",
        at: there,
        message: movable ? `${name} is not a field; did you mean ${near}?` : `${name} is not a field`,
        expected: known,
        ...(movable
          ? {
            fix: [
              { op: "remove", path: there },
              {
                op: "add",
                path: there.slice(0, there.lastIndexOf("/") + 1) + Keys.escape(near),
                value: Keys.toJson(parent[name]),
                description: `moves ${name} to ${near}`
              }
            ]
          }
          : {})
      })
    }
    case "InvalidValue": {
      const { "diagram/code": code, "diagram/fix": fix, "diagram/related": related, message }: Keys.Rec =
        issue.annotations ?? {}
      return void out.push(
        error(isCode(code) ? code : "wrong-value", at(), typeof message === "string" ? message : format(issue), {
          ...(isPatch(fix) ? { fix } : {}),
          ...(Keys.isStrings(related) ? { related } : {})
        })
      )
    }
    default: {
      const ast = "ast" in issue ? issue.ast : undefined
      const choices = (ast === undefined ? undefined : literals(ast)) ?? []
      out.push(
        choices.length > 0 ? choice(at(), Keys.valueAt(doc, path), choices) : error("wrong-value", at(), format(issue))
      )
    }
  }
}

/**
 * What a dangling reference's removal takes: the entry of a list of ids, an optional field, or the nearest array
 * element that must hold it (the part itself when it sits on the part).
 */
export const holder = (site: Part.RefSite, inPart: Path): Path =>
  site.at[site.at.length - 1] === "*" || site.optional
    ? inPart
    : inPart.slice(0, inPart.findLastIndex((t) => typeof t === "number") + 1)

/** Per collection, tests that an encoded element decodes as its kind: one per model member that declares it. */
export type Tests = ReadonlyMap<string, ReadonlyArray<(element: unknown) => boolean>>

const testsCache = /*#__PURE__*/ new WeakMap<SchemaAST.AST, Tests>()

export const elementTests = (schema: Schema.Top): Tests => {
  const known = testsCache.get(schema.ast)
  if (known !== undefined) return known
  const out = new Map<string, Array<(element: unknown) => boolean>>()
  const top = (ast: SchemaAST.AST): void => {
    if (ast._tag === "Suspend") return top(ast.thunk())
    if (ast._tag === "Union") return ast.types.forEach((t) => top(t))
    if (ast._tag !== "Objects") return
    for (const ps of ast.propertySignatures) {
      if (ps.type.annotations?.["diagram/collection"] === undefined || ps.type._tag !== "Arrays") continue
      const tests = out.get(String(ps.name)) ?? []
      for (const item of ps.type.rest) {
        const decode = Schema.decodeUnknownResult(Schema.make<Schema.Codec<unknown, unknown>>(item))
        tests.push((element) => Result.isSuccess(decode(element)))
      }
      out.set(String(ps.name), tests)
    }
  }
  top(schema.ast)
  testsCache.set(schema.ast, out)
  return out
}

/**
 * Whether removing paths inside an element breaks it: it decoded as its kind before and does not after. A reference
 * optional in one union member can be required in another, so a deep remove asks the element before it unsets.
 */
export const breaks = (tests: Tests, key: string, element: unknown, inner: ReadonlyArray<Path>): boolean => {
  const own = tests.get(key) ?? []
  const ops = [...inner].sort(Keys.descending).map((p): PlainPatch.Operation => ({
    op: "remove",
    path: Keys.pointer(p)
  }))
  const after = PlainPatch.apply([], element, ops)
  return own.some((test) => test(element)) && !("doc" in after && own.some((test) => test(after.doc)))
}

/** What a removal takes inside an element: `holder`, or the whole element (`[]`) when that would break it. */
const taking = (tests: Tests | undefined, key: string, element: unknown, site: Part.RefSite, path: Path): Path => {
  const inner = holder(site, path)
  return inner.length > 0 && tests !== undefined && breaks(tests, key, element, [inner]) ? [] : inner
}

/**
 * Duplicate ids and references that name no part, on raw or decoded input. A dangling name retargets to its nearest id
 * only within `reach` edits (by default `Keys.inReach`'s, a third of its length); past it, its fix is salvage's removal.
 */
export const refProblems = (cat: Part.Catalog, doc: unknown, tests?: Tests, removals?: Array<Path>, reach?: number) => {
  const colls = Keys.collsOf(cat)
  const out: Array<Problem.Problem> = []
  const named = new Map<string, { readonly ids: Set<string>; readonly keys: Array<string>; readonly tokens: Path }>()
  for (const c of colls) {
    const elements = Keys.elementsOf(doc, c.key)
    const keys = Keys.keysOf(elements, c)
    const tokens = Keys.tokensOf(keys)
    const taken = new Set(keys)
    const seen = new Set<string>()
    // A reference names an id: a key by place (`#3`, `a->b`) moves when parts are removed or reordered.
    const ids = new Set<string>()
    named.set(c.key, { ids, keys, tokens })
    keys.forEach((k, i) => {
      const own = typeof Keys.valueAt(elements[i], [c.id]) === "string"
      if (own) ids.add(k)
      if (seen.has(k) && own) {
        let n = 2
        while (taken.has(`${k}-${n}`)) n++
        const value = `${k}-${n}`
        const path = Keys.pointer([c.key, tokens[i] ?? i, c.id])
        const fix = [{ op: "replace" as const, path, value, description: `renames the later ${k} to ${value}` }]
        taken.add(value)
        out.push(error("duplicate-id", Keys.pointer([c.key, tokens[i] ?? i]), `${c.key} ${k} is already used`, { fix }))
      }
      seen.add(k)
    })
  }
  for (const { site, e, i, path, v } of Keys.references(cat.refs, doc)) {
    if (typeof v !== "string" || site.to.some((t) => named.get(t)?.ids.has(v))) continue
    const own = site.to.includes(site.from) ? named.get(site.from)?.keys[i] : undefined
    const candidates = site.to.flatMap((t) => [...(named.get(t)?.ids ?? [])]).filter((c) => c !== own)
    const other = colls.find((c) => c.key === site.from)?.ends?.find((f) => f !== path[0])
    const near = Keys.nearest(v, candidates, other === undefined ? undefined : String(Keys.valueAt(e, [other])))
    const fit = Keys.inReach(v, near, reach)
    const token = named.get(site.from)?.tokens[i] ?? i
    const there = Keys.pointer([site.from, token, ...path])
    const gone = taking(tests, site.from, e, site, path)
    removals?.push([site.from, i, ...gone])
    const unset = gone.length === path.length ? `unsets the reference to ${v}` : `removes what must name ${v}`
    const fix: PlainPatch.Operation = fit !== undefined
      ? { op: "replace", path: there, value: fit, description: `retargets ${v} to ${fit}, the nearest id` }
      : { op: "remove", path: Keys.pointer([site.from, token, ...gone]), description: unset }
    const message = `${site.at.filter((t) => t !== "*").join(".")} names ${v}, which is no part of ${
      site.to.join(" or ")
    }`
    out.push(error("dangling-ref", there, message, { expected: candidates, fix: [fix] }))
  }
  return out
}

/** How many parts the input holds: every element of every collection. */
export const parts = (cat: Part.Catalog, doc: unknown): number =>
  cat.collections.reduce((n, c) => n + Keys.elementsOf(doc, c.key).length, 0)

export const tooLarge = (max: number, actual: number): Problem.DiagramError =>
  new Problem.DiagramError({ reason: new Problem.TooLarge({ limit: "parts", max, actual }) })

const tooLargeProblem = (max: number, actual: number): Problem.Problem =>
  error("too-large", "", `the model has ${actual} parts, past the budget's ${max}`, { expected: max })

export const invalid = (problems: ReadonlyArray<Problem.Problem>): Problem.DiagramError => {
  const [first = error("wrong-value", "", "the model did not decode"), ...rest] = problems
  return new Problem.DiagramError({ reason: new Problem.Invalid({ problems: [first, ...rest] }) })
}

/** Decodes and checks: every problem, warnings included, and the model when it has no errors. */
export const inspect = <M>(schema: Codec<M>, doc: unknown, reach?: number) => {
  const colls = Keys.collsOf(Part.catalog(schema))
  const out: Array<Problem.Problem> = []
  const strict = Schema.decodeUnknownResult(schema, { errors: "all", onExcessProperty: "error" })(doc)
  if (Result.isFailure(strict)) fromIssue(strict.failure.issue, [], doc, colls, out)
  out.push(...refProblems(Part.catalog(schema), doc, elementTests(schema), undefined, reach))
  if (out.some(Problem.isError)) return { model: undefined, problems: out }
  const loose = Result.isSuccess(strict) ? strict : Schema.decodeUnknownResult(schema)(doc)
  return { model: Result.isSuccess(loose) ? loose.success : undefined, problems: out }
}

/** The check: the model, or every error at once; past `maxParts`, `too-large`. */
export const check = <M>(
  schema: Codec<M>,
  doc: unknown,
  budget?: Partial<Plain.Limits>
): Result.Result<M, Problem.DiagramError> => {
  const { maxParts } = Plain.limits(budget)
  const n = parts(Part.catalog(schema), doc)
  if (n > maxParts) return Result.fail(tooLarge(maxParts, n))
  const { model, problems } = inspect(schema, doc)
  return model !== undefined ? Result.succeed(model) : Result.fail(invalid(problems.filter(Problem.isError)))
}

/** Every problem; past `maxParts`, only `too-large`. */
export const problems = <M>(schema: Codec<M>, doc: unknown, budget?: Partial<Plain.Limits>, reach?: number) => {
  const { maxParts } = Plain.limits(budget)
  const n = parts(Part.catalog(schema), doc)
  return n > maxParts ? { model: undefined, problems: [tooLargeProblem(maxParts, n)] } : inspect(schema, doc, reach)
}

/** A pointer's tokens, each array index as a number. */
const indexed = (doc: unknown, tokens: ReadonlyArray<string>): Path =>
  tokens.map((t, i) => (Array.isArray(Keys.valueAt(doc, tokens.slice(0, i))) ? Number(t) : t))

/**
 * The largest drawable model: past `maxParts` the first parts in document order, duplicate ids renamed, references
 * that name nothing unset or their holders removed, then whatever still fails its Schema dropped, the smallest holder
 * first. Every problem found in the input is kept. `example` is the type's guide example.
 */
export const salvage = <M>(
  schema: Codec<M>,
  input: unknown,
  budget: Partial<Plain.Limits> | undefined,
  example: unknown
) => {
  const cat = Part.catalog(schema)
  const colls = Keys.collsOf(cat)
  const encoded = Schema.encodeUnknownResult(schema)(example)
  const fallback = Result.isSuccess(encoded) ? encoded.success : example
  const empty: Keys.Rec = Keys.isRec(fallback)
    ? { ...fallback, ...Object.fromEntries(cat.collections.map((c) => [c.key, []])) }
    : {}
  const usable = Keys.isRec(input) && Keys.isJson(input)
  const w = PlainPatch.writer(colls, usable ? input : empty)
  if (!usable) w.out.push({ op: "replace", path: "", value: Keys.toJson(empty) })
  const found: Array<Problem.Problem> = []
  const { maxParts } = Plain.limits(budget)
  let left = maxParts
  // The first `maxParts` parts in document order: collections as the input lists them, elements in turn.
  const start = w.doc()
  for (const key of Keys.isRec(start) ? Object.keys(start) : []) {
    const elements = colls.some((c) => c.key === key) ? Keys.elementsOf(w.doc(), key) : []
    if (elements.length > left) {
      if (found.length === 0) found.push(tooLargeProblem(maxParts, parts(cat, w.doc())))
      w.push({ op: "replace", path: [key], value: Keys.toJson(elements.slice(0, left)) })
    }
    left = Math.max(0, left - elements.length)
  }
  found.push(...inspect(schema, w.doc()).problems)
  for (const p of refProblems(cat, w.doc())) for (const op of p.code === "duplicate-id" ? p.fix ?? [] : []) w.push(op)
  for (let round = 0; round < 100; round++) {
    const removals: Array<Path> = []
    refProblems(cat, w.doc(), elementTests(schema), removals)
    const paths = new Map(removals.map((path) => [Keys.pointer(path), path]))
    for (const path of [...paths.values()].sort(Keys.descending)) w.push({ op: "remove", path })
    if (paths.size === 0) break
  }
  for (let round = 0; round <= maxParts + 100; round++) {
    const doc = w.doc()
    const r = Schema.decodeResult(schema, { errors: "all" })(doc)
    if (Result.isSuccess(r)) return { model: r.success, applied: w.out, problems: found }
    const leaves: Array<Problem.Problem> = []
    fromIssue(r.failure.issue, [], doc, [], leaves)
    const leaf = leaves.find(Problem.isError) ?? leaves[0]
    const path = indexed(doc, Keys.tokens(leaf?.at ?? ""))
    const [head] = path
    // A loop is broken where it closes (the cycle's own fix); anything else drops its smallest holder.
    const inArray = leaf?.code === "cycle" ? path.length - 1 : path.findLastIndex((t) => typeof t === "number")
    if (inArray > 0) w.push({ op: "remove", path: path.slice(0, inArray + 1) })
    else if (typeof head === "string" && Object.hasOwn(empty, head)) {
      // `add`, not `replace`: a field the input lacks takes the example's value too (a collection not yet written).
      w.push({ op: "add", path: [head], value: Keys.toJson(empty[head]) })
    } else if (head !== undefined) w.push({ op: "remove", path: [head] })
    else break
  }
  const restart = (value: unknown) => [...w.out, { op: "replace" as const, path: "", value: Keys.toJson(value) }]
  for (const last of [empty, fallback]) {
    const r = Schema.decodeUnknownResult(schema)(last)
    if (Result.isSuccess(r)) return { model: r.success, applied: restart(last), problems: found }
  }
  if (Schema.is(schema)(example)) return { model: example, applied: restart(fallback), problems: found }
  throw new Error("salvage: the type's guide example is no model of the type")
}
