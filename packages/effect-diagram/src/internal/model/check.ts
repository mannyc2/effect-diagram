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
import * as Part from "../../Part.ts"
import * as Problem from "../../Problem.ts"
import * as Plain from "../run/run.ts"
import * as Keys from "./keys.ts"
import * as PlainPatch from "./patch.ts"
import { problem } from "./problem.ts"

type Path = Keys.Path
type Codec<M> = Schema.Codec<M, unknown>
type PropPath = ReadonlyArray<PropertyKey>
type Budget = Partial<Plain.Limits> | undefined

export const format = /*#__PURE__*/ SchemaIssue.makeFormatterDefault()
const isCode = /*#__PURE__*/ Schema.is(Problem.CodeSchema)
const isPatch = /*#__PURE__*/ Schema.is(PlainPatch.Patch)
const decoder = (ast: SchemaAST.AST, options?: SchemaAST.ParseOptions) =>
  Schema.decodeUnknownResult(Schema.make<Schema.Codec<unknown, unknown>>(ast), options)

/** A literal's value, or every member's when a union is all literals; undefined otherwise. */
const literals = (ast: SchemaAST.AST): ReadonlyArray<unknown> | undefined => {
  if (ast._tag === "Literal") return [ast.literal]
  if (ast._tag !== "Union") return undefined
  const out = ast.types.flatMap((m) => (m._tag === "Literal" ? [m.literal] : []))
  return out.length === ast.types.length ? out : undefined
}

/**
 * The union member whose tag the value carries (s2-11), or the tag field and its choices when the value's tag is none
 * of them. A tag is a literal field every member has.
 */
const memberOf = (union: SchemaAST.Union, value: unknown) => {
  if (!Keys.isRec(value)) return undefined
  const members = union.types.map((ast) => {
    const tags = new Map<string, ReadonlyArray<unknown>>()
    for (const ps of ast._tag === "Objects" ? ast.propertySignatures : []) {
      const c = literals(ps.type)
      if (c) tags.set(String(ps.name), c)
    }
    return { ast, tags }
  })
  for (const key of members[0]?.tags.keys() ?? []) {
    if (!members.every((m) => m.tags.has(key))) continue
    const [hit, ...more] = members.filter((m) => m.tags.get(key)?.includes(value[key]))
    if (hit && more.length === 0) return { member: hit.ast, key }
    if (!hit) return { key, got: value[key], choices: members.flatMap((m) => m.tags.get(key) ?? []) }
  }
}

/** An error problem. */
export const error = (code: Problem.Problem["code"], at: string, message: string, more?: Partial<Problem.Problem>) =>
  problem(code, at, message, { severity: "error", ...more })

const invalid = (problems: ReadonlyArray<Problem.Problem>): Problem.DiagramError => {
  const [first = error("wrong-value", "", "the model did not decode"), ...rest] = problems
  return new Problem.DiagramError({ reason: new Problem.Invalid({ problems: [first, ...rest] }) })
}

/** A failed result with one `wrong-value` problem. */
export const wrong = (at: string, message: string) => Result.fail(invalid([error("wrong-value", at, message)]))

/**
 * A value none of the choices: the choices, and as the fix the nearest within `Keys.inReach` (a misspelling); past
 * it no fix, as a dangling name has no retarget there: a far choice is a guess.
 */
const choice = (at: string, value: unknown, choices: ReadonlyArray<unknown>): Problem.Problem => {
  const names = choices.map(String)
  const most = typeof value === "string" ? Math.max(1, Math.floor(value.length / 3)) : 0
  const near = typeof value === "string"
    ? Keys.inReach(value, Keys.nearest(value, names, undefined, most), most)
    : undefined
  const said = `${value === undefined ? "nothing" : Formatter.format(value)} is not one of ${names.join(", ")}`
  if (near === undefined) return error("wrong-value", at, said, { expected: names })
  const v = Keys.toJson(choices[names.indexOf(near)])
  const fix: PlainPatch.Patch = [{ op: "replace", path: at, value: v, description: `replaces it with ${near}` }]
  return error("wrong-value", at, `${said}; the nearest is ${near}`, { expected: names, fix })
}

const unexpectedKey = (issue: SchemaIssue.UnexpectedKey, path: PropPath, doc: unknown, at: string): Problem.Problem => {
  const name = String(path.at(-1))
  const parent = Keys.valueAt(doc, path.slice(0, -1))
  const known = issue.ast._tag === "Objects" ? issue.ast.propertySignatures.map((p) => String(p.name)) : []
  const near = Keys.nearest(name, known, undefined, 2)
  const ok = near !== undefined && Keys.distance(name, near, 2) <= 2 && Keys.isRec(parent) &&
    !Object.hasOwn(parent, near)
  const move: PlainPatch.Patch | undefined = ok
    ? [{ op: "remove", path: at }, {
      op: "add",
      path: at.slice(0, at.lastIndexOf("/") + 1) + Keys.escape(near),
      value: Keys.toJson(parent[name]),
      description: `moves ${name} to ${near}`
    }]
    : undefined
  const message = `${name} is not a field${ok ? `; did you mean ${near}?` : ""}`
  return problem("unknown-field", at, message, { expected: known, ...(move ? { fix: move } : {}) })
}

/** Flattens an issue into problems, each at its id-pointer. */
const fromIssue = (
  issue: SchemaIssue.Issue,
  doc: unknown,
  colls: ReadonlyArray<Keys.Coll>,
  strict = false
): Array<Problem.Problem> => {
  const out: Array<Problem.Problem> = []
  const memo = new Map<unknown, Path>()
  const at = (path: PropPath) => Keys.tokenPath(colls, doc, path, false, memo)
  const anyOf = (node: SchemaIssue.AnyOf, path: PropPath): void => {
    const value = Keys.valueAt(doc, path)
    const m = memberOf(node.ast, value)
    if (m) {
      if (!("member" in m)) return void out.push(choice(at([...path, m.key]), m.got, m.choices))
      const opts: SchemaAST.ParseOptions = strict ? { errors: "all", onExcessProperty: "error" } : { errors: "all" }
      const r = decoder(m.member, opts)(value)
      return Result.isFailure(r) ? walk(r.failure.issue, path) : undefined
    }
    const choices = literals(node.ast)
    if (choices) return void out.push(choice(at(path), value, choices))
    if (node.issues.length === 1 && node.issues[0]) return walk(node.issues[0], path)
    out.push(error("wrong-value", at(path), `matches none of the ${node.ast.types.length} kinds here`))
  }
  const walk = (node: SchemaIssue.Issue, path: PropPath): void => {
    switch (node._tag) {
      case "Pointer":
        return walk(node.issue, [...path, ...node.path])
      case "Composite":
        return void node.issues.forEach((i) => walk(i, path))
      case "Filter":
      case "Encoding":
        return walk(node.issue, path)
      case "AnyOf":
        return anyOf(node, path)
      case "MissingKey":
        return void out.push(error("missing-field", at(path), `${String(path.at(-1))} is required`))
      case "UnexpectedKey":
        return void out.push(unexpectedKey(node, path, doc, at(path)))
      case "InvalidValue": {
        const a: Keys.Rec = node.annotations ?? {}
        const { "diagram/code": c, "diagram/fix": f, "diagram/related": r, message: m } = a
        const more = { ...(isPatch(f) ? { fix: f } : {}), ...(Keys.isStrings(r) ? { related: r } : {}) }
        return void out.push(
          error(isCode(c) ? c : "wrong-value", at(path), typeof m === "string" ? m : format(node), more)
        )
      }
      case "InvalidType":
      case "OneOf":
      case "Forbidden": {
        const c = "ast" in node ? literals(node.ast) : undefined
        const p = c?.length
          ? choice(at(path), Keys.valueAt(doc, path), c)
          : error("wrong-value", at(path), format(node))
        return void out.push(p)
      }
      default:
        return node satisfies never
    }
  }
  walk(issue, [])
  return out
}

/**
 * What a dangling reference's removal takes: the smallest prefix of `inPart` that leaves `element` valid (an array
 * entry, record key, optional field, or optional container), or `[]` when the part itself must go.
 */
export const holder = (site: Part.RefSite, inPart: Path, tests?: Tests, element?: unknown): Path => {
  const deepest = site.at[site.at.length - 1] === "*" || site.optional
    ? inPart
    : inPart.slice(0, inPart.findLastIndex((t) => typeof t === "number") + 1)
  if (tests === undefined || element === undefined) return deepest
  for (let len = deepest.length; len > 0; len--) {
    const candidate = deepest.slice(0, len)
    if (!breaks(tests, site.from, element, [candidate])) return candidate
  }
  return []
}

/** Per collection, tests that an encoded element decodes as its kind: one per model member that declares it. */
export type Tests = ReadonlyMap<string, ReadonlyArray<(element: unknown) => boolean>>

const testsCache = /*#__PURE__*/ new WeakMap<SchemaAST.AST, Tests>()

export const elementTests = (schema: Schema.Top): Tests => {
  const known = testsCache.get(schema.ast)
  if (known) return known
  const out = new Map<string, Array<(element: unknown) => boolean>>()
  Keys.eachCollection(schema.ast, (key, arr) => {
    const list = out.get(key) ?? []
    for (const item of arr.rest) {
      const run = decoder(item)
      list.push((element) => Result.isSuccess(run(element)))
    }
    out.set(key, list)
  })
  testsCache.set(schema.ast, out)
  return out
}

/** Deduplicates paths and drops any path whose strict ancestor is also present, sorted descending for safe removal. */
export const prunePaths = (paths: Iterable<Path>): Array<Path> => {
  const unique = new Map<string, Path>()
  for (const p of paths) unique.set(Keys.pointer(p), p)
  return [...unique.values()]
    .filter((p) => !p.some((_, k) => k > 0 && unique.has(Keys.pointer(p.slice(0, k)))))
    .sort(Keys.descending)
}

/**
 * Whether removing paths inside an element breaks it: it decoded as its kind before and does not after. A reference
 * optional in one union member can be required in another, so a deep remove asks the element before it unsets.
 */
export const breaks = (tests: Tests, key: string, element: unknown, inner: ReadonlyArray<Path>): boolean => {
  const own = tests.get(key) ?? []
  if (!own.some((test) => test(element))) return false
  const ops: PlainPatch.Patch = prunePaths(inner).map((p) => ({ op: "remove", path: Keys.pointer(p) }))
  const after = PlainPatch.apply([], element, ops)
  return !("doc" in after && own.some((test) => test(after.doc)))
}

const peerCollections = (refs: Part.Catalog["refs"]): Map<string, Set<string>> => {
  const peers = new Map<string, Set<string>>()
  for (const r of refs) {
    if (r.to.length < 2) continue
    for (const a of r.to) {
      const s = peers.get(a) ?? new Set<string>()
      for (const b of r.to) if (b !== a) s.add(b)
      peers.set(a, s)
    }
  }
  return peers
}

/**
 * Duplicate ids (within a collection and across collections sharing a multi-collection `Part.ref([...])`) and
 * references that name no part, on raw or decoded input. A dangling name retargets to its nearest id only within
 * `reach` edits (by default a third of its length); past it, its fix is salvage's removal.
 */
const refProblems = (cat: Part.Catalog, doc: unknown, tests?: Tests, removals?: Array<Path>, reach?: number) => {
  const out: Array<Problem.Problem> = []
  const raw = Keys.collsOf(cat).map((c) => {
    const els = Keys.elementsOf(doc, c.key)
    const keys = Keys.keysOf(els, c)
    const own = keys.map((_, i) => typeof Keys.valueAt(els[i], [c.id]) === "string")
    return {
      c,
      keys,
      tokens: Keys.tokensOf(keys),
      own,
      ids: new Set(keys.filter((_, i) => own[i])),
      taken: new Set(keys)
    }
  })
  const [byKey, peers] = [new Map(raw.map((r) => [r.c.key, r])), peerCollections(cat.refs)]
  const named = new Map(
    raw.map(({ c, keys, tokens, own, ids, taken }, idx) => {
      const ps = [...(peers.get(c.key) ?? [])]
      const seen = new Set<string>()
      keys.forEach((k, i) => {
        // A reference names an id: a key by place (`#3`, `a->b`) moves when parts are removed or reordered.
        if (own[i]) {
          const prior = seen.has(k) ? "" : raw.slice(0, idx).find((p) => ps.includes(p.c.key) && p.ids.has(k))?.c.key
          if (prior !== undefined) {
            let n = 2
            while (taken.has(`${k}-${n}`) || ps.some((p) => byKey.get(p)?.taken.has(`${k}-${n}`))) n++
            const value = `${k}-${n}`
            const tok = tokens[i] ?? i
            const fix = [{
              op: "replace" as const,
              path: Keys.pointer([c.key, tok, c.id]),
              value,
              description: `renames the later ${k} to ${value}`
            }]
            taken.add(value)
            const msg = `${c.key} ${k} is already used${prior ? ` in ${prior}` : ""}`
            out.push(error("duplicate-id", Keys.pointer([c.key, tok]), msg, { fix }))
          }
        }
        seen.add(k)
      })
      return [c.key, { ids, keys, tokens, ends: c.ends }] as const
    })
  )
  for (const { site, e, i, path, v } of Keys.references(cat.refs, doc)) {
    if (typeof v !== "string" || site.to.some((t) => named.get(t)?.ids.has(v))) continue
    const from = named.get(site.from)
    const own = site.to.includes(site.from) ? from?.keys[i] : undefined
    const candidates = site.to.flatMap((t) => [...(named.get(t)?.ids ?? [])]).filter((c) => c !== own)
    const other = from?.ends?.find((f) => f !== path[0])
    const otherVal = other !== undefined ? Keys.valueAt(e, [other]) : undefined
    const avoid = typeof otherVal === "string" ? otherVal : undefined
    const most = reach ?? Math.max(1, Math.floor(v.length / 3))
    const fit = Keys.inReach(v, Keys.nearest(v, candidates, avoid, most), most)
    const tok = from?.tokens[i] ?? i
    const there = Keys.pointer([site.from, tok, ...path])
    const gone = holder(site, path, tests, e)
    removals?.push([site.from, i, ...gone])
    const unset = gone.length === path.length ? `unsets the reference to ${v}` : `removes what must name ${v}`
    const fix: PlainPatch.Operation = fit !== undefined
      ? { op: "replace", path: there, value: fit, description: `retargets ${v} to ${fit}, the nearest id` }
      : { op: "remove", path: Keys.pointer([site.from, tok, ...gone]), description: unset }
    const msg = `${site.at.filter((t) => t !== "*").join(".")} names ${v}, which is no part of ${site.to.join(" or ")}`
    out.push(error("dangling-ref", there, msg, { expected: candidates, fix: [fix] }))
  }
  return out
}

/** How many parts the input holds: every element of every collection. */
const parts = (cat: Part.Catalog, doc: unknown): number =>
  cat.collections.reduce((n, c) => n + Keys.elementsOf(doc, c.key).length, 0)

/** Fails `too-large` when `doc` holds more parts than `budget.maxParts`, else undefined. */
export const overParts = (cat: Part.Catalog, doc: unknown, budget?: Budget) => {
  const { maxParts } = Plain.limits(budget)
  const actual = parts(cat, doc)
  return actual > maxParts
    ? Result.fail(new Problem.DiagramError({ reason: new Problem.TooLarge({ limit: "parts", max: maxParts, actual }) }))
    : undefined
}

/** Encodes a model through its Schema, falling back to the input if encoding fails. */
export const encode = <M>(schema: Codec<M>, value: unknown): unknown => {
  const r = Schema.encodeUnknownResult(schema)(value)
  return Result.isSuccess(r) ? r.success : value
}

const tooLargeProblem = (max: number, actual: number) =>
  error("too-large", "", `the model has ${actual} parts, past the budget's ${max}`, { expected: max })

/** Flattens a `DiagramError` into its problems (including `too-large`). */
export const problemsOf = (e: Problem.DiagramError): ReadonlyArray<Problem.Problem> =>
  e.reason._tag === "TooLarge" ? [tooLargeProblem(e.reason.max, e.reason.actual)] : e.reason.problems

/** Decodes and checks: every problem, warnings included, and the model when it has no errors. */
export const inspect = <M>(schema: Codec<M>, doc: unknown, reach?: number) => {
  const cat = Part.catalog(schema)
  const strict = Schema.decodeUnknownResult(schema, { errors: "all", onExcessProperty: "error" })(doc)
  const out = Result.isFailure(strict) ? fromIssue(strict.failure.issue, doc, Keys.collsOf(cat), true) : []
  out.push(...refProblems(cat, doc, elementTests(schema), undefined, reach))
  if (out.some(Problem.isError)) return { model: undefined, problems: out }
  const loose = Result.isSuccess(strict) ? strict : Schema.decodeUnknownResult(schema)(doc)
  return { model: Result.isSuccess(loose) ? loose.success : undefined, problems: out }
}

/** The check: the model, or every error at once; past `maxParts`, `too-large`. */
export const check = <M>(schema: Codec<M>, doc: unknown, budget?: Budget) => {
  const over = overParts(Part.catalog(schema), doc, budget)
  if (over) return over
  const { model, problems } = inspect(schema, doc)
  return model !== undefined ? Result.succeed(model) : Result.fail(invalid(problems.filter(Problem.isError)))
}

/** Every problem; past `maxParts`, only `too-large`. */
export const problems = <M>(schema: Codec<M>, doc: unknown, budget?: Budget, reach?: number) => {
  const { maxParts } = Plain.limits(budget)
  const n = parts(Part.catalog(schema), doc)
  return n > maxParts ? { model: undefined, problems: [tooLargeProblem(maxParts, n)] } : inspect(schema, doc, reach)
}

/**
 * The largest drawable model: past `maxParts` the first parts in document order, duplicate ids renamed, references
 * that name nothing unset or their holders removed, then whatever still fails its Schema dropped, the smallest holder
 * first. Every problem found in the input is kept. `example` is the type's guide example.
 */
export const salvage = <M>(schema: Codec<M>, input: unknown, budget: Budget, example: unknown) => {
  const cat = Part.catalog(schema)
  const colls = Keys.collsOf(cat)
  const fallback = encode(schema, example)
  const empty: Keys.Rec = Keys.isRec(fallback)
    ? { ...fallback, ...Object.fromEntries(cat.collections.map((c) => [c.key, []])) }
    : {}
  const usable = Keys.isRec(input) && Keys.isJson(input)
  const w = PlainPatch.writer(colls, usable ? input : empty)
  const found: Array<Problem.Problem> = []
  if (!usable) {
    w.out.push({ op: "replace", path: "", value: Keys.toJson(empty) })
    const kind = input === null ? "null" : Array.isArray(input) ? "array" : typeof input
    const why = Keys.isRec(input) ? "the model is not plain finite JSON" : `expected a JSON object, got ${kind}`
    found.push(error("wrong-value", "", why))
  }
  const { maxParts } = Plain.limits(budget)
  const start = w.doc()
  const total = parts(cat, start)
  if (total > maxParts) {
    found.push(tooLargeProblem(maxParts, total))
    let left = maxParts
    // The first `maxParts` parts in document order: collections as the input lists them, elements in turn.
    for (const key of Keys.isRec(start) ? Object.keys(start) : []) {
      if (!colls.some((c) => c.key === key)) continue
      const elements = Keys.elementsOf(start, key)
      if (elements.length > left) w.push({ op: "replace", path: [key], value: Keys.toJson(elements.slice(0, left)) })
      left = Math.max(0, left - elements.length)
    }
  }
  if (usable) found.push(...inspect(schema, w.doc()).problems)
  for (const p of found) if (p.code === "duplicate-id") p.fix?.forEach(w.push)
  const tests = elementTests(schema)
  const dropDangling = (): boolean => {
    let dropped = false
    for (let round = 0; round < 100; round++) {
      const removals: Array<Path> = []
      refProblems(cat, w.doc(), tests, removals)
      if (removals.length === 0) break
      let applied = false
      for (const path of prunePaths(removals)) if (w.push({ op: "remove", path })) applied = true
      if (!applied) break
      dropped = true
    }
    return dropped
  }
  dropDangling()
  const repair = () => {
    for (let round = 0; round <= maxParts + 100; round++) {
      const doc = w.doc()
      const r = Schema.decodeResult(schema, { errors: "all" })(doc)
      if (Result.isSuccess(r)) {
        if (dropDangling()) continue
        return { model: r.success, applied: w.out, problems: found }
      }
      const leaves = fromIssue(r.failure.issue, doc, [])
      const leaf = leaves.find(Problem.isError) ?? leaves[0]
      const toks = Keys.tokens(leaf?.at ?? "")
      const path: Path = toks.map((t, i) => (Array.isArray(Keys.valueAt(doc, toks.slice(0, i))) ? Number(t) : t))
      const [head] = path
      // A loop is broken where it closes (the cycle's own fix); anything else drops its smallest holder.
      const inArray = leaf?.code === "cycle" ? path.length - 1 : path.findLastIndex((t) => typeof t === "number")
      const ok = inArray > 0
        ? w.push({ op: "remove", path: path.slice(0, inArray + 1) })
        : typeof head === "string" && Object.hasOwn(empty, head)
        // `add`, not `replace`: a field the input lacks takes the example's value too (a collection not yet written).
        ? w.push({ op: "add", path: [head], value: Keys.toJson(empty[head]) })
        : head !== undefined
        ? w.push({ op: "remove", path: [head] })
        : false
      if (!ok || Keys.same(w.doc(), doc)) break
    }
    const restart = (value: unknown) => [...w.out, { op: "replace" as const, path: "", value: Keys.toJson(value) }]
    for (const last of [empty, fallback]) {
      const r = Schema.decodeUnknownResult(schema)(last)
      if (Result.isSuccess(r)) return { model: r.success, applied: restart(last), problems: found }
    }
    if (Schema.is(schema)(example)) return { model: example, applied: restart(fallback), problems: found }
    // Unreachable for valid types: `Diagram.make` requires `guide.example: M`. Defect rather than returning invalid M.
    throw new Error("salvage: the type's guide example is no model of the type")
  }
  return repair()
}
