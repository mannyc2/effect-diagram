/**
 * The laws of a model's forms, on forms small enough to say what each writes: a number as text (`roundTrip`), boxes
 * whose words lose their spaces when they are read (`patchInverse`), and boxes as a line of their ids (`corpus`).
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as M from "@effect-diagram/core/kit/Model"
import type * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Testing from "@effect-diagram/testing/testing"
import { describe, expect, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Order from "effect/Order"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaGetter from "effect/SchemaGetter"
import * as String from "effect/String"
import { Boxes, type Fault, faulty, fields, type Model, Model as BoxesModel, options } from "./boxes.ts"

describe("roundTrip", () => {
  /** A number written and read by two functions. */
  const written = (write: (n: number) => string, read: (s: string) => number): Schema.Codec<number, string> =>
    Schema.String.pipe(Schema.decodeTo(Schema.Finite, {
      decode: SchemaGetter.transform(read),
      encode: SchemaGetter.transform(write)
    }))
  const seven = Arbitrary.schema(Schema.Literals([7.25]))
  const broken = (write: (n: number) => string, read: (s: string) => number) =>
    Effect.flip(Testing.roundTrip(written(write, read), seven, { runs: 1 }))

  it.effect("holds where what is read is written as the same text", () =>
    Testing.roundTrip(written((n) => `${n}`, Number), seven, { runs: 1 }))

  it.effect("holds of a form that writes less than the model says, as long as its text stays", () =>
    Testing.roundTrip(written((n) => n.toFixed(0), Number), seven, { runs: 1 }))

  it.effect("fails where what is read is written otherwise, with both texts", () =>
    Effect.gen(function*() {
      const broke = yield* broken((n) => `${n}`, (s) => Number(s) + 1)
      expect(broke.law).toBe("roundTrip")
      expect(broke.counterexample).toBe("7.25")
      expect(broke.message).toBe("reads back to a model written as 8.25")
    }))

  it.effect("fails where the text does not read back", () =>
    Effect.gen(function*() {
      const broke = yield* broken((n) => `${n} px`, Number)
      expect(broke.counterexample).toBe("7.25 px")
      expect(broke.message).toMatch(/^does not read back: /)
    }))

  /** Numbers of 0 to 9 alone are written. */
  const digit: Schema.Codec<number, string> = Schema.String.check(Schema.isPattern(/^\d$/)).pipe(
    Schema.decodeTo(Schema.Finite, {
      decode: SchemaGetter.transform((s) => Number(s) + 5),
      encode: SchemaGetter.transform((n) => `${n}`)
    })
  )
  it.effect("fails where the model does not write", () =>
    Effect.gen(function*() {
      const broke = yield* Effect.flip(Testing.roundTrip(digit, seven, { runs: 1 }))
      expect(broke.counterexample).toBe(7.25)
      expect(broke.message).toMatch(/^does not write: /)
    }))

  it.effect("fails where what is read does not write again", () =>
    Effect.gen(function*() {
      // 6 is written, read as 11, and 11 has two digits.
      const broke = yield* Effect.flip(
        Testing.roundTrip(digit, Arbitrary.schema(Schema.Literals([6])), { runs: 1 })
      )
      expect(broke.counterexample).toBe("6")
      expect(broke.message).toBe("reads back to a model written as nothing")
    }))
})

/** The type with a node of another Schema, on one example alone. */
const withNode = <S extends Schema.Codec<Model["nodes"][number], unknown>>(node: S, example: Model) =>
  Diagram.make(
    M.model({ ...fields, nodes: Part.collection(node, { role: "node", label: "label", order: true }) }, {
      identifier: "Others",
      title: "Others"
    }),
    { ...options, guide: { ...options.guide, example } }
  )

describe("patchInverse", () => {
  it.effect("holds of a type whose edits can be taken back", () => Testing.patchInverse(Boxes, { runs: 10 }))

  it.effect("holds of a model with no part to remove or rename", () =>
    Testing.patchInverse(Boxes, { models: [{ nodes: [] }] }))

  /** A word that loses a space before it each time it is read. */
  const Losing = Schema.String.pipe(
    Schema.decode({ decode: SchemaGetter.transform(String.replace(/^ /, "")), encode: SchemaGetter.passthrough() })
  )
  it.effect("fails where taking an edit back does not give the model back, with the edit and its inverse", () =>
    Effect.gen(function*() {
      // One space is lost as the model is read, the other as the inverse puts the box back.
      const none: Model = { nodes: [] }
      const Spaced = withNode(Schema.Struct({ id: Part.Id, label: Schema.optionalKey(Losing) }), none)
      const models = [{ nodes: [{ id: "a", label: "  A" }] }, none]
      const broke = yield* Effect.flip(Testing.patchInverse(Spaced, { models }))
      expect(broke.law).toBe("patchInverse")
      expect(broke.message).toBe("applying the inverse does not give back the model")
      expect(broke.counterexample).toMatchObject({
        before: { nodes: [{ id: "a", label: " A" }] },
        after: none,
        patch: [{ op: "remove", path: "/nodes/a" }],
        inverse: [{ op: "add", value: { id: "a", label: " A" } }]
      })
    }))

  it.effect("fails where a part's own edit does not apply: here its new name is refused", () =>
    Effect.gen(function*() {
      const Short = Schema.Struct({ id: Part.Id.check(Schema.isMaxLength(3)) })
      const example: Model = { nodes: [{ id: "a" }] }
      const broke = yield* Effect.flip(Testing.patchInverse(withNode(Short, example), { runs: 0 }))
      expect(broke.message).toMatch(/^an edit's own patch does not apply: \S+ at \/nodes\/.*: ./)
      expect(broke.counterexample).toMatchObject({ before: example, edit: [{ op: "replace" }] })
    }))
})

/** A text of the boxes' ids, `boxes a b`, by a reader and a writer that a test may change. */
interface Form {
  readonly diagram?: Diagram.Diagram<Model, unknown>
  readonly parse?: (ids: ReadonlyArray<string>) => Model
  readonly found?: (text: string) => ReadonlyArray<Problem.Problem>
  readonly write?: (model: Model) => string
  readonly lost?: ReadonlyArray<Problem.Problem>
}
const form = ({ diagram = Boxes, found = () => [], lost = [], parse, write }: Form): Mermaid.Codec<Model> => {
  const read = parse ?? ((ids) => ({ nodes: Array.map(ids, (id) => ({ id })) }))
  return {
    _tag: "MermaidCodec",
    keyword: "boxes",
    keywords: ["boxes"],
    ignoreCase: false,
    codec: Schema.fromJsonString(BoxesModel),
    diagram,
    parseBody: (text) => {
      const problems = found(text)
      return Array.some(problems, Problem.isError) && Array.isReadonlyArrayNonEmpty(problems)
        ? Result.fail(new Problem.DiagramError({ reason: new Problem.Unreadable({ problems }) }))
        : Result.succeed({ type: "boxes", diagram, model: read(Array.drop(String.split(text, " "), 1)), problems })
    },
    printBody: (model) => ({
      text: write?.(model) ?? Array.join(["boxes", ...Array.map(model.nodes, (n) => n.id)], " "),
      problems: lost
    })
  }
}

describe("corpus", () => {
  const AB = { name: "two boxes", text: "boxes a b" }
  const said = (made: Form, example = AB) => Effect.flip(Testing.corpus(form(made), [example]))

  it.effect("holds of texts that read, write, read back and draw", () =>
    Testing.corpus(form({}), [AB, { name: "one", text: "boxes a" }]))

  const problem = (code: Problem.Problem["code"], severity: "error" | "warning" | "info"): Problem.Problem => ({
    code,
    severity,
    at: "/nodes/a",
    message: "said so"
  })
  /** Problems found in the text a writer wrote alone, which ends in a full stop. */
  const back = (p: Problem.Problem): Form => ({
    write: () => "boxes a b .",
    parse: (ids) => ({ nodes: Array.map(Array.filter(ids, (id) => id !== "."), (id) => ({ id })) }),
    found: (text) => (String.endsWith(".")(text) ? [p] : [])
  })
  const raising = (p: Problem.Problem): Fault => (scene) => ({ ...scene, layout: [p] })
  const cases: ReadonlyArray<readonly [string, Form, string]> = [
    ["does not read", { found: () => [problem("syntax", "error")] }, "does not read: syntax at /nodes/a: said so"],
    [
      "reads with a code of no list",
      { found: () => [problem("boxes/odd", "info")] },
      "reads boxes/odd at /nodes/a is no built-in code and not in boxes's codes"
    ],
    [
      "reads to what the type refuses",
      { parse: () => ({ nodes: [{ id: "a", width: -5 }] }) },
      "reads to a model its type refuses"
    ],
    [
      "writes with a code of no list",
      { lost: [problem("boxes/odd", "info")] },
      "writes boxes/odd at /nodes/a is no built-in code and not in boxes's codes"
    ],
    [
      "does not write",
      { lost: [problem("omitted", "warning"), problem("unsupported", "error")] },
      "does not write: said so"
    ],
    [
      "does not read back",
      back(problem("syntax", "error")),
      "does not read back: syntax at /nodes/a: said so\nboxes a b ."
    ],
    [
      "reads back with a code of no list",
      back(problem("boxes/odd", "info")),
      "reads back boxes/odd at /nodes/a is no built-in code and not in boxes's codes\nboxes a b ."
    ],
    ["reads back as another model", { write: () => "boxes b a" }, "reads back as another model:\nboxes b a"],
    [
      "draws with a throw",
      {
        diagram: faulty(() => {
          throw new Error("no ink")
        })
      },
      "draws with a throw: the boxes drawing threw: no ink"
    ],
    [
      "draws with a code of no list",
      { diagram: faulty(raising(problem("boxes/odd", "info"))) },
      "draws boxes/odd at /nodes/a is no built-in code and not in boxes's codes"
    ]
  ]
  for (const [name, made, message] of cases) {
    it.effect(`fails on a text that ${name}, naming the example`, () =>
      Effect.gen(function*() {
        const broke = yield* said(made)
        expect(broke.message).toBe(message)
        expect(broke.law).toBe("corpus")
        expect(broke.counterexample).toEqual(AB)
      }))
  }

  it.effect("fails on a text whose first word is not the form's", () =>
    Effect.gen(function*() {
      const broke = yield* said({}, { name: "another", text: "circles a" })
      expect(broke.message).toMatch(/^does not read: syntax at \/: no reader here takes circles/)
    }))

  it.effect("reads every example, and fails with each that does not hold", () =>
    Effect.gen(function*() {
      const examples = Array.map(["boxes a b", "boxes a", "boxes b a", "boxes c d"], (text) => ({ name: text, text }))
      const sorted: Form = {
        write: (m) =>
          Array.join(["boxes", ...Array.sort(Array.map(m.nodes, (n) => n.id), Order.flip(Order.String))], " ")
      }
      const exit = yield* Effect.exit(Testing.corpus(form(sorted), examples))
      const reasons = Exit.isFailure(exit) ? Array.filter(exit.cause.reasons, Cause.isFailReason) : []
      expect(Array.map(reasons, (r) => r.error.counterexample)).toEqual([examples[0], examples[3]])
    }))
})
