/**
 * The story law (spec 05 §3, law 5), `storyInheritanceLaw`: D2's three inheritance rules, each held by the parts a
 * story's drawing shows, not by the models alone:
 *
 * - a `layer` draws exactly the parts its own model draws alone, none it did not inherit;
 * - a `scenario` draws the base changed by its override, and none of an earlier scenario's change;
 * - a `step` draws the step before it changed by its change, so a second step keeps the first step's change;
 *
 * and a story written as data (`Story.toSpec`) goes through `Story.SpecSchema`'s JSON and back (`Story.fromSpec`)
 * to the same entries, their ids, kinds, parents and models, and the same data again.
 *
 * The two changes it is given must each add a part the other does not, so the rules are told apart by what is drawn.
 * The law builds its story with `Story`'s own builders unless it is given others (`StoryParts`), which is how a
 * planted mutant (a scenario that inherits from the scenario before it, a step from the base, a layer that keeps the
 * step before it) is shown to fail it.
 *
 * `storyInheritanceProperty` checks the same over generated models (`arbitrary`): a base, its two changes each adding
 * a part of its own (`DiagramLaws.addPart`), and a layer's fresh model, from `seed`, shrinking to the smallest that
 * fails and replaying by token as the other laws do.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Story from "@effect-diagram/core/Story"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { brokenIf, check, checklist, type Claim, counted, refuted, type Tally } from "../internal/testing/run.ts"
import { arbitrary, type LawError, type ModelOptions } from "./models.ts"
import { addPart } from "./smallEditLaw.ts"

const LAW = "storyInheritance"

/** The parts a scene draws, sorted: what is compared. */
const partsOf = (scene: Scene.Scene): ReadonlyArray<string> =>
  Array.sort(
    Array.dedupe(Array.map(Scene.parts(scene), (p) => p.part)),
    (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  )

const sameParts = (a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean =>
  a.length === b.length && Array.every(a, (p, i) => b[i] === p)

const Json = /*#__PURE__*/ Schema.fromJsonString(Story.SpecSchema)
const writeSpec = /*#__PURE__*/ Schema.encodeUnknownResult(Json)
const readSpec = /*#__PURE__*/ Schema.decodeUnknownResult(Json)

/** Two models the same, as the diagram's `differ` finds them: no operation between them. */
const sameModel = <M, E>(diagram: Diagram.Diagram<M, E>, a: M, b: M): boolean => diagram.differ.diff(a, b).length === 0

/** The spec through its JSON and back to a story, and that story as data again, or why not. */
const roundTrip = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  story: Story.Story<M, E>
): ReadonlyArray<Claim> => {
  const spec = Story.toSpec(story)
  const written = writeSpec(spec)
  if (Result.isFailure(written)) return [["the spec writes as JSON", false, written.failure.message]]
  const read = readSpec(written.success)
  if (Result.isFailure(read)) return [["the spec's JSON reads back", false, read.failure.message]]
  const back = Story.fromSpec(diagram, read.success)
  if (Result.isFailure(back)) return [["the spec read back is a story", false, back.failure.message]]
  const again = writeSpec(Story.toSpec(back.success))
  const pairs = Array.zip(story.entries, back.success.entries)
  return [
    ["the story read back has as many entries", back.success.entries.length === story.entries.length],
    [
      "each entry read back has its id, kind, parent and model",
      Array.every(
        pairs,
        ([a, b]) => a.id === b.id && a.kind === b.kind && a.from === b.from && sameModel(diagram, a.model, b.model)
      )
    ],
    ["the story read back writes the same data", Result.isSuccess(again) && again.success === written.success]
  ]
}

/** The builders the law makes its story with: `Story`'s own (`storyParts`) unless a test plants a mutant of one. */
export interface StoryParts {
  readonly make: <M, E>(diagram: Diagram.Diagram<M, E>, base: M) => Story.Story<M, E>
  readonly scenario: <M, E>(self: Story.Story<M, E>, id: string, override: (base: M) => M) => Story.Story<M, E>
  readonly step: <M, E>(self: Story.Story<M, E>, id: string, change: (previous: M) => M) => Story.Story<M, E>
  readonly layer: <M, E>(self: Story.Story<M, E>, id: string, model: M) => Story.Story<M, E>
}

/** `Story`'s own builders, as the law takes them. */
export const storyParts: StoryParts = {
  make: (diagram, base) => Story.make(diagram, base),
  scenario: (self, id, override) => Story.scenario(self, id, override),
  step: (self, id, change) => Story.step(self, id, change),
  layer: (self, id, model) => Story.layer(self, id, model)
}

/** What the law claims of a story, and whether its changes tell the rules apart (true of one that does not draw). */
interface Inheritance {
  readonly apart: boolean
  readonly claims: ReadonlyArray<Claim>
}

/** D2's three inheritance rules on `diagram` from `base`, each a claim. */
const inheritance = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  base: M,
  a: (model: M) => M,
  b: (model: M) => M,
  fresh: M,
  parts: StoryParts = storyParts
): Effect.Effect<Inheritance, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const scenarios = parts.scenario(parts.scenario(parts.make(diagram, base), "scenario-a", a), "scenario-b", b)
    const story = parts.layer(parts.step(parts.step(scenarios, "step-a", a), "step-b", b), "layer", fresh)
    const expected = [base, a(base), b(base), a(base), b(a(base)), fresh]
    const drawn = yield* Effect.exit(Story.drawAll(story))
    const alone = yield* Effect.exit(Effect.forEach(expected, (m) => Diagram.draw(diagram, m), { concurrency: 1 }))
    if (Exit.isFailure(drawn)) return { apart: true, claims: [["the story draws", false, Cause.pretty(drawn.cause)]] }
    if (Exit.isFailure(alone)) {
      return { apart: true, claims: [["its models draw alone", false, Cause.pretty(alone.cause)]] }
    }
    const got = Array.map(drawn.value, (d) => partsOf(d.scene))
    const want = Array.map(alone.value, (d) => partsOf(d.scene))
    const at = (i: number) => sameParts(got[i] ?? [], want[i] ?? [])
    const claims: ReadonlyArray<Claim> = [
      ["the base draws its own parts", at(0)],
      ["scenario a draws the base changed by a", at(1)],
      ["scenario b draws the base changed by b, without scenario a's change", at(2)],
      ["step a draws the base changed by a", at(3)],
      ["step b draws step a changed by b, keeping step a's change", at(4)],
      ["the layer draws only its own model's parts, inheriting none", at(5)],
      [
        "each entry's model is the one its rule gives",
        Array.every(Array.zip(story.entries, expected), ([e, m]) => sameModel(diagram, e.model, m))
      ],
      [
        "each entry names the entry it inherits from",
        sameParts(Array.map(story.entries, (e) => `${e.id}<${e.from ?? ""}`), [
          "base<",
          "scenario-a<base",
          "scenario-b<base",
          "step-a<base",
          "step-b<step-a",
          "layer<"
        ])
      ],
      ...roundTrip(diagram, story)
    ]
    return { apart: !sameParts(want[4] ?? [], want[2] ?? []), claims }
  })

/**
 * D2's three inheritance rules on `diagram` from `base`, told apart by two changes (`a`, `b`) that each add a part the
 * other does not and a `fresh` model for a layer: scenarios `a` and `b` of the base, steps `a` then `b`, and a layer,
 * built with `parts` (`Story`'s own builders unless given).
 */
export const storyInheritanceLaw = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  base: M,
  a: (model: M) => M,
  b: (model: M) => M,
  fresh: M,
  parts?: StoryParts
): Effect.Effect<void, LawError, Text.TextMetrics> =>
  Effect.flatMap(
    inheritance(diagram, base, a, b, fresh, parts),
    ({ apart, claims }) =>
      checklist(LAW, [["the changes tell the rules apart: a adds a part b does not keep", apart], ...claims])
  )

/** A change adding a part keyed `key` (`addPart`), the model as the type checks it; the model as it was if none. */
const adding = <M, E>(diagram: Diagram.Diagram<M, E>, key: string) => (model: M): M =>
  Option.match(addPart(diagram, model, key), {
    onNone: () => model,
    onSome: (edit) => Result.getOrElse(Diagram.check(diagram, edit.model), () => model)
  })

/**
 * `storyInheritanceLaw` over generated models: the guide example with the guide example as the layer's model is
 * checked first, then `runs` pairs of a base and a fresh model drawn from `arbitrary`, each base one with a part to
 * copy (`addPart`), its changes adding parts keyed `story-a` and `story-b`. A pair whose changes are not drawn apart
 * (a look that hides every part) tells no rule apart and is passed over, but a law that told none apart fails. A
 * failure shrinks to the smallest pair that still fails and carries a `replay` token; models given
 * (`ModelOptions.models`) are each a base, with the guide example as their layer.
 */
export const storyInheritanceProperty = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: ModelOptions
): Effect.Effect<void, LawError, Text.TextMetrics> =>
  Effect.suspend(() => {
    const example = diagram.guide.example
    const editable = (m: M) => Option.isSome(addPart(diagram, m, "story-a"))
    const bases = Arbitrary.filter(arbitrary(diagram), editable)
    const given = options?.models === undefined
      ? [example]
      : Array.map(options.models, (m) => Diagram.salvage(diagram, m).model)
    const a = adding(diagram, "story-a")
    const b = adding(diagram, "story-b")
    const holds = (tally: Tally) => ([base, fresh]: readonly [M, M]) =>
      Effect.flatMap(inheritance(diagram, base, a, b, fresh), ({ apart, claims }) => {
        if (!apart) return Effect.void
        tally.checked++
        return brokenIf({ base, fresh }, refuted(claims))
      })
    return counted(LAW, "no model's two changes were drawn apart", (tally) =>
      check<readonly [M, M], Text.TextMetrics>(
        LAW,
        options?.models === undefined ? Arbitrary.all([bases, arbitrary(diagram)]) : undefined,
        Array.map(Array.filter(given, editable), (m) => [m, example] as const),
        holds(tally),
        options
      ))
  })
