/**
 * A story as data (`Story.SpecSchema`), for an agent, MCP, AG-UI or the CLI to write and a file to keep: the base's
 * model and every later entry as what it is (a layer's model, a scenario's or a step's patch from the entry it
 * inherits from), with each entry's look, transition (its length and named curve) and rest. Models are their encoded
 * form; `fromSpec` checks each through the diagram.
 */
import * as Data from "@effect-diagram/doc/Data"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Transition from "@effect-diagram/morph/Transition"
import * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as EffectData from "effect/Data"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import type { Diagram } from "./diagramTypes.ts"
import * as Stories from "./story.ts"
import type { Entry, EntryOptions, Story } from "./storyTypes.ts"

const opt = Schema.optionalKey

/** How an entry moves in, as data: its length in ms and a named curve. */
const TransitionSpec = /*#__PURE__*/ Schema.Struct({
  duration: /*#__PURE__*/ opt(Schema.Finite),
  curve: /*#__PURE__*/ opt(Look.CurveSpecSchema)
})

const LookSpec = /*#__PURE__*/ opt(Look.OverrideSchema)
const TransitionField = /*#__PURE__*/ opt(TransitionSpec)
const HoldSpec = /*#__PURE__*/ opt(Schema.Finite)

/** An entry after the base as data: a layer's model, or a scenario's or a step's patch. */
export const EntrySpec = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.TaggedStruct("Layer", {
    id: Schema.String,
    model: Schema.Unknown,
    look: LookSpec,
    transition: TransitionField,
    hold: HoldSpec
  }),
  /*#__PURE__*/ Schema.TaggedStruct("Scenario", {
    id: Schema.String,
    patch: Patch.Patch,
    look: LookSpec,
    transition: TransitionField,
    hold: HoldSpec
  }),
  /*#__PURE__*/ Schema.TaggedStruct("Step", {
    id: Schema.String,
    patch: Patch.Patch,
    look: LookSpec,
    transition: TransitionField,
    hold: HoldSpec
  })
])
export type EntrySpec = typeof EntrySpec.Type

/** An entry's kinds, matched by tag; taken from the proxy once, here. */
const { $match: matchEntry } = /*#__PURE__*/ EffectData.taggedEnum<EntrySpec>()

/** A story as data: its type's name, its base (id and encoded model) and its later entries in order. */
export const SpecSchema = /*#__PURE__*/ Schema.Struct({
  type: Schema.String,
  base: /*#__PURE__*/ Schema.Struct({
    id: Schema.String,
    model: Schema.Unknown,
    look: LookSpec,
    transition: TransitionField,
    hold: HoldSpec
  }),
  entries: /*#__PURE__*/ Schema.Array(EntrySpec)
}).annotate({
  description: "A storyboard of one diagram: a base model, then layers (fresh models), scenarios (patches from the " +
    "base) and steps (patches from the step before), each with an optional look, transition and rest in ms"
})
export type Spec = typeof SpecSchema.Type

const isCurveSpec = /*#__PURE__*/ Schema.is(Look.CurveSpecSchema)

/** An entry's transition as data: its length in ms and its curve when it is a named one; the rest is code. */
const transitionSpec = (t: Transition.TransitionOptions | undefined): typeof TransitionSpec.Type | undefined => {
  if (t === undefined) return undefined
  const duration = Stories.msOf(t.duration)
  return {
    ...(duration === undefined ? {} : { duration }),
    ...(t.curve !== undefined && isCurveSpec(t.curve) ? { curve: t.curve } : {})
  }
}

const optionsSpec = <M>(e: Entry<M>) => {
  const transition = transitionSpec(e.transition)
  return {
    ...(e.look === undefined ? {} : { look: e.look }),
    ...(transition === undefined ? {} : { transition }),
    ...(e.holdMs === undefined ? {} : { hold: e.holdMs })
  }
}

/** The model as the diagram encodes it, or as it is when it does not encode (a model a function made badly). */
const encoded = <M, E>(diagram: Diagram<M, E>, model: M): unknown =>
  Result.getOrElse(Schema.encodeUnknownResult(diagram.schema)(model), () => model)

/**
 * A story as data. A scenario and a step keep the patch they were given, or the diff `differ` takes when they were
 * given a function, and one that did not apply is kept as given (`fromSpec` refuses it again, with the same problems);
 * a transition keeps its length and a named curve (a curve or matching made of code has no data).
 */
export const toSpec = <M, E>(self: Story<M, E>): Spec => {
  const base = Array.headNonEmpty(self.entries)
  return {
    type: self.diagram.name,
    base: { id: base.id, model: encoded(self.diagram, base.model), ...optionsSpec(base) },
    entries: Array.map(Array.tailNonEmpty(self.entries), (e): EntrySpec =>
      e.kind === "layer"
        ? { _tag: "Layer", id: e.id, model: encoded(self.diagram, e.model), ...optionsSpec(e) }
        : e.kind === "scenario"
        ? { _tag: "Scenario", id: e.id, patch: e.refused ?? e.patch, ...optionsSpec(e) }
        : { _tag: "Step", id: e.id, patch: e.refused ?? e.patch, ...optionsSpec(e) })
  }
}

const entryOptions = (spec: Omit<EntrySpec, "_tag" | "model" | "patch">): EntryOptions => ({
  ...(spec.look === undefined ? {} : { look: spec.look }),
  ...(spec.transition === undefined ? {} : { transition: spec.transition }),
  ...(spec.hold === undefined ? {} : { hold: spec.hold })
})

/** A spec of another type: refused before any model is read, saying which type it is for. */
const otherType = (spec: Spec, name: string): Problem.DiagramError =>
  new Problem.DiagramError({
    reason: new Problem.Invalid({
      problems: [Problem.make("wrong-value", "/type", `this story is for "${spec.type}", not "${name}"`)]
    })
  })

/** A story from data already known to be of this type. */
const fromChecked = <M, E>(diagram: Diagram<M, E>, spec: Spec): Result.Result<Story<M, E>, Problem.DiagramError> =>
  Result.flatMap(Data.check(diagram.schema, spec.base.model), (base) =>
    Array.reduce(
      spec.entries,
      Result.succeed(Stories.make(diagram, base, { id: spec.base.id, ...entryOptions(spec.base) })),
      (acc: Result.Result<Story<M, E>, Problem.DiagramError>, e) =>
        Result.flatMap(acc, (story): Result.Result<Story<M, E>, Problem.DiagramError> =>
          matchEntry(e, {
            Layer: (e) =>
              Result.map(Data.check(diagram.schema, e.model), (m) => Stories.layer(story, e.id, m, entryOptions(e))),
            Scenario: (e) => Result.succeed(Stories.scenario(story, e.id, e.patch, entryOptions(e))),
            Step: (e) => Result.succeed(Stories.step(story, e.id, e.patch, entryOptions(e)))
          }))
    ))

/**
 * A story from its data: refused if it is for another type, then the base and every layer's model checked through
 * the diagram (the first that fails fails it, with its problems), each scenario and step's patch applied as
 * `Story.scenario` and `Story.step` apply one.
 */
export const fromSpec = <M, E>(diagram: Diagram<M, E>, spec: Spec): Result.Result<Story<M, E>, Problem.DiagramError> =>
  spec.type !== diagram.name ? Result.fail(otherType(spec, diagram.name)) : fromChecked(diagram, spec)
