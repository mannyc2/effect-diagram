/**
 * The drawing contract `Diagram` and `Fit` share with their implementation (`./draw.ts`, `./streams.ts`,
 * `./served.ts`, `../kits/*`) and with `Mermaid`: what a type's drawing gets and returns, its forms, and the members
 * `Diagram.make` attaches. `Diagram` and `Fit` re-export them.
 */
import type * as Data from "@effect-diagram/doc/Data"
import type * as Kernel from "@effect-diagram/doc/Kernel"
import type * as Part from "@effect-diagram/doc/Part"
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Solver from "@effect-diagram/layout/Solver"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Visual from "@effect-diagram/scene/Visual"
import type * as Text from "@effect-diagram/text/Text"
import type * as Differ from "effect/Differ"
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import type * as Optic from "effect/Optic"
import type * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import type * as Schema from "effect/Schema"
import type { Override, Placeless } from "../catalog/catalogTypes.ts"

export const TypeId = "~effect-diagram/core/Diagram" as const
export type TypeId = typeof TypeId

/**
 * What a drawing gets for one attempt: everything explicit, nothing ambient. Named for what it is, so it never shadows
 * `effect/Context`.
 */
export interface DrawAttempt {
  /** The look for this type, already merged with the model's `look` and refined per type. */
  readonly look: Look.Look
  /**
   * The look's rules resolved for this model, over the type's own styles (`Drawable.styles`): read what you measure
   * or place from it (`Look.Shaping`, and `hidden`); the draw paints fill, stroke, width, dash, opacity and text
   * colour on every mark by its part and role, but the fields the type `draws` itself. A drawing that gives a visual
   * paints its marks with it (`Look.paint`), as the draw would: the draw's painting then leaves them as they are.
   */
  readonly style: Look.Resolved
  /** The room in CSS px, or undefined for natural size. */
  readonly width: number | undefined
  readonly measure: Text.Measure
  /** Settings for this attempt: type defaults, then a form's (unset keys only), the model's, the draw's layer. */
  readonly settings: Layout.Settings
  /**
   * The engines this draw offers, the type's own first, whether each places at once, in slices or by waiting. A drawing
   * that runs an engine hands them on (`{ engines }`), so a group in its graph may name any of them.
   */
  readonly engines: ReadonlyArray<Layout.Engine>
  /**
   * The last drawing of this diagram as a prepared visual, so an edit moves only what it must: given only to the
   * attempt that drew it (its form, as tight and as turned), else undefined. Its `scene` is the last scene (what a
   * layout engine starts from); a drawing that returns a visual is prepared over it, reusing its unchanged subtrees.
   */
  readonly previous: Visual.PreparedVisual | undefined
  /**
   * What the form's `needs` worked out for this attempt (`Need.prepared`): the type's own, so a drawing measures once.
   * Absent when the form has no `needs`, or fitting had no call to ask it.
   */
  readonly prepared?: unknown
}

/** What a drawing gives (contract C1): the scene it drew, or a visual that the draw prepares (`Visual.prepare`). */
export type Picture = Scene.Scene | Visual.Visual

/**
 * A type's drawing: an Effect of its picture, `Effect.succeed(scene)` when it is quick. It waits where it must, on a
 * layout engine or a visual's custom layout; a long one of its own runs in `Kernel.cooperative`, whose `peek` may show
 * the scenes it has on the way (`Kernel.Provisional`).
 */
export interface Drawing<in M, R = never> {
  (model: M, attempt: DrawAttempt): Effect.Effect<Picture, Solver.LayoutError | Kernel.BudgetExceeded, R>
}

/** A lint rule: warnings that never fail a check (an unconnected node, a label too long for any form). */
export interface Lint<in M> {
  (model: M): ReadonlyArray<Problem.Problem>
}

/**
 * Whether a type's drawing gives a part no mark by design: a block diagram's space is empty cells, a flowchart's
 * invisible line only spaces its ends. The drawing says nothing of such a part, where one it had to leave out is
 * reported `omitted`; `fitSound` expects a mark for every other part.
 */
export interface Unmarked<in M> {
  (model: M, part: Part.Ref): boolean
}

/** What an agent reads before writing a model of this type; `toJsonSchema` supplies the schema. */
export interface Guide<out M = unknown> {
  readonly use: string
  readonly avoid: string
  readonly example: M
}

/**
 * The Schema-free members a drawing needs: what `draw` takes. A type's `draw` module exports one (`drawable`), so a
 * page that draws typed models loads no Schema; its `lint` comes along, so the drawing reports the type's own
 * problems too.
 */
export interface Drawable<M> {
  readonly name: string
  readonly drawing: Drawing<M>
  readonly forms: ReadonlyArray<Form<M>>
  readonly engines: ReadonlyArray<Layout.Engine>
  readonly lint?: ReadonlyArray<Lint<M>> | undefined
  /**
   * The type's words for a model, for those who cannot see its drawing: each drawing carries them as its scene's
   * `description`, where neither the model nor the drawing gives one.
   */
  readonly describe?: ((model: M) => string) | undefined
  /**
   * How a page with no Schema keys its parts, for look rules to find a mark's: absent, as `Part.collection` does by
   * default, each list in the model by `id`, else `from->to`, else index. A diagram keys them by its catalog.
   */
  readonly collections?: ReadonlyArray<Part.Keying> | undefined
  /**
   * The rule fields its drawing honours itself from `DrawAttempt.style` besides `hidden`: what it measures or places
   * (`Look.Shaping`; a rule setting another is `unhonored`) and paint it derives (a wash of a rule's fill), which the
   * draw leaves as drawn. A function gives them for the fitted scene when forms differ.
   */
  readonly draws?:
    | ReadonlyArray<keyof Look.Style>
    | ((scene: Scene.Scene) => ReadonlyArray<keyof Look.Style>)
    | undefined
  /** The model as look rules see it, with fields its drawing derives for them to test (a mind map's `depth`). */
  readonly derive?: ((model: M) => M) | undefined
  /**
   * The type's own style for some parts, by key (a fork's filled bar, a C4 person's tone), under the look's rules:
   * `DrawAttempt.style` gives it merged with them, and the draw paints it as it paints them.
   */
  readonly styles?: ((model: M) => Iterable<readonly [part: string, style: Look.Style]>) | undefined
}

/** What `make` builds around a model Schema, the Schema aside. */
export interface Members<M> extends Drawable<M> {
  readonly catalog: Part.Catalog
  /** How its parts are keyed, from the catalog: each collection's id field and an edge's two ends. */
  readonly collections: ReadonlyArray<Part.Keying & { readonly id: string }>
  readonly lint: ReadonlyArray<Lint<M>>
  /** The type's words for a model: its own (`Options.describe`), else words from the catalog and the labels. */
  readonly describe: (model: M) => string
  readonly guide: Guide<M>
  /** How a table maps onto the model; none: columns map onto the first collection's fields by header. */
  readonly table: Option.Option<Data.Table>
  /** The type's own drags over the generated ones (`DragTarget.generate`); none: the generated `all`. */
  readonly drag: Option.Option<Override<M>>
  /** The moves its drawing gives a part no place in, never generated (`Options.placeless`); none: every move has one. */
  readonly placeless: Placeless<M> | undefined
  /** The parts its drawing gives no mark by design (`Options.unmarked`); none: it marks every part or reports it. */
  readonly unmarked: Unmarked<M> | undefined
  /** The type's own problem codes, empty when none: each problem it raises has one of them or a built-in one. */
  readonly codes: ReadonlyArray<Problem.TypeCodeInfo>
}

/** What `select` takes besides the collection: every field narrows, as `Part.Select`'s do. */
export interface SelectOptions<A> {
  /** Field tests on the part's own data, by its field names: a test, or a value the field must equal. */
  readonly where?: Partial<{ readonly [F in keyof A]: Part.Test | A[F] }> | undefined
  readonly ids?: ReadonlyArray<string> | undefined
  /** A class the model gives a part (Mermaid `classDef`, or a `class` field). */
  readonly class?: string | undefined
  /** A mark role from the scene. */
  readonly role?: (typeof Part.MARK_ROLES)[number] | undefined
}

/**
 * A diagram type: an immutable struct holding its model Schema (`schema`, never changed, so every Schema API takes
 * it as it is: decode, encode, JSON Schema, optics, nesting in another Schema) beside the members `make` built.
 */
export interface Diagram<M, E = M> extends Members<M>, Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  /** The model Schema, as given to `make`. */
  readonly schema: Schema.Codec<M, E>
  /** One part's reference, for the board, the look's rules and agents: `{ collection, id }`. */
  readonly part: <K extends Part.Collections<M>>(collection: K, id: string) => Part.Ref
  /** A typed by-id optic on one part (`Part.at`): the edit primitive for code. */
  readonly at: <K extends Part.Collections<M>>(collection: K, id: string) => Optic.Optional<M, Part.ElementOf<M, K>>
  /**
   * A `Part.Select` over one collection, its `where` keyed by the collection's own fields: a field it does not have,
   * or a value of the wrong type, does not compile. The selector is plain JSON, as `Part.Select` is.
   */
  readonly select: <K extends Part.Collections<M>>(
    collection: K,
    options?: SelectOptions<Part.ElementOf<M, K>>
  ) => Part.Select
  /** The model's `effect/Differ`: a change is a `Patch`, diffed and applied through the Schema (`Patch.differ`). */
  readonly differ: Differ.Differ<M, Patch.Patch>
}

// oxlint-disable-next-line typescript/no-explicit-any -- declared: M is invariant, so only any spans every type
export type Any = Diagram<any, any>

/** What a draw takes besides the model. */
export interface DrawOptions {
  /** Default the look around the draw (`Look.Current`), `Look.standard` unless provided; the scene records which. */
  readonly look?: Look.Look | undefined
  /** The room in CSS px. Absent: the look's `readingWidth`. A type's `maxWidth` caps a given width. */
  readonly width?: number | undefined
  readonly minText?: number | undefined
  /** A layout layer over the model's settings (a file, props, an agent's rules). */
  readonly layout?: Layout.Settings | undefined
  /**
   * The last drawing of this diagram, as its prepared visual (`Drawn.prepared`) or its scene: the graph engines start
   * from it, so an edit moves only what it must.
   */
  readonly previous?: Visual.PreparedVisual | Scene.Scene | undefined
}

/**
 * A drawing and everything found on the way: the type's lint, layout and fit problems. Every number in the scene is
 * one SVG draws, within single precision's ±3.4028235e38: a mark holding one past it is left out, and said `omitted`
 * at each part it draws or shows; a named point holding one is dropped; a size past it is the size of the marks kept.
 */
export interface Drawn<M = unknown> {
  /** The model drawn: the one given, or what salvage made of unknown input. */
  readonly model: M
  /**
   * The drawing as a prepared visual, whose `scene` is `scene`: what `Visual.evaluate` and a next draw's `previous`
   * take. `Visual.prepare`'s own for a type whose drawing gives a visual; else the scene standing as one.
   */
  readonly prepared: Visual.PreparedVisual
  readonly scene: Scene.Scene
  readonly problems: ReadonlyArray<Problem.Problem>
  /** The form drawn (`scene.fit.form`): "wide", "tall", "rail"; "as-is" for a type with one form. */
  readonly form: string
}

/** A named way to draw a type at some widths. */
export interface Form<in M> {
  readonly name: string
  /** Settings this form wants; only keys the author left unset are taken. */
  readonly settings?: ((model: M, width: number) => Layout.Settings) | undefined
  /**
   * A restatement of the model for this form (edge labels as numbered notes, a long title shortened with the full
   * text kept for screen readers), reported in `fit.changes` and as problems. Never removes a part silently.
   */
  readonly restate?: ((model: M, width: number) => Patch.Patch) | undefined
  /** `false`: the form has nothing to tighten (a chart, a track type), so the ladder does not lay it out twice. */
  readonly tight?: false | undefined
  /**
   * What the form needs, when the type can tell before laying it out (from the attempt's own context, so it can
   * measure). An attempt that could then neither fit nor scale within the text floor is passed by unlaid, its
   * estimate kept in `fit.tried`; the last form the author's direction holds is always laid out.
   */
  readonly needs?: ((model: M, attempt: DrawAttempt) => Need) | undefined
}

/** What a form needs: at least `width`, and its smallest text at most `smallestText` (0 when it may draw none). */
export interface Need {
  readonly width: number
  readonly smallestText: number
  /** What finding it worked out (the parts measured, say), handed to the attempt's drawing (`DrawAttempt.prepared`). */
  readonly prepared?: unknown
}
