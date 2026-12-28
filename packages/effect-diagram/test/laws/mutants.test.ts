/**
 * Each law fails once on a planted mutation of the toy type (the event log law, of the event log, on kanban), so a law
 * that passes everything cannot hide here. `bun run laws` reruns them; each logs the counterexample's message.
 */
import { describe, expect, it } from "@effect/vitest"
import * as BoardEventLog from "effect-diagram/Board/EventLog"
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import * as Part from "effect-diagram/Part"
import type * as Problem from "effect-diagram/Problem"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as EcosystemLaws from "effect-diagram/testing/Ecosystem"
import { Kanban } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import * as SchemaGetter from "effect/SchemaGetter"
import * as String from "effect/String"
import * as Sync from "../../../board/src/internal/eventlog/sync.ts"
import { isRect } from "../tags.ts"
import { drawing, example, fields, Model, Node, options } from "../toy.ts"
import { scenario } from "./kanbanSync.ts"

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
    Effect.map(drawing(model, context), (scene) => ({ ...scene, layout: [...scene.layout, unlisted] }))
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

/** The same drawing, which warns of a node's lost reference: only a layout rule's name is told so. */
const WarnsOfANode = Diagram.make(Model, {
  ...options,
  name: "toy-warns-of-a-node",
  drawing: (model, context) =>
    Effect.map(drawing(model, context), (scene) => {
      const lost = { code: "dangling-ref", severity: "warning", at: "/nodes/draft", message: "names no part" } as const
      return { ...scene, layout: [...scene.layout, lost] }
    })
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
    Effect.map(drawing(model, context), (scene) => ({
      ...scene,
      layout: Array.filter(scene.layout, (p) => p.code !== "unhonored")
    }))
})

/** nearStill's mutant: given its last scene, the drawing moves each box a pixel right, so an edit of nothing moves it. */
const Drifts = Diagram.make(Model, {
  ...options,
  name: "toy-drifts",
  drawing: (model, context) =>
    Effect.map(drawing(model, context), (scene) =>
      context.previous === undefined
        ? scene
        : { ...scene, marks: Array.map(scene.marks, (m) => (isRect(m) ? { ...m, x: m.x + 1 } : m)) })
})

/** groupsCompose's mutant: the drawing puts its marks in a group it does not draw, so no group around it holds them. */
const LostGroup = Diagram.make(Model, {
  ...options,
  name: "toy-lost-group",
  drawing: (model, context) =>
    Effect.map(drawing(model, context), (scene) => ({
      ...scene,
      marks: Array.map(scene.marks, (m) => ({ ...m, group: "nowhere" }))
    }))
})

/** paintOnly's mutant: in any accent but the standard look's, the drawing leaves its first mark out. */
const AccentShy = Diagram.make(Model, {
  ...options,
  name: "toy-accent-shy",
  drawing: (model, context) =>
    Effect.map(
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
    Effect.map(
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
    Effect.map(drawing(model, context), (scene) => ({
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

/**
 * eventLogHlcConvergenceLaw's mutants, each of the event log's own but for one part: replicas that replay by an integer
 * version (the clock's count alone, each its own edits first on a tie), replicas that replay without asking `accept`,
 * and a compaction that keeps the log's order.
 */
const BoardsOwn: EcosystemLaws.EventLogParts = {
  layer: BoardEventLog.layer,
  sync: BoardEventLog.sync,
  compact: BoardEventLog.compact
}
const byVersion = (own: string): Order.Order<BoardEventLog.DiagramEvent> =>
  Order.combine(
    Order.mapInput(Order.Number, (e: BoardEventLog.DiagramEvent) => e.payload.hlc.logical),
    Order.mapInput(Order.Boolean, (e: BoardEventLog.DiagramEvent) => e.payload.hlc.replicaId !== own)
  )
const ByVersion = { ...BoardsOwn, sync: Sync.make({ ...Sync.SEAMS, order: byVersion }) }
const NoAccept = { ...BoardsOwn, sync: Sync.make({ ...Sync.SEAMS, accepts: false }) }
const LogOrder = { ...BoardsOwn, compact: (events: ReadonlyArray<BoardEventLog.DiagramEvent>) => events }

const fails = (result: Testing.LawError) =>
  Effect.sync(() => {
    // it.effect silences Effect's logger; whoever reruns `bun run laws` reads the counterexample here.
    // @effect-diagnostics-next-line globalConsoleInEffect:off
    console.log(`${result.law} fails on its mutant: ${result.message}`)
    expect(result.message).toBeTypeOf("string")
  })

describe("each law fails on a planted mutation", () => {
  it.effect("drawTotal: a drawing that reads an optional label", () =>
    Testing.drawTotal(ReadsEveryLabel).pipe(Effect.flip, Effect.flatMap(fails), Effect.provide(Testing.fixedText())))

  it.effect("drawTotal: a drawing that raises a code its type does not list, or at the wrong severity, and passes once both match", () =>
    Effect.gen(function*() {
      yield* fails(yield* Effect.flip(Testing.drawTotal(RaisesUnlisted)))
      const wrong = yield* Effect.flip(Testing.drawTotal(WrongSeverity))
      yield* fails(wrong)
      expect(wrong.message).toContain("is at info, not its code's warning")
      const node = yield* Effect.flip(Testing.drawTotal(WarnsOfANode))
      expect(node.message).toContain("dangling-ref at /nodes/draft is at warning, not its code's error")
      yield* Testing.drawTotal(ListsIt)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("fitSound: a drawing that leaves the notes out silently", () =>
    Testing.fitSound(DropsNotes).pipe(Effect.flip, Effect.flatMap(fails), Effect.provide(Testing.fixedText())))

  it.effect("layoutHonest: a drawing that drops its rules silently", () =>
    Testing.layoutHonest(SaysNoRule).pipe(Effect.flip, Effect.flatMap(fails), Effect.provide(Testing.fixedText())))

  it.effect("nearStill: a drawing that drifts from its own last scene", () =>
    Testing.nearStill(Drifts).pipe(Effect.flip, Effect.flatMap(fails), Effect.provide(Testing.fixedText())))

  it.effect("patchInverse: a label that trims when it decodes", () =>
    Testing.patchInverse(TrimsLabels).pipe(Effect.flip, Effect.flatMap(fails)))

  it.effect("groupsCompose: a drawing whose marks name a group it does not draw", () =>
    Testing.groupsCompose(LostGroup).pipe(Effect.flip, Effect.flatMap(fails), Effect.provide(Testing.fixedText())))

  it.effect("paintOnly: a drawing that leaves a mark out in another accent", () =>
    Testing.paintOnly(AccentShy).pipe(Effect.flip, Effect.flatMap(fails), Effect.provide(Testing.fixedText())))

  it.effect("paintOnly: a drawing that leaves a mark out with other defs", () =>
    Testing.paintOnly(DefsShy).pipe(Effect.flip, Effect.flatMap(fails), Effect.provide(Testing.fixedText())))

  it.effect("reducedCuts: a drawing whose camera moves with its model, so a reduced transition pans", () =>
    Testing.reducedCuts(Pans).pipe(Effect.flip, Effect.flatMap(fails), Effect.provide(Testing.fixedText())))

  it.effect("eventLogHlcConvergenceLaw: replicas that replay by integer version, each its own edits first", () =>
    Effect.gen(function*() {
      const result = yield* Effect.flip(EcosystemLaws.eventLogHlcConvergenceLaw(Kanban, scenario, ByVersion))
      yield* fails(result)
      expect(result.message).toContain("do not agree")
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("eventLogHlcConvergenceLaw: replicas that replay without asking accept", () =>
    Effect.gen(function*() {
      const result = yield* Effect.flip(EcosystemLaws.eventLogHlcConvergenceLaw(Kanban, scenario, NoAccept))
      yield* fails(result)
      expect(result.message).toContain("not with the log replayed in time order")
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("eventLogHlcConvergenceLaw: a compaction that keeps the log's order", () =>
    Effect.gen(function*() {
      const result = yield* Effect.flip(EcosystemLaws.eventLogHlcConvergenceLaw(Kanban, scenario, LogOrder))
      yield* fails(result)
      expect(result.message).toContain("does not keep the events in time order")
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("roundTrip: a writer that drops the last edge", () =>
    Testing.roundTrip(DropsLastEdge, Testing.arbitrary(Diagram.make(Model, options))).pipe(
      Effect.flip,
      Effect.flatMap(fails)
    ))
})

describe("a law that checks nothing fails", () => {
  it.effect("given no models and drawing none, drawTotal fails rather than pass", () =>
    Effect.gen(function*() {
      const result = yield* Effect.flip(Testing.drawTotal(Diagram.make(Model, options), { models: [], runs: 0 }))
      yield* fails(result)
      expect(result.message).toContain("checked nothing")
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("layoutHonest fails when no model it drew has two parts to give a rule; a model given is its caller's", () =>
    Effect.gen(function*() {
      const alone: Model = { nodes: [{ id: "alone" }], edges: [] }
      const Alone = Diagram.make(Model, { ...options, guide: { ...options.guide, example: alone } })
      const result = yield* Effect.flip(Testing.layoutHonest(Alone, { runs: 0 }))
      expect(result.message).toContain("checked nothing: no model it drew has a rule, or two parts in one frame")
      yield* Testing.layoutHonest(Alone, { models: [alone] })
      // The toy's own example has two nodes in one group, which is enough to ask.
      yield* Testing.layoutHonest(Diagram.make(Model, options), { runs: 0 })
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("layoutHonest holds for a type whose parts have no ids, once a model has two of them", () =>
    Effect.gen(function*() {
      const Rows = Schema.Struct({
        rows: Part.collection(Schema.Struct({ name: Schema.String }), { role: "node", label: "name" })
      })
      const listing = (...names: ReadonlyArray<string>) =>
        Diagram.make(Rows, {
          name: "listing",
          drawing: () => Effect.succeed({ ...Scene.empty(100, 100), type: "listing", title: "Rows" }),
          guide: { use: "Rows.", avoid: "Else.", example: { rows: Array.map(names, (name) => ({ name })) } }
        })
      yield* Testing.layoutHonest(listing("one", "two"), { runs: 0 })
      const result = yield* Effect.flip(Testing.layoutHonest(listing("one"), { runs: 0 }))
      expect(result.message).toContain("checked nothing")
      // Of the 50 it draws by itself some have two rows.
      yield* Testing.layoutHonest(listing("one"))
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("reducedCuts fails on a drawing that no edit changes, and needs the guide example alone to see one", () =>
    Effect.gen(function*() {
      const Still = Diagram.make(Model, {
        ...options,
        name: "toy-still",
        drawing: (_model, context) => drawing(example, context)
      })
      const result = yield* Effect.flip(Testing.reducedCuts(Still, { runs: 5 }))
      expect(result.message).toBe("checked nothing: no edit changed a drawing, so nothing could slide")
      // Without its first node, "draft", the toy's example loses that box: an edit that shows, with none drawn.
      yield* Testing.reducedCuts(Diagram.make(Model, options), { runs: 0 })
    }).pipe(Effect.provide(Testing.fixedText())))
})
