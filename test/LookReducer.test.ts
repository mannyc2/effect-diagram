// The look a figure adds, one Schema an agent writes, merged by one reducer (REWRITE.md at f57f40e5a, step 4): associative, with
// the empty look its identity on both sides, a reducer for every key, and an undefined that erases nothing, so a
// preset of a preset is the same look however it is grouped. A later list of forms replaces the earlier whole, since a
// form is chosen by its place in its list. A misspelt key fails to decode with the names listed.
import { describe, expect, it } from "@effect/vitest"
import { Arbitrary, Effect, Result, Schema } from "effect"
import { Look, Part, Problem } from "effect-diagram"
import * as Types from "effect-diagram/types"

const strict = { errors: "all", onExcessProperty: "error" } as const

/** Random looks from the Look Schema's own Arbitrary, the same on every run. */
const looks = (count: number, seed: string): ReadonlyArray<Look.Look> =>
  Effect.runSync(Arbitrary.sampleEffect(Arbitrary.schema(Look.Look), { count, seed, size: 6 }))

/** A look that says every key. */
const full: Look.Look = {
  layout: { ring: 0.6, band: 12 },
  rules: [{ select: "slice", set: { opacity: 0.5 } }],
  guides: { legend: { shown: false }, notes: [{ at: { slice: "Bought" }, words: "Most" }] },
  selections: { pin: { select: { slice: "Bought" } } },
  sort: { slice: [{ by: "value", desc: true }] },
  forms: [{ name: "phone", when: { below: 600 }, set: { guides: { legend: { shown: false } } } }]
}

/** The problems a look has under a Schema decoded strictly. */
const problemsOf = (schema: Schema.Codec<Look.Look, Look.Encoded>, value: unknown): ReadonlyArray<Problem.Problem> => {
  const decoded = Schema.decodeUnknownResult(schema)(value, strict)
  return Result.isSuccess(decoded) ? [] : Problem.fromIssue(decoded.failure.issue)
}

describe("Look.Reducer", () => {
  it("is associative over 100 random triples of looks", () => {
    const [a, b, c] = [looks(100, "look-a"), looks(100, "look-b"), looks(100, "look-c")]
    const broken = a.flatMap((one, at) => {
      const [two, three] = [b[at] ?? {}, c[at] ?? {}]
      const left = Look.combine(Look.combine(one, two), three)
      const right = Look.combine(one, Look.combine(two, three))
      return JSON.stringify(left) === JSON.stringify(right) ? [] : [at]
    })
    expect(broken).toEqual([])
  })

  it("has the empty look as its identity on both sides", () => {
    expect(Look.empty).toEqual({})
    for (const look of [full, ...looks(100, "look-identity")]) {
      expect(Look.combine(Look.empty, look)).toEqual(look)
      expect(Look.combine(look, Look.empty)).toEqual(look)
    }
    expect(Look.combineAll([])).toEqual(Look.empty)
  })

  it("has a reducer for every key of the Look, so none is dropped from a merge", () => {
    expect(Object.keys(Look.combine(full, Look.empty)).sort()).toEqual(Object.keys(Look.Look.fields).sort())
    expect(Object.keys(Look.combine(Look.empty, full)).sort()).toEqual(Object.keys(Look.Look.fields).sort())
  })

  it("erases nothing with an explicit undefined, of a key or of an option", () => {
    const none: Look.Look = { layout: undefined, rules: undefined, guides: undefined, selections: undefined, sort: undefined, forms: undefined }
    expect(Look.combine(full, none)).toStrictEqual(full)
    expect(Look.combine(none, full)).toStrictEqual(full)
    expect(Look.combine(full, { layout: { ring: undefined } }).layout).toStrictEqual({ ring: 0.6, band: 12 })
    expect(Look.combine(full, { sort: { slice: undefined } }).sort).toStrictEqual(full.sort)
  })

  it("merges each key by its own rule", () => {
    const later: Look.Look = {
      layout: { ring: 0.4 },
      rules: [{ select: "slice", set: { fill: "accent" } }],
      guides: { legend: { at: "below" }, label: { words: "{value}" }, notes: [{ at: { anchor: "center" }, words: "Hours" }] },
      selections: { pin: { select: { slice: "Other" } }, hover: { select: "slice" } },
      sort: { slice: [{ by: "label" }] },
      forms: [{ name: "wide", set: { layout: { ring: 0.8 } } }]
    }
    expect(Look.combine(full, later)).toStrictEqual({
      layout: { ring: 0.4, band: 12 },
      rules: [{ select: "slice", set: { opacity: 0.5 } }, { select: "slice", set: { fill: "accent" } }],
      guides: {
        legend: { shown: false, at: "below" },
        label: { words: "{value}" },
        notes: [{ at: { slice: "Bought" }, words: "Most" }, { at: { anchor: "center" }, words: "Hours" }]
      },
      selections: { pin: { select: { slice: "Other" } }, hover: { select: "slice" } },
      sort: { slice: [{ by: "label" }] },
      forms: [{ name: "wide", set: { layout: { ring: 0.8 } } }]
    })
    expect(Look.combine(full, { guides: { legend: { shown: true } } }).guides?.legend).toStrictEqual({ shown: true })
    expect(Look.combine(full, { forms: [] }).forms).toStrictEqual([])
    expect(Look.combineAll([full, later, { layout: { band: 4 } }])).toStrictEqual(Look.combine(Look.combine(full, later), { layout: { band: 4 } }))
  })

  it("is the same merge data-first and in a pipe", () => {
    expect(Look.combine({ layout: { ring: 0.4 } })(full)).toStrictEqual(Look.combine(full, { layout: { ring: 0.4 } }))
  })

  it("names each key in its record of reducers, so one left out fails to compile", () => {
    const without = (reducers: Omit<Look.Reducers, "sort">): Look.Reducers => {
      // @ts-expect-error A record of reducers without `sort` isn't a look's.
      const all: Look.Reducers = reducers
      return all
    }
    expect(without).toBeTypeOf("function")
  })
})

describe("Look", () => {
  it("fails a misspelt key, decoded strictly, with the look's keys listed", () => {
    const [problem, ...rest] = problemsOf(Look.Look, { rules: [], layot: {} })
    expect(rest).toEqual([])
    expect(problem).toMatchObject({ code: "unknown-key", path: "layot", fix: "Change the key to `\"layout\"`" })
    for (const key of ["layout", "rules", "guides", "selections", "sort", "forms"]) expect(problem?.what).toContain(`\`"${key}"\``)
    expect(Schema.decodeUnknownSync(Look.Look, strict)({ guides: { legend: false }, layout: { anything: 1 } })).toEqual({ guides: { legend: { shown: false } }, layout: { anything: 1 } })
  })

  it("decodes one type's look over its own parts, fields and layout options", () => {
    const parts = Part.fromSchema(Types.Pie.Model)
    const pie = Look.schemaOf(parts, Schema.Struct({ ring: Schema.optionalKey(Schema.Finite) }))
    const written = { layout: { ring: 0.6 }, rules: [{ select: { slice: "Bought" }, set: { fill: "accent" } }], sort: { slice: [{ by: "value", desc: true }] }, selections: { pin: { select: "slice" } } }
    expect(Schema.decodeUnknownSync(pie, strict)(written)).toEqual(written)
    expect(problemsOf(pie, { layout: { rign: 0.6 } })).toMatchObject([{ code: "unknown-key", path: "layout.rign", fix: "Change the key to `\"ring\"`" }])
    expect(problemsOf(pie, { rules: [{ select: { slise: "Bought" }, set: {} }] })).toMatchObject([{ code: "unknown-key", path: "rules[0].select.slise" }])
    expect(problemsOf(pie, { sort: { slise: [{ by: "value" }] } })).toMatchObject([{ code: "unknown-key", path: "sort.slise", fix: "Change the key to `\"slice\"`" }])
    expect(problemsOf(pie, { sort: { slice: [{ by: "valeu" }] } })).toMatchObject([{ path: "sort.slice[0].by" }])
    expect(problemsOf(pie, { selections: { pin: { select: { slise: "Bought" } } } })).toMatchObject([{ code: "unknown-key", path: "selections.pin.select.slise" }])
  })
})
