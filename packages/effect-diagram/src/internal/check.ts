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
import type { Operation } from "./patch.ts"
import * as Plain from "./run.ts"

type Path = Keys.Path
type Codec<M> = Schema.Codec<M, unknown>

const format = /*#__PURE__*/ SchemaIssue.makeFormatterDefault()

/** An element's token in a pointer: its key when no earlier element shares it, else its index. */
const token = (keys: ReadonlyArray<string>, i: number): string | number =>
  keys.indexOf(keys[i]!) === i && !keys[i]!.startsWith("#") ? keys[i]! : i

/** A path as a pointer, with a collection element's index replaced by its key against the raw input. */
const idPointer = (colls: ReadonlyArray<Keys.Coll>, doc: unknown, path: ReadonlyArray<PropertyKey>): string => {
  const parts: Array<string | number> = path.map((p) => typeof p === "number" ? p : String(p))
  const coll = colls.find((c) => c.key === parts[0])
  const elements = Keys.isRec(doc) ? doc[String(parts[0])] : undefined
  if (coll !== undefined && Array.isArray(elements) && typeof parts[1] === "number") {
    parts[1] = token(Keys.keysOf(elements, coll), parts[1])
  }
  return Keys.pointer(parts)
}

/** The literal fields of an object member, by key: a union member's possible tags. */
const literalsOf = (ast: SchemaAST.AST): Map<string, ReadonlyArray<unknown>> => {
  const out = new Map<string, ReadonlyArray<unknown>>()
  if (ast._tag !== "Objects") return out
  for (const ps of ast.propertySignatures) {
    const t = ps.type
    if (t._tag === "Literal") out.set(String(ps.name), [t.literal])
    else if (t._tag === "Union" && t.types.every((m) => m._tag === "Literal")) {
      out.set(String(ps.name), t.types.map((m) => (m as SchemaAST.Literal).literal))
    }
  }
  return out
}

/**
 * The union member whose tag the value carries (s2-11), or the tag field and its choices when the value's tag is none
 * of them. A tag is a literal field every member has.
 */
const memberOf = (union: SchemaAST.Union, value: unknown) => {
  if (!Keys.isRec(value)) return undefined
  const tags = union.types.map(literalsOf)
  for (const key of tags[0]?.keys() ?? []) {
    if (!tags.every((t) => t.has(key))) continue
    const hits = union.types.filter((_, i) => tags[i]!.get(key)!.includes(value[key]))
    if (hits.length === 1) return { member: hits[0]!, key }
    if (hits.length === 0) return { key, choices: tags.flatMap((t) => t.get(key)!) }
  }
  return undefined
}

/** A misspelt choice: the choices, and the nearest as the fix. */
const choice = (at: string, value: unknown, choices: ReadonlyArray<unknown>): Problem.Problem => {
  const names = choices.map(String)
  const near = (typeof value === "string" ? Keys.nearest(value, names) : undefined) ?? names[0]!
  return {
    code: "wrong-value",
    severity: "error",
    at,
    message: `${value === undefined ? "nothing" : Formatter.format(value)} is not one of ${names.join(", ")}; the nearest is ${near}`,
    expected: names,
    fix: [{ op: "replace", path: at, value: choices[names.indexOf(near)] as Schema.Json, description: `replaces it with ${near}` }]
  }
}

/** Flattens an issue into problems, each at its id-pointer. */
const fromIssue = (
  issue: SchemaIssue.Issue,
  path: ReadonlyArray<PropertyKey>,
  doc: unknown,
  colls: ReadonlyArray<Keys.Coll>,
  out: Array<Problem.Problem>
): void => {
  const at = () => idPointer(colls, doc, path)
  switch (issue._tag) {
    case "Pointer":
      return fromIssue(issue.issue, [...path, ...issue.path], doc, colls, out)
    case "Composite":
      for (const i of issue.issues) fromIssue(i, path, doc, colls, out)
      return
    case "Filter":
    case "Encoding":
      return fromIssue(issue.issue, path, doc, colls, out)
    case "AnyOf": {
      const value = Keys.valueAt(doc, path)
      const m = memberOf(issue.ast, value)
      if (m !== undefined && "member" in m) {
        const r = Schema.decodeUnknownResult(Schema.make<Schema.Codec<unknown, unknown>>(m.member), { errors: "all" })(value)
        return Result.isFailure(r) ? fromIssue(r.failure.issue, path, doc, colls, out) : undefined
      }
      if (m !== undefined) return void out.push(choice(idPointer(colls, doc, [...path, m.key]), (value as Keys.Rec)[m.key], m.choices))
      if (issue.issues.length === 1) return fromIssue(issue.issues[0]!, path, doc, colls, out)
      return void out.push({ code: "wrong-value", severity: "error", at: at(), message: `matches none of the ${issue.ast.types.length} kinds here` })
    }
    case "MissingKey":
      return void out.push({ code: "missing-field", severity: "error", at: at(), message: `${String(path[path.length - 1])} is required` })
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
                value: parent[name] as Schema.Json,
                description: `moves ${name} to ${near}`
              }
            ]
          }
          : {})
      })
    }
    case "InvalidValue": {
      const a: Record<string, unknown> = issue.annotations ?? {}
      return void out.push({
        code: (a["diagram/code"] as Problem.Code | undefined) ?? "wrong-value",
        severity: "error",
        at: at(),
        message: typeof a["message"] === "string" ? a["message"] : format(issue),
        ...(a["diagram/fix"] === undefined ? {} : { fix: a["diagram/fix"] as ReadonlyArray<Operation> }),
        ...(a["diagram/related"] === undefined ? {} : { related: a["diagram/related"] as ReadonlyArray<string> })
      })
    }
    default: {
      const ast = "ast" in issue ? issue.ast : undefined
      const choices = ast?._tag === "Literal"
        ? [ast.literal]
        : ast?._tag === "Union" && ast.types.every((t) => t._tag === "Literal")
        ? ast.types.map((t) => (t as SchemaAST.Literal).literal)
        : []
      out.push(
        choices.length > 0 ? choice(at(), Keys.valueAt(doc, path), choices) : { code: "wrong-value", severity: "error", at: at(), message: format(issue) }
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

/** Duplicate ids and references that name no part, on raw or decoded input. */
export const refProblems = (cat: Part.Catalog, doc: unknown): Array<Problem.Problem> => {
  if (!Keys.isRec(doc)) return []
  const colls = Keys.collsOf(cat)
  const ids = new Map<string, Set<string>>()
  const out: Array<Problem.Problem> = []
  for (const c of colls) {
    const elements = doc[c.key]
    if (!Array.isArray(elements)) continue
    const keys = Keys.keysOf(elements, c)
    const taken = new Set(keys)
    const seen = new Set<string>()
    keys.forEach((k, i) => {
      if (seen.has(k) && typeof (elements[i] as Keys.Rec | undefined)?.[c.id] === "string") {
        let n = 2
        while (taken.has(`${k}-${n}`)) n++
        taken.add(`${k}-${n}`)
        out.push({
          code: "duplicate-id",
          severity: "error",
          at: Keys.pointer([c.key, i]),
          message: `${c.key} ${k} is already used`,
          fix: [{ op: "replace", path: Keys.pointer([c.key, i, c.id]), value: `${k}-${n}`, description: `renames the later ${k} to ${k}-${n}` }]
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
    elements.forEach((e, i) => {
      for (const [path, v] of Keys.reach(e, site.at)) {
        if (typeof v !== "string" || site.to.some((t) => ids.get(t)?.has(v))) continue
        const own = site.to.includes(site.from) ? keys[i] : undefined
        const candidates = site.to.flatMap((t) => [...(ids.get(t) ?? [])]).filter((c) => c !== own)
        const other = coll.ends?.find((f) => f !== path[0])
        const near = Keys.nearest(v, candidates, other === undefined ? undefined : String((e as Keys.Rec)[other]))
        const there = Keys.pointer([site.from, token(keys, i), ...path])
        const gone = holder(site, path)
        out.push({
          code: "dangling-ref",
          severity: "error",
          at: there,
          message: `${site.at.filter((t) => t !== "*").join(".")} names ${v}, which is no part of ${site.to.join(" or ")}`,
          expected: candidates,
          fix: near !== undefined
            ? [{ op: "replace", path: there, value: near, description: `retargets ${v} to ${near}, the nearest id` }]
            : [{
              op: "remove",
              path: Keys.pointer([site.from, token(keys, i), ...gone]),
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

export const invalid = (problems: ReadonlyArray<Problem.Problem>): Problem.DiagramError =>
  new Problem.DiagramError({
    reason: new Problem.Invalid({
      problems: (problems.length > 0
        ? problems
        : [{ code: "wrong-value", severity: "error", at: "", message: "the model did not decode" }]) as readonly [
          Problem.Problem,
          ...Array<Problem.Problem>
        ]
    })
  })

/** Decodes and checks: every problem, warnings included, and the model when it has no errors. */
export const inspect = <M>(schema: Codec<M>, doc: unknown): { readonly model: M | undefined; readonly problems: Array<Problem.Problem> } => {
  const colls = Keys.collsOf(Part.catalog(schema))
  const out: Array<Problem.Problem> = []
  const strict = Schema.decodeUnknownResult(schema, { errors: "all", onExcessProperty: "error" })(doc)
  if (Result.isFailure(strict)) fromIssue(strict.failure.issue, [], doc, colls, out)
  out.push(...refProblems(Part.catalog(schema), doc))
  if (out.some(Problem.isError)) return { model: undefined, problems: out }
  const loose = Result.isSuccess(strict) ? strict : Schema.decodeUnknownResult(schema)(doc)
  return { model: Result.isSuccess(loose) ? loose.success : undefined, problems: out }
}

/** The check: the model, or every error at once; past `maxParts`, `too-large`. */
export const check = <M>(schema: Codec<M>, doc: unknown, budget?: Partial<Plain.Limits>): Result.Result<M, Problem.DiagramError> => {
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
  const last = path[path.length - 1]!
  if (Array.isArray(parent)) parent.splice(Number(last), 1)
  else if (Keys.isRec(parent)) delete (parent as Record<string, unknown>)[last]
}

const clone = (u: unknown): unknown => {
  try {
    return structuredClone(u)
  } catch {
    return undefined
  }
}

/**
 * The largest drawable model: past `maxParts` the first parts in document order, duplicate ids renamed, references
 * that name nothing unset or their holders removed, then whatever still fails its Schema dropped, the smallest holder
 * first. Every problem found in the input is kept. `fallback` is the type's guide example, encoded.
 */
export const salvage = <M>(schema: Codec<M>, input: unknown, budget: Partial<Plain.Limits> | undefined, fallback: unknown) => {
  const cat = Part.catalog(schema)
  const colls = Keys.collsOf(cat)
  const empty: Keys.Rec = Keys.isRec(fallback) ? { ...fallback, ...Object.fromEntries(cat.collections.map((c) => [c.key, []])) } : {}
  const copy = clone(input)
  const doc: Record<string, unknown> = Keys.isRec(copy) ? copy as Record<string, unknown> : { ...empty }
  const applied: Array<Operation> = Keys.isRec(copy) ? [] : [{ op: "replace", path: "", value: empty as Schema.Json }]
  const found: Array<Problem.Problem> = []
  const remove = (path: Path) => {
    removeAt(doc, path)
    applied.push({ op: "remove", path: Keys.pointer(path) })
  }
  const { maxParts } = Plain.limits(budget)
  let left = maxParts
  for (const key of Object.keys(doc)) {
    const elements = doc[key]
    if (!colls.some((c) => c.key === key) || !Array.isArray(elements)) continue
    if (elements.length > left) {
      if (found.length === 0) found.push(tooLargeProblem(maxParts, parts(cat, doc)))
      for (let i = elements.length - 1; i >= left; i--) remove([key, i])
    }
    left -= elements.length
  }
  found.push(...inspect(schema, doc).problems)
  for (const p of refProblems(cat, doc)) {
    const op = p.code === "duplicate-id" ? p.fix?.[0] : undefined
    if (op?.op !== "replace") continue
    const path = Keys.tokens(op.path)
    ;(Keys.valueAt(doc, path.slice(0, -1)) as Record<string, unknown>)[path[path.length - 1]!] = op.value
    applied.push({ op: "replace", path: op.path, value: op.value })
  }
  for (let round = 0; round < 100; round++) {
    const dangling = danglingPaths(cat, doc)
    if (dangling.length === 0) break
    for (const path of dangling.sort(Keys.descending)) remove(path)
  }
  /** A pointer's tokens with each array index as a number. */
  const indexed = (path: ReadonlyArray<string>): Path =>
    path.map((t, i) => Array.isArray(Keys.valueAt(doc, path.slice(0, i))) ? Number(t) : t)
  for (let round = 0; round <= maxParts + 100; round++) {
    const r = Schema.decodeUnknownResult(schema, { errors: "all" })(doc)
    if (Result.isSuccess(r)) return { model: r.success, applied, problems: found }
    const leaves: Array<Problem.Problem> = []
    fromIssue(r.failure.issue, [], doc, [], leaves)
    const leaf = leaves.find(Problem.isError) ?? leaves[0]
    const path = Keys.tokens(leaf?.at ?? "")
    // A loop is broken where it closes (the cycle's own fix); anything else drops its smallest holder.
    const inArray = leaf?.code === "cycle" ? path.length - 1 : path.findLastIndex((_, i) => Array.isArray(Keys.valueAt(doc, path.slice(0, i))))
    if (inArray > 0) remove(indexed(path.slice(0, inArray + 1)))
    else if (path.length > 0 && path[0]! in empty) {
      doc[path[0]!] = clone(empty[path[0]!])
      applied.push({ op: "replace", path: Keys.pointer([path[0]!]), value: empty[path[0]!] as Schema.Json })
    } else if (path.length > 0) remove([path[0]!])
    else break
  }
  for (const last of [empty, fallback]) {
    const r = Schema.decodeUnknownResult(schema)(last)
    if (Result.isSuccess(r)) return { model: r.success, applied: [...applied, { op: "replace" as const, path: "", value: last as Schema.Json }], problems: found }
  }
  throw new Error("salvage: the type's guide example does not decode")
}

/** The index paths a round of salvage removes: each dangling reference's holder. */
const danglingPaths = (cat: Part.Catalog, doc: Keys.Rec): Array<Path> => {
  const colls = Keys.collsOf(cat)
  const out: Array<Path> = []
  for (const p of refProblems(cat, doc)) {
    if (p.code !== "dangling-ref") continue
    const t = Keys.tokens(p.at)
    const coll = colls.find((c) => c.key === t[0])
    const elements = doc[t[0]!]
    if (coll === undefined || !Array.isArray(elements)) continue
    const keys = Keys.keysOf(elements, coll)
    const index = /^\d+$/.test(t[1]!) && !keys.includes(t[1]!) ? Number(t[1]) : keys.indexOf(t[1]!)
    const site = cat.refs.find((s) => s.from === t[0] && s.at.length === t.length - 2 && s.at.every((a, i) => a === "*" || a === t[i + 2]))
    if (site === undefined || index < 0) continue
    const inPart: Path = t.slice(2).map((x, i) => site.at[i] === "*" ? Number(x) : x)
    out.push([t[0]!, index, ...holder(site, inPart)])
  }
  return out
}
