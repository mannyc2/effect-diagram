/**
 * Each law fails once on a planted mutation of the toy type, so a law that passes everything cannot hide here.
 * `bun run laws` reruns them; each logs the counterexample's message.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Look from "effect-diagram/Look"
import * as Part from "effect-diagram/Part"
import type * as Problem from "effect-diagram/Problem"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as SchemaGetter from "effect/SchemaGetter"
import * as String from "effect/String"
import { drawing, example, fields, Model, Node, options } from "../toy.ts"

/** drawTotal's mutant: the drawing titles itself with every node's label, which is optional ("done" has none). */
const ReadsEveryLabel = Diagram.make(Model, {
  ...options,
  name: "toy-reads-every-label",
  drawing: (model, context) =>
    drawing({ ...model, title: Array.join(Array.map(model.nodes, (n) => String.trim(n.label!)), ", ") }, context)
})

/** drawTotal's second mutant: the drawing raises a code the toy does not list in its `codes`. */
const unlisted: Problem.Problem = { code: "toy/unlisted", severity: "info", at: "", message: "a code of no list" }
const raisesUnlisted: Diagram.Options<Model> = {
  ...options,
  name: "toy-raises-unlisted",
  drawing: (model, context) =>
    Kernel.map(drawing(model, context), (scene) => ({ ...scene, layout: [...scene.layout, unlisted] }))
}
const RaisesUnlisted = Diagram.make(Model, raisesUnlisted)
/** The same drawing, with the code listed. */
const ListsIt = Diagram.make(Model, {
  ...raisesUnlisted,
  codes: [...(options.codes ?? []), { code: "toy/unlisted", severity: "info", summary: "A code of no list." }]
})
/** The same drawing, with the code listed at another severity than it is raised at. */
const WrongSeverity = Diagram.make(Model, {
  ...raisesUnlisted,
  name: "toy-wrong-severity",
  codes: [...(options.codes ?? []), { code: "toy/unlisted", severity: "warning", summary: "A code of no list." }]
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
      layout: Array.filter(scene.layout, (p) => p.code !== "unhonored")
    }))
})

/** nearStill's mutant: given its last scene, the drawing moves each box a pixel right, so an edit of nothing moves it. */
const Drifts = Diagram.make(Model, {
  ...options,
  name: "toy-drifts",
  drawing: (model, context) =>
    Kernel.map(drawing(model, context), (scene) =>
      context.previous === undefined
        ? scene
        : { ...scene, marks: Array.map(scene.marks, (m) => (m._tag === "Rect" ? { ...m, x: m.x + 1 } : m)) })
})

/** groupsCompose's mutant: the drawing puts its marks in a group it does not draw, so no group around it holds them. */
const LostGroup = Diagram.make(Model, {
  ...options,
  name: "toy-lost-group",
  drawing: (model, context) =>
    Kernel.map(drawing(model, context), (scene) => ({
      ...scene,
      marks: Array.map(scene.marks, (m) => ({ ...m, group: "nowhere" }))
    }))
})

/** paintOnly's mutant: in any accent but the standard look's, the drawing leaves its first mark out. */
const AccentShy = Diagram.make(Model, {
  ...options,
  name: "toy-accent-shy",
  drawing: (model, context) =>
    Kernel.map(
      drawing(model, context),
      (scene) =>
        context.look.light.accent === Look.standard.light.accent ? scene : { ...scene, marks: scene.marks.slice(1) }
    )
})

/** paintOnly's other mutant: with defs of its own, the drawing leaves its first mark out, which no repaint can do. */
const DefsShy = Diagram.make(Model, {
  ...options,
  name: "toy-defs-shy",
  drawing: (model, context) =>
    Kernel.map(
      drawing(model, context),
      (scene) => (context.look.defs === Look.standard.defs ? scene : { ...scene, marks: scene.marks.slice(1) })
    )
})

/**
 * reducedCuts' mutant: the drawing's camera moves with its node count, so a reduced transition, whose frames each
 * have one camera, mixes the two and every mark slides with it.
 */
const Pans = Diagram.make(Model, {
  ...options,
  name: "toy-pans",
  drawing: (model, context) =>
    Kernel.map(drawing(model, context), (scene) => ({
      ...scene,
      camera: [1, 0, 0, 1, 40 * model.nodes.length, 0] as const
    }))
})

/** patchInverse's mutant: a node's label is trimmed when it decodes, so an inverse cannot put the spaces back. */
const Trimmed = Schema.String.pipe(
  Schema.decode({ decode: SchemaGetter.transform((s: string) => String.trim(s)), encode: SchemaGetter.passthrough() })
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

  it.effect("drawTotal: a drawing that raises a code its type does not list, or at the wrong severity, and passes once both match", () =>
    Effect.gen(function*() {
      yield* fails(yield* Testing.drawTotal(RaisesUnlisted))
      const wrong = yield* Testing.drawTotal(WrongSeverity)
      yield* fails(wrong)
      expect(wrong.message).toContain("is at info, not its code's warning")
      expect(yield* Testing.drawTotal(ListsIt)).toEqual({ law: "drawTotal", ok: true })
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("fitSound: a drawing that leaves the notes out silently", () =>
    Testing.fitSound(DropsNotes).pipe(Effect.flatMap(fails), Effect.provide(Testing.fixedText())))

  it.effect("layoutHonest: a drawing that drops its rules silently", () =>
    Testing.layoutHonest(SaysNoRule).pipe(Effect.flatMap(fails), Effect.provide(Testing.fixedText())))

  it.effect("nearStill: a drawing that drifts from its own last scene", () =>
    Testing.nearStill(Drifts).pipe(Effect.flatMap(fails), Effect.provide(Testing.fixedText())))

  it.effect("patchInverse: a label that trims when it decodes", () =>
    Testing.patchInverse(TrimsLabels).pipe(Effect.flatMap(fails)))

  it.effect("groupsCompose: a drawing whose marks name a group it does not draw", () =>
    Testing.groupsCompose(LostGroup).pipe(Effect.flatMap(fails), Effect.provide(Testing.fixedText())))

  it.effect("paintOnly: a drawing that leaves a mark out in another accent", () =>
    Testing.paintOnly(AccentShy).pipe(Effect.flatMap(fails), Effect.provide(Testing.fixedText())))

  it.effect("paintOnly: a drawing that leaves a mark out with other defs", () =>
    Testing.paintOnly(DefsShy).pipe(Effect.flatMap(fails), Effect.provide(Testing.fixedText())))

  it.effect("reducedCuts: a drawing whose camera moves with its model, so a reduced transition pans", () =>
    Testing.reducedCuts(Pans).pipe(Effect.flatMap(fails), Effect.provide(Testing.fixedText())))

  it.effect("roundTrip: a writer that drops the last edge", () =>
    Testing.roundTrip(DropsLastEdge, Testing.arbitrary(Diagram.make(Model, options))).pipe(Effect.flatMap(fails)))
})

describe("a law that checks nothing fails", () => {
  it.effect("given no models and drawing none, drawTotal fails rather than pass", () =>
    Effect.gen(function*() {
      const result = yield* Testing.drawTotal(Diagram.make(Model, options), { models: [], runs: 0 })
      yield* fails(result)
      expect(result.message).toContain("checked nothing")
    }).pipe(Effect.provide(Testing.fixedText())))
})
