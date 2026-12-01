// The guides a figure draws beside its parts, as data an agent writes: a title, a legend, labels and notes (REWRITE.md at f57f40e5a,
// step 4). A guide written `false` is one hidden, so it decodes as one that says so, and a misspelt guide or field
// fails, decoded strictly, with the names listed (test/FromIssue.test.ts).
import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Guide, Part, Problem } from "effect-diagram"
import * as Types from "effect-diagram/types"

const strict = { errors: "all", onExcessProperty: "error" } as const

/** The problems guides have under a Schema decoded strictly. */
const problemsOf = <A, E>(schema: Schema.Codec<A, E>, value: unknown): ReadonlyArray<Problem.Problem> => {
  const decoded = Schema.decodeUnknownResult(schema)(value, strict)
  return Result.isSuccess(decoded) ? [] : Problem.fromIssue(decoded.failure.issue)
}

describe("Guide", () => {
  const decode = Schema.decodeUnknownSync(Guide.Guides, strict)

  it("decodes a guide written false as one that says it isn't shown", () => {
    expect(decode({ legend: false })).toEqual({ legend: { shown: false } })
    expect(decode({ title: false, label: false })).toEqual({ title: { shown: false }, label: { shown: false } })
    expect(decode({ legend: { at: "below", words: "{label}" }, label: { place: "auto" } })).toEqual({ legend: { at: "below", words: "{label}" }, label: { place: "auto" } })
    expect(Schema.encodeSync(Guide.Guides)(decode({ legend: false }))).toEqual({ legend: { shown: false } })
  })

  it("keeps a guide hidden after false, field by field, unless a later one says it's shown", () => {
    const hidden = decode({ legend: false }).legend
    expect({ ...hidden, ...decode({ legend: { at: "below" } }).legend }).toEqual({ shown: false, at: "below" })
    expect({ ...hidden, ...decode({ legend: { shown: true } }).legend }).toEqual({ shown: true })
  })

  it("fails a misspelt guide through Problem.fromIssue with the guides listed, and names the nearest", () => {
    const [problem, ...rest] = problemsOf(Guide.Guides, { legnd: false })
    expect(rest).toEqual([])
    expect(problem).toMatchObject({ code: "unknown-key", severity: "error", path: "legnd", fix: "Change the key to `\"legend\"`" })
    for (const key of ["title", "legend", "label", "notes"]) expect(problem?.what).toContain(`\`"${key}"\``)
    expect(problemsOf(Guide.Guides, { legend: { at: "below", wrods: "{label}" } })).toMatchObject([{ code: "unknown-key", path: "legend.wrods", fix: "Change the key to `\"words\"`" }])
    expect(problemsOf(Guide.Guides, { legend: { at: "rigth" } })).toMatchObject([{ code: "shape", path: "legend.at" }])
  })

  it("places a note at what a selector picks or at an anchor the layout names, and one type's at its own parts alone", () => {
    const notes = [
      { at: { slice: "Bought" }, words: "The most of the week" },
      { at: { anchor: "center" }, words: "Hours" }
    ]
    expect(decode({ notes })).toEqual({ notes })
    const pie = Guide.schemaOf(Part.fromSchema(Types.Pie.Model))
    expect(Schema.decodeUnknownSync(pie, strict)({ notes, legend: false })).toEqual({ notes, legend: { shown: false } })
    const [problem] = problemsOf(pie, { notes: [{ at: { slise: "Bought" }, words: "The most" }] })
    expect(problem).toMatchObject({ code: "unknown-key", path: "notes[0].at.slise", fix: "Change the key to `\"slice\"`" })
    expect(problemsOf(pie, { notes: [{ at: "slice" }] })).toMatchObject([{ path: "notes[0].words" }])
  })
})
