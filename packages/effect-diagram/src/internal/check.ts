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
import { type Operation, Patch } from "./patch.ts"
import * as Plain from "./run.ts"

type Path = Keys.Path
type Codec<M> = Schema.Codec<M, unknown>

const format = /*#__PURE__*/ SchemaIssue.makeFormatterDefault()
const isCode = /*#__PURE__*/ Schema.is(Problem.CodeSchema)
const isPatch = /*#__PURE__*/ Schema.is(Patch)
const isStrings = (u: unknown): u is ReadonlyArray<string> => Array.isArray(u) && u.every((x) => typeof x === "string")

/** Tokens by collection array, for one pass over a document that does not change meanwhile. */
type Memo = Map<unknown, ReadonlyArray<string | number>>

/** A path as a pointer, with a collection element's index replaced by its token against the raw input. */
const idPointer = (
  colls: ReadonlyArray<Keys.Coll>,
  doc: unknown,
  path: ReadonlyArray<PropertyKey>,
  memo?: Memo
): string => {
  const parts: Array<string | number> = path.map((p) => typeof p === "number" ? p : String(p))
  const [head, index] = parts
  const coll = colls.find((c) => c.key === head)
  const elements = Keys.isRec(doc) ? doc[String(head)] : undefined
  if (coll !== undefined && Array.isArray(elements) && typeof index === "number") {
    const tokens = memo?.get(elements) ?? Keys.tokensOf(Keys.keysOf(elements, coll))
    memo?.set(elements, tokens)
    parts[1] = tokens[index] ?? index
  }
  return Keys.pointer(parts)
}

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

/** A misspelt choice: the choices, and the nearest as the fix. */
const choice = (at: string, value: unknown, choices: ReadonlyArray<unknown>): Problem.Problem => {
  const names = choices.map(String)
  const near = (typeof value === "string" ? Keys.nearest(value, names) : undefined) ?? names[0] ?? ""
  return {
    code: "wrong-value",
    severity: "error",
    at,
    message: `${value === undefined ? "nothing" : Formatter.format(value)} is not one of ${
      names.join(", ")
    }; the nearest is ${near}`,
    expected: names,
    fix: [{
      op: "replace",
      path: at,
      value: Keys.toJson(choices[names.indexOf(near)]),
      description: `replaces it with ${near}`
    }]
  }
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
  const at = () => idPointer(colls, doc, path, memo)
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
      if (m !== undefined) return void out.push(choice(idPointer(colls, doc, [...path, m.key], memo), m.got, m.choices))
      const [only, ...others] = issue.issues
      if (only !== undefined && others.length === 0) return fromIssue(only, path, doc, colls, out, memo)
      return void out.push({
        code: "wrong-value",
        severity: "error",
        at: at(),
        message: `matches none of the ${issue.ast.types.length} kinds here`
      })
    }
    case "MissingKey":
      return void out.push({
        code: "missing-field",
        severity: "error",
        at: at(),
        message: `${String(path[path.length - 1])} is required`
      })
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
      const a: { readonly [key: string]: unknown } = issue.annotations ?? {}
      const code = a["diagram/code"]
      const fix = a["diagram/fix"]
      const related = a["diagram/related"]
      return void out.push({
        code: isCode(code) ? code : "wrong-value",
        severity: "error",
        at: at(),
        message: typeof a["message"] === "string" ? a["message"] : format(issue),
        ...(isPatch(fix) ? { fix } : {}),
        ...(isStrings(related) ? { related } : {})
      })
    }
    default: {
      const ast = "ast" in issue ? issue.ast : undefined
      const choices = (ast === undefined ? undefined : literals(ast)) ?? []
      out.push(
        choices.length > 0
          ? choice(at(), Keys.valueAt(doc, path), choices)
          : { code: "wrong-value", severity: "error", at: at(), message: format(issue) }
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
  const after = clone(element)
  if (!Keys.isRec(after) || !own.some((test) => test(element))) return false
  for (const path of [...inner].sort(Keys.descending)) removeAt(after, path)
  return !own.some((test) => test(after))
}

/** What a removal takes inside an element: `holder`, or the whole element (`[]`) when that would break it. */
const taking = (tests: Tests | undefined, key: string, element: unknown, site: Part.RefSite, path: Path): Path => {
  const inner = holder(site, path)
  return inner.length > 0 && tests !== undefined && breaks(tests, key, element, [inner]) ? [] : inner
}

/** Duplicate ids and references that name no part, on raw or decoded input. */
export const refProblems = (cat: Part.Catalog, doc: unknown, tests?: Tests): Array<Problem.Problem> => {
  if (!Keys.isRec(doc)) return []
  const colls = Keys.collsOf(cat)
  const ids = new Map<string, Set<string>>()
  const out: Array<Problem.Problem> = []
  for (const c of colls) {
    const elements = doc[c.key]
    if (!Array.isArray(elements)) continue
    const keys = Keys.keysOf(elements, c)
    const tokens = Keys.tokensOf(keys)
    const taken = new Set(keys)
    const seen = new Set<string>()
    keys.forEach((k, i) => {
      if (seen.has(k) && typeof Keys.valueAt(elements[i], [c.id]) === "string") {
        let n = 2
        while (taken.has(`${k}-${n}`)) n++
        taken.add(`${k}-${n}`)
        out.push({
          code: "duplicate-id",
          severity: "error",
          at: Keys.pointer([c.key, tokens[i] ?? i]),
          message: `${c.key} ${k} is already used`,
          fix: [{
            op: "replace",
            path: Keys.pointer([c.key, tokens[i] ?? i, c.id]),
            value: `${k}-${n}`,
            description: `renames the later ${k} to ${k}-${n}`
          }]
        })
      }
      seen.add(k)
    })
    ids.set(c.key, seen)
  }
  for (const site of cat.refs) {
    const elements = doc[site.from]
    const coll = colls.find((c) => c.key === site.from)
    if (coll === undefined || !Array.isArray(elements)) continue
    const keys = Keys.keysOf(elements, coll)
    const tokens = Keys.tokensOf(keys)
    elements.forEach((e, i) => {
      for (const [path, v] of Keys.reach(e, site.at)) {
        if (typeof v !== "string" || site.to.some((t) => ids.get(t)?.has(v))) continue
        const own = site.to.includes(site.from) ? keys[i] : undefined
        const candidates = site.to.flatMap((t) => [...(ids.get(t) ?? [])]).filter((c) => c !== own)
        const other = coll.ends?.find((f) => f !== path[0])
        const near = Keys.nearest(v, candidates, other === undefined ? undefined : String(Keys.valueAt(e, [other])))
        const there = Keys.pointer([site.from, tokens[i] ?? i, ...path])
        const gone = taking(tests, site.from, e, site, path)
        out.push({
          code: "dangling-ref",
          severity: "error",
          at: there,
          message: `${site.at.filter((t) => t !== "*").join(".")} names ${v}, which is no part of ${
            site.to.join(" or ")
          }`,
          expected: candidates,
          fix: near !== undefined
            ? [{ op: "replace", path: there, value: near, description: `retargets ${v} to ${near}, the nearest id` }]
            : [{
              op: "remove",
              path: Keys.pointer([site.from, tokens[i] ?? i, ...gone]),
              description: gone.length === path.length ? `unsets the reference to ${v}` : `removes what must name ${v}`
            }]
        })
      }
    })
  }
  return out
}

/** How many parts the input holds: every element of every collection. */
export const parts = (cat: Part.Catalog, doc: unknown): number =>
  cat.collections.reduce((n, c) => {
    const elements = Keys.isRec(doc) ? doc[c.key] : undefined
    return n + (Array.isArray(elements) ? elements.length : 0)
  }, 0)

export const tooLarge = (max: number, actual: number): Problem.DiagramError =>
  new Problem.DiagramError({ reason: new Problem.TooLarge({ limit: "parts", max, actual }) })

const tooLargeProblem = (max: number, actual: number): Problem.Problem => ({
  code: "too-large",
  severity: "error",
  at: "",
  message: `the model has ${actual} parts, past the budget's ${max}`,
  expected: max
})

export const invalid = (problems: ReadonlyArray<Problem.Problem>): Problem.DiagramError => {
  const [first = { code: "wrong-value", severity: "error", at: "", message: "the model did not decode" }, ...rest] =
    problems
  return new Problem.DiagramError({ reason: new Problem.Invalid({ problems: [first, ...rest] }) })
}

/** Decodes and checks: every problem, warnings included, and the model when it has no errors. */
export const inspect = <M>(
  schema: Codec<M>,
  doc: unknown
): { readonly model: M | undefined; readonly problems: Array<Problem.Problem> } => {
  const colls = Keys.collsOf(Part.catalog(schema))
  const out: Array<Problem.Problem> = []
  const strict = Schema.decodeUnknownResult(schema, { errors: "all", onExcessProperty: "error" })(doc)
  if (Result.isFailure(strict)) fromIssue(strict.failure.issue, [], doc, colls, out)
  out.push(...refProblems(Part.catalog(schema), doc, elementTests(schema)))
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
export const problems = <M>(schema: Codec<M>, doc: unknown, budget?: Partial<Plain.Limits>) => {
  const { maxParts } = Plain.limits(budget)
  const n = parts(Part.catalog(schema), doc)
  return n > maxParts ? { model: undefined, problems: [tooLargeProblem(maxParts, n)] } : inspect(schema, doc)
}

const removeAt = (doc: Keys.Rec, path: Path): void => {
  const parent = Keys.valueAt(doc, path.slice(0, -1).map(String))
  const last = path.at(-1)
  if (Array.isArray(parent)) parent.splice(Number(last), 1)
  else if (Keys.isRec(parent) && last !== undefined) Reflect.deleteProperty(parent, last)
}

const clone = (u: unknown): unknown => {
  try {
    return structuredClone(u)
  } catch {
    return undefined
  }
}

/** A deep copy of an object to change in place. */
const fresh = (rec: Keys.Rec): Keys.Rec => {
  const copy = clone(rec)
  return Keys.isRec(copy) ? copy : {}
}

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
  const copy = clone(input)
  const doc = Keys.isRec(copy) ? copy : fresh(empty)
  const applied: Array<Operation> = Keys.isRec(copy) ? [] : [{ op: "replace", path: "", value: Keys.toJson(doc) }]
  const found: Array<Problem.Problem> = []
  const remove = (path: Path) => {
    applied.push({ op: "remove", path: idPointer(colls, doc, path) })
    removeAt(doc, path)
  }
  const { maxParts } = Plain.limits(budget)
  let left = maxParts
  for (const key of Object.keys(doc)) {
    const elements = doc[key]
    if (!colls.some((c) => c.key === key) || !Array.isArray(elements)) continue
    if (elements.length > left) {
      if (found.length === 0) found.push(tooLargeProblem(maxParts, parts(cat, doc)))
      // From the end, so the tokens of what stays never change: one pass for the tokens, one splice.
      const coll = colls.find((c) => c.key === key)
      const tokens = coll === undefined ? [] : Keys.tokensOf(Keys.keysOf(elements, coll))
      for (let i = elements.length - 1; i >= left; i--) {
        applied.push({ op: "remove", path: Keys.pointer([key, tokens[i] ?? i]) })
      }
      elements.splice(left)
    }
    left -= elements.length
  }
  found.push(...inspect(schema, doc).problems)
  for (const p of refProblems(cat, doc)) {
    const op = p.code === "duplicate-id" ? p.fix?.[0] : undefined
    const resolved = op?.op === "replace" ? Keys.resolvePath(colls, doc, op.path) : undefined
    if (op?.op !== "replace" || resolved === undefined) continue
    const path = Keys.tokens(resolved)
    const target = Keys.valueAt(doc, path.slice(0, -1))
    const last = path.at(-1)
    if (last === undefined || !Keys.isRec(target)) continue
    Reflect.set(target, last, op.value)
    applied.push({ op: "replace", path: op.path, value: op.value })
  }
  for (let round = 0; round < 100; round++) {
    const dangling = danglingPaths(cat, doc, elementTests(schema))
    if (dangling.length === 0) break
    for (const path of dangling.sort(Keys.descending)) remove(path)
  }
  /** A pointer's tokens with each array index as a number. */
  const indexed = (path: ReadonlyArray<string>): Path =>
    path.map((t, i) => Array.isArray(Keys.valueAt(doc, path.slice(0, i))) ? Number(t) : t)
  for (let round = 0; round <= maxParts + 100; round++) {
    const r = Schema.decodeResult(schema, { errors: "all" })(doc)
    if (Result.isSuccess(r)) return { model: r.success, applied, problems: found }
    const leaves: Array<Problem.Problem> = []
    fromIssue(r.failure.issue, [], doc, [], leaves)
    const leaf = leaves.find(Problem.isError) ?? leaves[0]
    const path = Keys.tokens(leaf?.at ?? "")
    const [head] = path
    // A loop is broken where it closes (the cycle's own fix); anything else drops its smallest holder.
    const inArray = leaf?.code === "cycle"
      ? path.length - 1
      : path.findLastIndex((_, i) => Array.isArray(Keys.valueAt(doc, path.slice(0, i))))
    if (inArray > 0) remove(indexed(path.slice(0, inArray + 1)))
    else if (head !== undefined && Object.hasOwn(empty, head)) {
      Reflect.set(doc, head, clone(empty[head]))
      applied.push({ op: "replace", path: Keys.pointer([head]), value: Keys.toJson(empty[head]) })
    } else if (head !== undefined) remove([head])
    else break
  }
  for (const last of [empty, fallback]) {
    const r = Schema.decodeUnknownResult(schema)(last)
    if (Result.isSuccess(r)) {
      return {
        model: r.success,
        applied: [...applied, { op: "replace" as const, path: "", value: Keys.toJson(last) }],
        problems: found
      }
    }
  }
  if (Schema.is(schema)(example)) {
    return {
      model: example,
      applied: [...applied, { op: "replace" as const, path: "", value: Keys.toJson(fallback) }],
      problems: found
    }
  }
  throw new Error("salvage: the type's guide example is no model of the type")
}

/** The index paths a round of salvage removes: each dangling reference's holder. */
const danglingPaths = (cat: Part.Catalog, doc: Keys.Rec, tests: Tests): Array<Path> => {
  const colls = Keys.collsOf(cat)
  const out: Array<Path> = []
  for (const p of refProblems(cat, doc)) {
    if (p.code !== "dangling-ref") continue
    const [key, tok, ...inner] = Keys.tokens(p.at)
    const coll = colls.find((c) => c.key === key)
    const elements = key === undefined ? undefined : doc[key]
    if (key === undefined || tok === undefined || coll === undefined || !Array.isArray(elements)) continue
    const keys = Keys.keysOf(elements, coll)
    const index = /^\d+$/.test(tok) && !keys.includes(tok) ? Number(tok) : keys.indexOf(tok)
    const site = cat.refs.find((s) =>
      s.from === key && s.at.length === inner.length && s.at.every((a, i) => a === "*" || a === inner[i])
    )
    if (site === undefined || index < 0) continue
    const inPart: Path = inner.map((x, i) => site.at[i] === "*" ? Number(x) : x)
    out.push([key, index, ...taking(tests, key, elements[index], site, inPart)])
  }
  return out
}
