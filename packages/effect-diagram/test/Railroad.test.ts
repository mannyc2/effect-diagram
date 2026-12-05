import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { Railroad } from "effect-diagram/types/railroad"
import type { Model_ as Model } from "effect-diagram/types/railroad"
import { mermaid } from "effect-diagram/types/railroad/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import docs from "./corpus/railroad-docs.json" with { type: "json" }

const read = (text: string) => Mermaid.read([mermaid])(text).pipe(Result.getOrThrow)
const model = (text: string) => read(text).model as Model
const draw = (m: Model, width?: number) =>
  Effect.runSync(Diagram.draw(Railroad)(m, { width }).pipe(Effect.provide(Testing.fixedText())))
const t = (value: string) => ({ type: "terminal", value })
const nt = (name: string) => ({ type: "nonterminal", name })

describe("Railroad", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Railroad)
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's 14 examples", () =>
    Effect.gen(function*() {
      const examples = docs.map((text, i) => ({ name: `railroad #${i}`, text }))
      expect(yield* Testing.corpus(mermaid, examples)).toEqual({ law: "corpus", ok: true, held: 14, total: 14 })
    }))

  it("reads one tree from each notation, and writes each back in its own", () => {
    const want = {
      type: "sequence",
      elements: [{ type: "optional", element: t("-") }, { type: "repetition", element: nt("digit"), min: 1 }]
    }
    const texts = [
      "railroad-ebnf-beta\nnumber = [ \"-\" ] digit+ ;",
      "railroad-abnf-beta\nnumber = [ \"-\" ] 1*digit ;",
      "railroad-peg-beta\nnumber <- \"-\"? digit+ ;",
      "railroad-beta\nnumber = sequence(optional(terminal(\"-\")), oneOrMore(nonterminal(\"digit\"))) ;"
    ]
    for (const text of texts) {
      const m = model(text)
      expect(m.rules).toEqual([{ id: "number", name: "number", definition: want }])
      expect(read(Mermaid.write(mermaid)(m).text).model).toEqual(m)
    }
  })

  it("reads ABNF's counts, EBNF's exceptions and PEG's predicates, and says what a notation cannot hold", () => {
    expect(model("railroad-abnf-beta\nx = 2*5DIGIT / 3\"a\" / *1b ;").rules[0]?.definition).toEqual({
      type: "choice",
      alternatives: [{ type: "repetition", element: nt("DIGIT"), min: 2, max: 5 }, {
        type: "repetition",
        element: t("a"),
        min: 3,
        max: 3
      }, { type: "optional", element: nt("b") }]
    })
    expect(model("railroad-ebnf-beta\nx = a - b ;").rules[0]?.definition).toEqual({
      type: "sequence",
      elements: [nt("a"), t("-"), nt("b")]
    })
    expect(model("railroad-peg-beta\nx <- !\"if\" . ;").rules[0]?.definition).toEqual({
      type: "sequence",
      elements: [{ type: "special", text: "!\"if\"" }, { type: "special", text: "." }]
    })
    const counted = model("railroad-abnf-beta\nx = 2*5DIGIT ;")
    const ebnf = Mermaid.write(mermaid)({ ...counted, notation: "ebnf" })
    expect(ebnf.problems.map((p) => [p.code, p.severity])).toContainEqual(["lossy", "info"])
    expect(Result.isFailure(Mermaid.read([mermaid])("railroad-ebnf-beta\nx = ( a ;"))).toBe(true)
  })

  it("draws a track per rule and, in a narrow room, breaks a long sequence into rows", () => {
    const m = model(docs[8] ?? "")
    const wide = draw(m).scene
    expect(wide.marks.filter((k) => k.role === "group").map((k) => k.id)).toContain("rules/json")
    const narrow = draw(m, 390)
    expect(narrow.scene.width).toBeLessThanOrEqual(390)
  })

  it("paints a rule's pieces, track and words from a look rule, hides a rule, and says what it does not draw", () => {
    const m = model("railroad-ebnf-beta\na = \"x\" , b ;\nb = \"y\" ;")
    const look = {
      rules: [
        {
          when: { ids: ["a"] },
          set: { fill: "danger", stroke: "accentLine", color: "accent", size: "title" as const }
        },
        { when: { ids: ["b"] }, set: { hidden: true } }
      ]
    }
    const { problems, scene } = Effect.runSync(
      Diagram.draw(Railroad)({ ...m, look }, { width: 768 }).pipe(Effect.provide(Testing.fixedText()))
    )
    const mine = scene.marks.filter((k) => k.part === "rules/a")
    expect(mine.filter((k) => k._tag === "Rect" && k.role === "node").map((k) => k.paint?.fill)).toEqual([
      "danger",
      "danger"
    ])
    expect(mine.filter((k) => k._tag === "Path").every((k) => k.paint?.stroke === "accentLine")).toBe(true)
    expect(mine.filter((k) => k._tag === "Text").every((k) => k.paint?.fill === "accent")).toBe(true)
    expect(scene.marks.find((k) => k.id === "rules/a")?.paint?.fill).toBe("none")
    expect(scene.marks.some((k) => k.part === "rules/b")).toBe(false)
    expect(problems.filter((p) => p.code === "unhonored").map((p) => p.at)).toEqual(["/look/rules/0/set/size"])
  })

  it("keeps its track, saying why it honours no Nudge", () => {
    // It said every rule unhonored with no reason, and the declarations said every type honours `Nudge`.
    const m = model(docs[0] ?? "")
    const { problems } = draw({ ...m, layout: { rules: [{ _tag: "Nudge", targets: ["x"], dx: 1 }] } })
    expect(problems.filter((p) => p.at.startsWith("/layout/")).map((p) => [p.code, p.message])).toEqual([
      ["unhonored", "a railroad places its parts itself and honours no Nudge rule: its track is the grammar"]
    ])
  })

  it("breaks sequences inside a choice, optional or repetition into rows at 390 px without losing words", () => {
    // Before the fix, only a rule's top-level sequence wrapped; a sequence inside choice, optional or repetition ran
    // past 390 px (JSON 458 px, URI ABNF 562 px, SemVer 582 px).
    const words = (s: Scene.Scene) => s.marks.filter((k) => k._tag === "Text").flatMap((k) => k.lines)
    const grammars = [
      // Choice (first alt and later alt), optional, and repetitions (0+, 1+, counted).
      `railroad-abnf-beta
in-choice = alpha beta gamma delta epsilon / short / alpha beta gamma delta epsilon ;
in-optional = [ alpha beta gamma delta epsilon ] ;
in-zero-more = *( alpha beta gamma delta epsilon ) ;
in-one-more = 1*( alpha beta gamma delta epsilon ) ;
in-counted = 2*5( alpha beta gamma delta epsilon ) ;`,
      // RFC 8259 JSON: nested optional and repetition sequences.
      `railroad-abnf-beta
object = begin-object [ member *( value-separator member ) ] end-object ;
array = begin-array [ value *( value-separator value ) ] end-array ;
member = string name-separator value ;
number = [ minus ] int [ frac ] [ exp ] ;
exp = ( "e" / "E" ) [ minus / plus ] 1*DIGIT ;`,
      // RFC 3986 Appendix A URI ABNF: IPv6address alternatives with nested optional + repetition + sequence.
      `railroad-abnf-beta
URI = scheme ":" hier-part [ "?" query ] [ "#" fragment ] ;
hier-part = "//" authority path-abempty / path-absolute / path-rootless / path-empty ;
IPv6address = 6( h16 ":" ) ls32 / "::" 5( h16 ":" ) ls32 / [ *4( h16 ":" ) h16 ] "::" ls32 / [ *5( h16 ":" ) h16 ] "::" h16 ;`,
      // SemVer 2.0.0 BNF: long sequences inside choices.
      `railroad-ebnf-beta
valid-semver = version-core | version-core "-" pre-release | version-core "+" build | version-core "-" pre-release "+" build ;
dot-separated-pre-release-identifiers = pre-release-identifier | pre-release-identifier "." dot-separated-pre-release-identifiers ;
alphanumeric-identifier = non-digit | non-digit identifier-characters | identifier-characters non-digit | identifier-characters non-digit identifier-characters ;`
    ]
    for (const text of grammars) {
      const m = model(text)
      const wide = Effect.runSync(Diagram.draw(Railroad)(m).pipe(Effect.provide(Text.layerBuiltin)))
      const narrow = Effect.runSync(Diagram.draw(Railroad)(m, { width: 390 }).pipe(Effect.provide(Text.layerBuiltin)))
      expect(wide.scene.width).toBeGreaterThan(390)
      expect(narrow.scene.width).toBeLessThanOrEqual(390)
      expect(narrow.problems.map((p) => p.code)).toEqual([])
      expect(Scene.lint(narrow.scene)).toEqual([])
      expect(words(narrow.scene)).toEqual(words(wide.scene))
    }
  })
})
