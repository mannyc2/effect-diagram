/**
 * Each law fails once on a planted mutation of the toy type, so a law that passes everything cannot hide here.
 * `bun run laws` reruns them; each logs the counterexample's message.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Part from "effect-diagram/Part"
import * as Testing from "effect-diagram/testing"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as SchemaGetter from "effect/SchemaGetter"
import { drawing, example, fields, Model, Node, options } from "../toy.ts"

/** drawTotal's mutant: the drawing titles itself with every node's label, which is optional ("done" has none). */
const ReadsEveryLabel = Diagram.make(Model, {
  ...options,
  name: "toy-reads-every-label",
  drawing: (model, context) => drawing({ ...model, title: model.nodes.map((n) => n.label!.trim()).join(", ") }, context)
})

/** fitSound's mutant: the drawing leaves the notes out without a word. */
const DropsNotes = Diagram.make(Model, {
  ...options,
  name: "toy-drops-notes",
  drawing: (model, context) => drawing({ ...model, notes: [] }, context)
})

/** layoutHonest's mutant: the drawing lays out none of the rules it is given and says so of none. */
const SaysNoRule = Diagram.make(Model, {
  ...options,
  name: "toy-says-no-rule",
  drawing: (model, context) =>
    Kernel.map(drawing(model, context), (scene) => ({
      ...scene,
      layout: scene.layout.filter((p) => p.code !== "unhonored")
    }))
})

/** patchInverse's mutant: a node's label is trimmed when it decodes, so an inverse cannot put the spaces back. */
const Trimmed = Schema.String.pipe(
  Schema.decode({ decode: SchemaGetter.transform((s: string) => s.trim()), encode: SchemaGetter.passthrough() })
)
const TrimmedModel = Schema.Struct({
  ...fields,
  nodes: Part.collection(Schema.Struct({ ...Node.fields, label: Schema.optionalKey(Trimmed) }), {
    role: "node",
    label: "label",
    order: true
  })
}).check(Part.acyclic("groups", "parent"))
const TrimsLabels = Diagram.make(TrimmedModel, {
  ...options,
  name: "toy-trims-labels",
  drawing: (model, context) => drawing(model, context),
  lint: [],
  guide: {
    ...options.guide,
    example: { ...example, nodes: [{ id: "draft", label: " Draft " }, ...example.nodes.slice(1)] }
  }
})

/** roundTrip's mutant: a codec whose writer drops the last edge. */
const DropsLastEdge = Schema.fromJsonString(
  Model.pipe(
    Schema.decode({
      decode: SchemaGetter.passthrough(),
      encode: SchemaGetter.transform((m: Model) => ({ ...m, edges: m.edges.slice(0, -1) }))
    })
  )
)

const fails = (result: Testing.LawResult) =>
  Effect.sync(() => {
    // it.effect silences Effect's logger; whoever reruns `bun run laws` reads the counterexample here.
    // @effect-diagnostics-next-line globalConsoleInEffect:off
    console.log(`${result.law} fails on its mutant: ${result.message}`)
    expect(result.ok).toBe(false)
    expect(result.message).toBeTypeOf("string")
  })

describe("each law fails on a planted mutation", () => {
  it.effect("drawTotal: a drawing that reads an optional label", () =>
    Testing.drawTotal(ReadsEveryLabel).pipe(Effect.flatMap(fails), Effect.provide(Testing.fixedText())))

  it.effect("fitSound: a drawing that leaves the notes out silently", () =>
    Testing.fitSound(DropsNotes).pipe(Effect.flatMap(fails), Effect.provide(Testing.fixedText())))

  it.effect("layoutHonest: a drawing that drops its rules silently", () =>
    Testing.layoutHonest(SaysNoRule).pipe(Effect.flatMap(fails), Effect.provide(Testing.fixedText())))

  it.effect("patchInverse: a label that trims when it decodes", () =>
    Testing.patchInverse(TrimsLabels).pipe(Effect.flatMap(fails)))

  it.effect("roundTrip: a writer that drops the last edge", () =>
    Testing.roundTrip(DropsLastEdge, Testing.arbitrary(Diagram.make(Model, options))).pipe(Effect.flatMap(fails)))
})
