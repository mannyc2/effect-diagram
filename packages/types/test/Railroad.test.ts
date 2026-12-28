import * as Diagram from "@effect-diagram/core/Diagram"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import * as Text from "@effect-diagram/text/Text"
import { Railroad } from "@effect-diagram/types/types/railroad"
import { mermaid } from "@effect-diagram/types/types/railroad/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"
import docs from "../../effect-diagram/test/corpus/railroad-docs.json" with { type: "json" }
import { isPath, isRect, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Railroad, mermaid)
const reading = td.reading()
const model = (text: string): Railroad => reading.succeed(text).model
const write = td.writing().succeed
const draw = (m: Railroad, width?: number) => td.drawing().succeedEffect(m, { width })
const laws = td.laws()
const t = (value: string) => ({ type: "terminal", value })
const nt = (name: string) => ({ type: "nonterminal", name })

layer(Testing.TestTextMetrics.layer())("Railroad", (it) => {
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 14 examples", () => laws.verifyCorpusEffect(docs, "railroad", 14))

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
      expect(model(write(m).text)).toEqual(m)
    }
  })

  it.each(["constructor", "toString", "valueOf", "hasOwnProperty"])(
    "reads a rule named %s in each notation",
    (name) => {
      const texts = [
        `railroad-ebnf-beta\nx = "a" , [ ${name} ] ;\n${name} = "c" ;`,
        `railroad-abnf-beta\nx = "a" [ ${name} ] ;\n${name} = "c" ;`,
        `railroad-peg-beta\nx <- "a" ${name}? ;\n${name} <- "c" ;`
      ]
      for (const text of texts) {
        expect(model(text).rules, text).toEqual([
          {
            id: "x",
            name: "x",
            definition: { type: "sequence", elements: [t("a"), { type: "optional", element: nt(name) }] }
          },
          { id: name, name, definition: t("c") }
        ])
      }
    }
  )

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
    const ebnf = write({ ...counted, notation: "ebnf" })
    expect(Array.map(ebnf.problems, (p) => [p.code, p.severity])).toContainEqual(["lossy", "info"])
    reading.fail("railroad-ebnf-beta\nx = ( a ;")
  })

  it.effect("draws a track per rule and, in a narrow room, breaks a long sequence into rows", () =>
    Effect.gen(function*() {
      const m = model(docs[8] ?? "")
      const wide = (yield* draw(m)).scene
      expect(Array.map(Array.filter(wide.marks, (k) => k.role === "group"), (k) => k.id)).toContain("rules/json")
      const narrow = yield* draw(m, 390)
      expect(narrow.scene.width).toBeLessThanOrEqual(390)
    }))

  it.effect("paints a rule's pieces, track and words from a look rule, hides a rule, and says what it does not draw", () =>
    Effect.gen(function*() {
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
      const { problems, scene } = yield* draw({ ...m, look }, 768)
      const mine = Array.filter(scene.marks, (k) => k.part === "rules/a")
      expect(Array.map(Array.filter(mine, (k) => isRect(k) && k.role === "node"), (k) => k.paint?.fill))
        .toEqual([
          "danger",
          "danger"
        ])
      expect(Array.every(Array.filter(mine, isPath), (k) => k.paint?.stroke === "accentLine")).toBe(
        true
      )
      expect(Array.every(Array.filter(mine, isText), (k) => k.paint?.fill === "accent")).toBe(true)
      expect(Option.getOrUndefined(Array.findFirst(scene.marks, (k) => k.id === "rules/a"))?.paint?.fill).toBe("none")
      expect(Array.some(scene.marks, (k) => k.part === "rules/b")).toBe(false)
      expect(Array.map(Array.filter(problems, (p) => p.code === "unhonored"), (p) => p.at)).toEqual([
        "/look/rules/0/set/size"
      ])
    }))

  it.effect("keeps its track, saying why it honours no Nudge", () =>
    Effect.gen(function*() {
      // It said every rule unhonored with no reason, and the declarations said every type honours `Nudge`.
      const m = model(docs[0] ?? "")
      const { problems } = yield* draw({ ...m, layout: { rules: [{ _tag: "Nudge", targets: ["x"], dx: 1 }] } })
      expect(Array.map(Array.filter(problems, (p) => String.startsWith(p.at, "/layout/")), (p) => [p.code, p.message]))
        .toEqual([
          ["unhonored", "a railroad places its parts itself and honours no Nudge rule: its track is the grammar"]
        ])
    }))

  it.effect("breaks sequences inside a choice, optional or repetition into rows at 390 px without losing words", () =>
    Effect.gen(function*() {
      // Before the fix, only a rule's top-level sequence wrapped; a sequence inside choice, optional or repetition ran
      // past 390 px (JSON 458 px, URI ABNF 562 px, SemVer 582 px).
      const words = (s: Scene.Scene) => Array.flatMap(s.marks, (k) => (isText(k) ? k.lines : []))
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
        const wide = yield* draw(m)
        const narrow = yield* draw(m, 390)
        expect(wide.scene.width).toBeGreaterThan(390)
        expect(narrow.scene.width).toBeLessThanOrEqual(390)
        expect(Array.map(narrow.problems, (p) => p.code)).toEqual([])
        expect(Scene.lint(narrow.scene)).toEqual([])
        expect(words(narrow.scene)).toEqual(words(wide.scene))
      }
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it("rejects repetition with min > max and definitions deeper than 64", () => {
    const check = (definition: unknown) =>
      Result.isSuccess(Diagram.check(Railroad, { rules: [{ id: "r", name: "r", definition }] }))
    expect(check({ type: "repetition", element: t("a"), min: 5, max: 2 })).toBe(false)
    expect(check({ type: "repetition", element: t("a"), min: 3, max: 3 })).toBe(true)
    expect(check({ type: "repetition", element: t("a"), min: 3 })).toBe(true)
    const nest = (depth: number): unknown => {
      let node: unknown = t("x")
      for (let i = 0; i < depth; i++) node = { type: "optional", element: node }
      return node
    }
    expect(check(nest(64))).toBe(true)
    expect(check(nest(65))).toBe(false)
  })
})
