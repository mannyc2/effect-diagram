/**
 * `effect-diagram/testing`: deterministic measuring, random valid models from the catalog, and laws every type
 * must pass. Every built-in type runs the laws in CI over generated models and over its examples; the docs app's
 * examples are tests too.
 *
 * Laws:
 * - `drawTotal`: drawing never throws, for any valid model and for salvaged and prefix-streamed input (`Diagram.prefixes`),
 *   and every problem on the way has a built-in code or one the type lists in its `codes`, at its code's severity
 *   (exempting only the two declared refusals: `omitted` at `error` from a drawing that threw, and `unsupported` at
 *   `error` from a write refusal).
 * - `roundTrip`: decode then encode is stable for every codec (Mermaid, line form, data formats).
 * - `patchInverse`: applying a diff then its inverse gives back the model.
 * - `fitSound`: at every width from 320 to 1440 px the drawing fits or reports `scrolls`, keeps its text at the
 *   floor, and draws every part or reports it `omitted`, but a part the model's own look hides.
 * - `layoutHonest`: every layout rule is honoured or reported `unhonored`, `unmet`, `clash` or `pin-against-flow` at
 *   its pointer.
 * - `nearStill`: a drawing given its own scene as `previous` is drawn the same: an edit of nothing moves nothing.
 * - `corpus`: every one of the 522 Mermaid corpus examples of a type reads, writes and reads back equal, and
 *   draws, with no code the type does not list. Fidelity per type is a budget (j1: the four designs hold 30-42 of 55
 *   hard-type examples).
 * - `dragFeel`: the feel laws of the type's drags (specs/04 §4.1), by the drag group's black-box suite with no browser,
 *   every law over every part the type lets a pointer drag.
 * - `groupsCompose`: a drawing put in one more group is moved, scaled and faded by it, and every mark's opacity stays
 *   within [0, 1].
 * - `paintOnly`: a look that changes only colours moves nothing the type draws, and one that changes only defs is
 *   painted by `Scene.repaint` as a draw would.
 * - `cameraText`: a camera that shrinks the type's text under the look's floor is reported by `Motion.audit`.
 * - `reducedCuts`: with reduced motion, an edit's transition cuts or cross-fades, and slides nothing.
 *
 * A law checks the type's guide example, then models `arbitrary` draws, as a property (`Arbitrary.checkEffect`): a
 * failure reports the smallest model that still breaks the law, and a token that replays it (`LawOptions.replay`).
 * The laws run under any test runner: nothing here imports one, and nothing runs an Effect.
 *
 * `TestSession` drives the headless `Board` as a hand drives a view, with time on the TestClock. `TestAgent`, the
 * agent verbs on a TestSession, is its own entry (`effect-diagram/testing/agent`), so only the tests that use it load
 * the verbs.
 *
 * The test kits (U-recommended): `geometry` checks where a part is drawn, on the scene shown; `edits` makes random
 * valid edits of a model, for property tests of an app's own edit handling; `TestMotion` plays a motion on the
 * TestClock and reads the scene on screen at any moment; `snapshot` writes a scene as stable text for snapshot tests.
 *
 * `arbitrary`, `roundTrip` and `edits` expose `effect/Arbitrary`, which Effect 4 marks unstable, so they and the
 * module are tagged unstable; the module is reached by its path, never through the root barrel.
 *
 * @stability unstable
 * @since 1.0.0
 */
export type { LawResult } from "./law.ts"

/** The headless `Board` driven with no Effect UI, on the TestClock: presses, drags, keys, resizes and frames. */
export * as TestSession from "./session.ts"

export { fixedText, TestTextMetrics } from "./text.ts"

export { arbitrary, type LawOptions } from "./models.ts"

export { drawTotal, fitSound, nearStill } from "./drawLaws.ts"

export { corpus, patchInverse, roundTrip } from "./formLaws.ts"

export { geometry, layoutHonest } from "./layoutLaws.ts"

export { contrast, paintOnly } from "./lookLaws.ts"

export { groupsCompose } from "./sceneLaws.ts"

/**
 * `VisualLaws`: the laws of `Visual` itself (ownership, cycles, determinism, sealing, the Stage-1 cache, connectors
 * under live moves, bounds, group runs and ids drawn once), each over visuals drawn at random (testing/visualLaws.ts).
 */
export * as VisualLaws from "./visualLaws.ts"

/**
 * `SceneLaws`: Layer 0's plain laws (spec 02 §4): `zoomAnchorLaw`, `projectUnprojectRoundTripLaw`, `flightLaw`, `mixContinuous`,
 * `mixOklabAgrees`, `inGamut` and `viewportSchemaRoundTrip`; a trace stops on the outline farthest along
 * (`traceOnBoundary`), moves with the mark's map (`traceAffine`) and is total (`traceTotal`); the R-tree agrees with a
 * brute force (`indexAgrees`); and groups compose (`groupsCompose`).
 */
export * as SceneLaws from "./sceneLaws.ts"

/**
 * `MorphLaws`: the laws of `@effect-diagram/morph` (spec 03 §4): a turned blend keeps its area (`noCollapseLaw`),
 * the union never pops (`unionContinuityLaw`), star-shaped morphs stay simple (`noBowTieLaw`), a guarded text keeps
 * its contrast (`contrastNeverBelowLaw`), springs step as a semigroup (`stepSemigroupLaw`) and retarget C¹
 * (`retargetC1Law`), and a sprung curve starts at its spring's velocity (`curveStartVelocityLaw`).
 */
export * as MorphLaws from "./morphLaws.ts"

export { cameraText, reducedCuts } from "./motionLaws.ts"

/**
 * `MotionLaws`: the temporal algebra's laws (spec 03 §4): `afterPreviousAssociative`, `frameExactBoundaries`,
 * `noSilentOverlap`, `extrapolationModes`, `paintOnlySignalsPrepareOnce` and `playerLifecycleAndZeroLeak`, each over
 * values drawn from a Schema; with the diagram motion laws `cameraText` and `reducedCuts`.
 */
export * as MotionLaws from "./motionLaws.ts"

/** `TestMotion`: a motion played on the TestClock, frame by frame, and the scene on screen (testing/motion.ts). */
export * as TestMotion from "./motion.ts"

export { type Edit, edits } from "./edits.ts"

export { snapshot } from "./snapshot.ts"

export { laws } from "./laws.ts"

export * as ContextLaws from "./contextLaws.ts"
export { dragFeel, type DragFeelOptions } from "./drag.ts"

/**
 * `LayerTransparencyLaws`: a public value behaves as itself however it is held (`wrappingLaw`, PAT-19), Layout keeps
 * no global state (`layoutZeroGlobalStateLaw`), and a suite holds under each provider (`providerSubstitutionLaw`).
 */
export * as EffectLaws from "./effectLaws.ts"
export * as LayerTransparencyLaws from "./layerTransparency.ts"

/**
 * `SolverLaws`: the layout solver in context keeps its promises: each distinct request solved once, concurrently
 * (`effectEngineSinglePassLaw`), what it says it honours held (`capabilitiesHonestLaw`), and `Layout.route` sending each
 * request to exactly one solver (`routeTotalLaw`).
 */
export * as SolverLaws from "./solverLaws.ts"

/**
 * `RenderLaws`: what PNG and video output promise (literal PNG writing, fixed strokes in PNG, one read per frame,
 * frames drawn into the buffers they gave back, a cut stream closing its session, layer reuse drawing the same pixels,
 * and one read per picture), each under the program's rasterizer.
 */
export * as RenderLaws from "./renderLaws.ts"

/**
 * `DiagramLaws`: a diagram is a frozen struct beside its Schema (`diagramBuilderImmutableLaw`), draws through the
 * public `Visual` (`diagramUsesPublicVisualLaw`), folds to JSON and back with its closures by registered key
 * (`visualFoldRoundTripLaw`), and keeps defects apart from typed draw errors (`drawSeparatesDefectLaw`).
 */
export * as DiagramLaws from "./diagramLaws.ts"

/**
 * `StoryLaws`: a story keeps D2's three inheritance rules apart, held by what it draws (`storyInheritanceLaw`): a
 * layer inherits nothing, a scenario the base only, a step the step before it; and a story goes through
 * `Story.SpecSchema`'s JSON and back to the same entries; `storyInheritanceProperty` checks it over generated models.
 */
export * as StoryLaws from "./storyLaws.ts"

/**
 * `EcosystemLaws`: what the opt-in integrations promise, with no network, model provider or platform: `Assets.layerHttp`
 * refusing what it must (`assetsHttpSecurityLaw`), an AG-UI run's events in order (`agUiStreamProtocolLaw`), a live
 * theme reaching a running board (`hotReloadServiceLaw`), a video's frames the same whichever encoder takes them
 * (`encoderSwapLaw`), and two boards that edit one document at once over an event log converging, a drag in hand kept
 * (`eventLogHlcConvergenceLaw`). The event log law exposes `effect/eventlog`, which Effect 4 marks unstable, so the
 * group is tagged unstable with it.
 * @stability unstable
 */
export * as EcosystemLaws from "./ecosystemLaws.ts"
export * as InteractionLaws from "./interactionLaws.ts"
