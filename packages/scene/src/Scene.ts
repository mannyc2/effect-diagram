/**
 * A scene is what every type draws to and the only input to SVG, PNG, the board, motion, hit-testing and drag. It
 * is a flat list of marks with ids, roles, part keys and data rows, so writers and gestures treat all 33 types
 * alike. It records everything that shaped it: the look, the engine, the form, the width, and what fitting
 * changed or gave up. Scenes are plain immutable data; queries are plain functions with lazy per-scene indexes.
 *
 * Things that move together are a group: a mark names its group, a group its parent, and a group, like a mark, may
 * be posed (moved, scaled, turned or skewed about a spot of its box) and fade as one. The camera moves the world: a
 * root group takes it in full, in part (`parallax`) or not at all (`space: "viewport"`). Marks keep their own
 * geometry; queries read each where it is drawn (`worldTransform`), and writers draw each run of a group as one
 * element (`nested`).
 *
 * A picture is an `Image` mark: an address (`safeImageHref` says which load), a fit, a focus and round corners.
 * Writers draw a picture they cannot load as a dashed placeholder; `Assets` resolves `asset:` ids and embeds bytes.
 *
 * Hit-testing is code (`hit`, through the packed R-tree `index` builds once per scene), never invisible bands in the SVG.
 *
 * Geometry for whatever moves over a drawing: placements (`Camera.Placement`, `Camera.toSpace`) map a drawing into a
 * page and back, a page the library does not draw arrives as boxes and becomes a scene, outlines are measured by arc
 * length and trimmed, and marks deform after layout without a new layout.
 *
 * @since 1.0.0
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Text from "@effect-diagram/text/Text"
import * as Arr from "effect/Array"
import * as Combiner from "effect/Combiner"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import type * as Look from "./internal/look/lookTypes.ts"
import * as Defs from "./internal/scene/defs.ts"
import * as Hits from "./internal/scene/hit.ts"
import * as Images from "./internal/scene/image.ts"
import * as Lints from "./internal/scene/lint.ts"
import * as Manifests from "./internal/scene/manifest.ts"
import * as Outlines from "./internal/scene/outline.ts"
import * as Places from "./internal/scene/place.ts"
import * as Plain from "./internal/scene/scene.ts"
import type {
  Box,
  Contour,
  Deform,
  Defs as SceneDefs,
  EffectDef,
  Group,
  Image,
  Mark,
  Matrix,
  Outline,
  PageBox,
  Placement,
  Point,
  Role,
  Scene
} from "./internal/scene/sceneTypes.ts"
import { TypeId } from "./internal/scene/sceneTypes.ts"
import * as Space from "./internal/scene/space.ts"
import * as Spatial from "./internal/scene/spatial.ts"
import * as Traces from "./internal/scene/trace.ts"

export type { Placed } from "./internal/scene/image.ts"
export type { LintOptions } from "./internal/scene/lint.ts"
export type { Manifest } from "./internal/scene/manifest.ts"
export type { PlacementOptions, PlaceOptions, Spanning } from "./internal/scene/place.ts"
export type {
  BlendMode,
  Blur,
  Box,
  ClipShape,
  Contour,
  Deform,
  Defs,
  EffectDef,
  Ellipse,
  FillDef,
  Fit,
  Glow,
  Grain,
  Group,
  Icon,
  Image,
  ImageFit,
  Mark,
  MarkBase,
  Matrix,
  Origin,
  Outline,
  PageBox,
  Paint,
  Path,
  PatternKind,
  Point,
  Pose,
  Rect,
  Role,
  Scene,
  Shadow,
  Sticker,
  Stop,
  Swatch,
  Text
} from "./internal/scene/sceneTypes.ts"
export type { Nested, Posed } from "./internal/scene/space.ts"
export type { TraceOptions } from "./internal/scene/trace.ts"

/** A scene's packed R-tree over its marks where they are drawn (`index`): what meets a box, and what is nearest a point. */
export interface SpatialIndex {
  /** The ids of the marks whose boxes, where they are drawn, meet `box` (edges touching count), in the scene's order. */
  readonly search: (box: Box) => ReadonlyArray<string>
  /**
   * The ids of up to `k` marks nearest `point` by their boxes where they are drawn (0 inside one), those `keep` passes,
   * nearest first and, at the same distance, in the scene's order.
   */
  readonly kNearest: (point: Point, k: number, keep?: (id: string) => boolean) => ReadonlyArray<string>
}

/** The scene Schema, built on first use. Numbers may be non-finite (`lint` reports them); `given` may be absent. */
// dprint-ignore: the fields of each mark, a few per line
const codec = () => {
  // A scene keeps what it was drawn with, non-finite numbers too, for `lint` to report.
  /* oxlint-disable effecttsgo/schema-number */
  const num = Schema.Number
  const str = Schema.String
  const opt = Schema.optionalKey
  const list = Schema.Array
  const matrix = Schema.Tuple([num, num, num, num, num, num])
  const origin = Schema.Union([
    Schema.Literals(["center", "top-left", "top", "top-right", "left", "right", "bottom-left", "bottom", "bottom-right"]),
    Schema.Tuple([num, num]), Schema.Struct({ x: num, y: num })
  ])
  const pose = Schema.Struct({
    x: opt(num), y: opt(num), scale: opt(Schema.Union([num, Schema.Tuple([num, num])])), rotate: opt(num),
    skew: opt(Schema.Tuple([num, num])), origin: opt(origin)
  })
  const outline = Schema.Struct({
    contours: list(Schema.Struct({ points: list(num), closed: Schema.Boolean })), fillRule: Schema.Literals(["nonzero", "evenodd"])
  })
  const clip = Schema.Union([
    Schema.TaggedStruct("Rect", { x: num, y: num, width: num, height: num, radius: opt(num) }),
    Schema.TaggedStruct("Ellipse", { cx: num, cy: num, rx: num, ry: num }),
    Schema.TaggedStruct("Outline", { outline })
  ])
  const group = Schema.Struct({
    id: str, parent: opt(str), space: opt(Schema.Literals(["world", "viewport"])), parallax: opt(num), pose: opt(pose),
    transform: opt(matrix), opacity: opt(num), clip: opt(clip), effect: opt(Defs.EffectNames), blend: opt(Defs.BlendMode)
  })
  const base = {
    id: str,
    role: Schema.Literals(Part.MARK_ROLES),
    part: opt(str), parts: opt(list(str)), row: opt(num), key: opt(str), class: opt(str),
    paint: opt(Schema.Struct({
      fill: opt(str), stroke: opt(str), strokeWidth: opt(num), strokeScaling: opt(Schema.Literals(["scale", "fixed"])),
      dash: opt(list(num)), dashOffset: opt(num),
      cap: opt(Schema.Literals(["butt", "round", "square"])), opacity: opt(num), head: opt(str), tail: opt(str),
      effect: opt(Defs.EffectNames), blend: opt(Defs.BlendMode)
    })),
    layer: opt(str), group: opt(str), pose: opt(pose), label: opt(str), link: opt(str), transform: opt(matrix),
    clip: opt(clip)
  }
  const mark = Schema.Union([
    Schema.TaggedStruct("Rect", { ...base, x: num, y: num, width: num, height: num, radius: opt(num) }),
    Schema.TaggedStruct("Ellipse", { ...base, cx: num, cy: num, rx: num, ry: num }),
    Schema.TaggedStruct("Path", { ...base, outline }),
    Schema.TaggedStruct("Text", {
      ...base, x: num, y: num, lines: list(str), widths: list(num), font: Text.Font,
      anchor: Schema.Literals(["start", "middle", "end"])
    }).check(Schema.makeFilter((t) => (t.lines.length === t.widths.length ? undefined : "lines and widths must match"))),
    Schema.TaggedStruct("Icon", { ...base, x: num, y: num, size: num, name: str }),
    Schema.TaggedStruct("Image", {
      ...base, x: num, y: num, width: num, height: num, href: str, fit: opt(Schema.Literals(["cover", "contain", "fill"])),
      focus: opt(Schema.Tuple([num, num])), radius: opt(num), alt: opt(str),
      natural: opt(Schema.Struct({ width: num, height: num }))
    })
  ])
  const fit = Schema.Struct({
    form: str, tried: list(Schema.Struct({ form: str, needed: num, smallestText: num })),
    given: Schema.UndefinedOr(num).pipe(Schema.withDecodingDefaultKey(Effect.undefined)),
    needed: num, scale: num, smallestText: num,
    changes: Patch.Patch, problems: list(Problem.Problem)
  })
  return Schema.Struct({
    [TypeId]: Schema.tagDefaultOmit(TypeId), type: str, width: num, height: num, marks: list(mark), title: str, description: str, provisional: Schema.Boolean, fit,
    look: str, palette: Schema.Record(str, Schema.Struct({ light: str, dark: opt(str) })), engine: str,
    layout: list(Problem.Problem), points: Schema.Record(str, Schema.Struct({ x: num, y: num })),
    groups: opt(list(group)), camera: opt(matrix), defs: opt(Defs.Defs)
  }).annotate({ identifier: "Scene" })
  /* oxlint-enable effecttsgo/schema-number */
}

/**
 * The scene's Schema: scenes cross RPC, hydration and the board's props through it. Decoding brands the scene
 * (`TypeId`); encoding leaves the brand out, so the JSON is as it was.
 */
const SceneSchema: Schema.Codec<Scene, unknown> = /*#__PURE__*/ codec()

export {
  /**
   * The scene's Schema: scenes cross RPC, hydration and the board's props through it. Decoding brands the scene
   * (`TypeId`); encoding leaves the brand out, so the JSON is as it was.
   */
  SceneSchema as Schema
}

export {
  /** A scene's brand: an own string key every scene carries, so a spread keeps it. `isScene` checks it. */
  TypeId
}

/**
 * Whether a value is a scene: it carries the scene brand. Total: any value may be asked, and a plain object with
 * marks but no brand is not a scene.
 */
export const isScene = (u: unknown): u is Scene => Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId

/**
 * Two sets of defs as one, for `effect/Combiner`'s folds: each family (`fills`, `effects`) merged by name, the
 * second's def of a name replacing the first's, the others of both kept, and a family neither has left out. It is
 * associative, and `{}` changes nothing on either side. `place` puts a host's defs over its guest's this way, and
 * `Look.merge` a later look's over an earlier's; `repaint` keeps the same order, the look's over the scene's own.
 */
export const CombinerDefs: Combiner.Combiner<SceneDefs> = /*#__PURE__*/ Combiner.make(Places.combineDefs)

/**
 * A scene with some of its fields changed: what `f` returns replaces those fields, and the brand stays. The way to
 * derive a scene outside this module, in place of a spread that says nothing of what it keeps.
 */
export const modify: {
  (f: (scene: Scene) => Partial<Omit<Scene, TypeId>>): (self: Scene) => Scene
  (self: Scene, f: (scene: Scene) => Partial<Omit<Scene, TypeId>>): Scene
} = /*#__PURE__*/ dual(
  2,
  (self: Scene, f: (scene: Scene) => Partial<Omit<Scene, TypeId>>): Scene => ({ ...self, ...f(self), [TypeId]: TypeId })
)

/**
 * A point. Points, boxes and sizes are plain records, so `Equal.equals` and `Hash.hash` compare them by their fields: a
 * point made here and a `{ x, y }` written out are equal, as a cache keyed by geometry needs. (A value that carried
 * its own `Equal` would never equal a plain one, in Effect 4.)
 */
export const point = (x: number, y: number): Point => ({ x, y })

/** A box at `(x, y)`, `width` wide and `height` high: a plain record, compared by its fields (see `point`). */
export const box = (x: number, y: number, width: number, height: number): Box => ({ x, y, width, height })

/** A width and a height. */
export interface Size {
  /** How wide. */
  readonly width: number
  /** How high. */
  readonly height: number
}

/** A size `width` by `height`: a plain record, compared by its fields (see `point`). */
export const size = (width: number, height: number): Size => ({ width, height })

/**
 * The topmost mark of a part under a point (decorations are skipped): a shape within `slop` px (default 4), a line
 * within `slop + 2` px of its drawn curve, never its control polygon (cubics cut into chords within half a pixel,
 * by Wang's bound). A point a clip hides, the mark's own or a group's it sits in, is as far as the clip's edge.
 * Only the marks the scene's R-tree (`index`) finds near the point are measured. None when no part is under the point.
 */
export const hit: {
  (at: Point, slop?: number): (scene: Scene) => Option.Option<Mark>
  (scene: Scene, at: Point, slop?: number): Option.Option<Mark>
} = /*#__PURE__*/ dual(
  (args) => isScene(args[0]),
  (scene: Scene, at: Point, slop?: number): Option.Option<Mark> => Option.fromUndefinedOr(Hits.hit(scene, at, slop))
)

/** The marks within `radius` of a point, nearest first, each with its `distance` from the point (R-CHAR-05). */
export const near: {
  (at: Point, radius: number): (scene: Scene) => ReadonlyArray<{ readonly mark: Mark; readonly distance: number }>
  (scene: Scene, at: Point, radius: number): ReadonlyArray<{ readonly mark: Mark; readonly distance: number }>
} = /*#__PURE__*/ dual(3, Hits.near)

const idAt = (scene: Scene, i: number): Option.Option<string> =>
  Option.map(Option.fromUndefinedOr(scene.marks[i]), (m) => m.id)
const idsAt = (scene: Scene, indices: ReadonlyArray<number>): ReadonlyArray<string> =>
  Arr.getSomes(Arr.map(indices, (i) => idAt(scene, i)))

/**
 * The scene's packed R-tree (Sort-Tile-Recursive) over its marks' boxes where they are drawn, every group, pose and the
 * camera applied: built on first use and kept for the scene. A mark whose box is not a number is in none of its
 * answers. `hit` and `near` ask it which marks to measure.
 */
export const index = (self: Scene): SpatialIndex => ({
  search: (box) => idsAt(self, Spatial.searchIndices(self, box)),
  kNearest: (point, k, keep) =>
    idsAt(
      self,
      Spatial.nearestIndices(self, point, k, keep === undefined ? undefined : (i) => Option.exists(idAt(self, i), keep))
    )
})

/**
 * Where a ray from inside a mark, along `direction`, meets its outline where it is drawn (its transform and pose
 * applied): the outermost crossing, unless `options.hit` asks for the first, from the centre of the mark's own box
 * unless `options.origin` says otherwise. Exact on each cubic, and worked in the mark's own space, so a mark moved,
 * turned or scaled traces the same point moved, turned or scaled. With `stroke: "outer"` it stops past the stroke's
 * outer edge, and `setback` stops that much farther. With no crossing, where the ray leaves the outline's box. A mark
 * its map flattens (a scale of 0 on one axis or on both, so the map cannot be undone) is traced where it is drawn, as
 * a line or a point, as a mark with no area is: a ray along the line leaves it at its end, and any other ray from the
 * mark where it starts. None when the direction is 0 or not a number, the mark's map is not a number, its outline has
 * no box, or the ray misses that box; never a point that is not a number.
 */
export const trace: {
  (direction: Point, options?: Traces.TraceOptions): (self: Mark) => Option.Option<Point>
  (self: Mark, direction: Point, options?: Traces.TraceOptions): Option.Option<Point>
} = /*#__PURE__*/ dual((args) => isMark(args[0]), Traces.trace)

/** The distance from a point to a mark's outline; 0 inside a closed shape, and at least its clip's (R-CHAR-05). */
export const distance: {
  (at: Point): (mark: Mark) => number
  (mark: Mark, at: Point): number
} = /*#__PURE__*/ dual(2, Outlines.distance)

/** The mark with an id; none when the scene has no mark of that id. */
export const find: {
  (id: string): (scene: Scene) => Option.Option<Mark>
  (scene: Scene, id: string): Option.Option<Mark>
} = /*#__PURE__*/ dual(
  2,
  (scene: Scene, id: string): Option.Option<Mark> => Option.fromUndefinedOr(Plain.find(scene, id))
)

/** The marks that draw one part (`part`) or show it (`parts`). */
export const ofPart: {
  (part: string): (scene: Scene) => ReadonlyArray<Mark>
  (scene: Scene, part: string): ReadonlyArray<Mark>
} = /*#__PURE__*/ dual(2, Plain.ofPart)

/**
 * Where a line attaches to a mark, on a side or toward a point: where the ray from the centre of its box toward the
 * point first crosses its outline as drawn (the centre when none does).
 */
export const anchor: {
  (toward: Point | "top" | "right" | "bottom" | "left"): (mark: Mark) => Point
  (mark: Mark, toward: Point | "top" | "right" | "bottom" | "left"): Point
} = /*#__PURE__*/ dual(2, Outlines.anchor)

/** The tags a mark may have, one per kind of mark. */
const MARK_TAGS: ReadonlySet<string> = /*#__PURE__*/ new Set(["Rect", "Ellipse", "Path", "Text", "Icon", "Image"])

/**
 * Whether a value is a mark: an object with a mark's tag (`Rect`, `Ellipse`, `Path`, `Text`, `Icon`, `Image`) and a
 * string id. Total: any value may be asked.
 */
export const isMark = (u: unknown): u is Mark =>
  Predicate.hasProperty(u, "_tag") && Predicate.isString(u._tag) && MARK_TAGS.has(u._tag) &&
  Predicate.hasProperty(u, "id") && Predicate.isString(u.id)

/**
 * Any mark as an outline in its own space (its transform and pose not applied), each contour cut to at least
 * `segments` cubic segments, for morphing; rectangles keep their round corners. A path keeps its contours and fill
 * rule; any other mark is one closed contour.
 */
export const outline: {
  (segments?: number): (mark: Mark) => Outline
  (mark: Mark, segments?: number): Outline
} = /*#__PURE__*/ dual((args) => isMark(args[0]), Outlines.outline)

/**
 * A point along an outline by arc length (R-CHAR-08): at a distance in px or a share of the length, with the unit
 * tangent and its angle in degrees, so equal steps move at even speed. "30% along the edge from A to B" (R-CHAR-02)
 * is `pointAt(outline(edge), { share: 0.3 })`. The contours are walked one after the other, as listed. The
 * arc-length table is built once per contour.
 */
export const pointAt: {
  (
    at: { readonly distance: number } | { readonly share: number }
  ): (self: Outline) => { readonly point: Point; readonly tangent: Point; readonly angle: number }
  (
    self: Outline,
    at: { readonly distance: number } | { readonly share: number }
  ): { readonly point: Point; readonly tangent: Point; readonly angle: number }
} = /*#__PURE__*/ dual(2, Outlines.pointAt)

/** An outline's length in px, by arc length (R-CHAR-08): its contours' lengths added. */
export const length: (self: Outline) => number = Outlines.length

/**
 * The stretch of an outline between two shares of its length, a contour per piece: an edge drawn 60%, a line
 * unrolling (R-CHAR-08). A contour wholly inside the stretch stays closed if it was.
 */
export const trim: {
  (from: number, to: number): (self: Outline) => Outline
  (self: Outline, from: number, to: number): Outline
} = /*#__PURE__*/ dual(3, Outlines.trim)

/**
 * An outline of one contour through points, straight between each two: a path to send a mark along, open unless
 * `closed` (then a straight segment goes back to the first point).
 */
export const polyline: (points: ReadonlyArray<Point>, options?: { readonly closed?: boolean | undefined }) => Outline =
  Outlines.polyline

/**
 * An outline of the given contours, each a flat list of cubic points (`x0, y0`, then three points a segment), its
 * inside by `fillRule` ("nonzero", as SVG, unless given): a ring is an outer contour with an inner one turning the
 * other way (or any inner one under "evenodd"), and a glyph's holes are the same.
 */
export const cubicOutline: (contours: ReadonlyArray<Contour>, fillRule?: "nonzero" | "evenodd") => Outline =
  Outlines.cubicOutline

/**
 * A page's boxes as a scene (R-CHAR-04), in viewport or document coordinates: each box a `Rect` whose id and part
 * are the box's id, labelled by its name or text. `hit`, `near`, `anchor`, `surfaces`, `frame` and `parts` work on
 * it as on any drawing.
 */
export const fromPage: (boxes: ReadonlyArray<PageBox>, space: "viewport" | "document") => Scene = Plain.fromPage

/**
 * Every addressable part with its key, role, label and box, in reading order and the same for the same model
 * (R-CHAR-07): what a language model picks from instead of inventing coordinates, on a drawing or a page.
 */
export const parts: (
  scene: Scene
) => ReadonlyArray<{ readonly part: string; readonly role: Role; readonly label: string; readonly box: Box }> =
  Plain.parts

/**
 * The box around some marks plus padding, as drawn: what a camera frames or a note points at. Each id names a mark, a
 * part, or a group (all it holds); with no ids, every mark. None (all zero, then padded) when nothing is named.
 */
export const boundsOf: {
  (ids?: ReadonlyArray<string>, padding?: number): (self: Scene) => Box
  (self: Scene, ids?: ReadonlyArray<string>, padding?: number): Box
} = /*#__PURE__*/ dual((args) => isScene(args[0]), Plain.boundsOf)

/** Top edges of boxes and shapes, left to right: surfaces a character can stand on. */
export const surfaces: (
  scene: Scene
) => ReadonlyArray<{ readonly id: string; readonly from: Point; readonly to: Point }> = Plain.surfaces

/**
 * Marks deformed after layout (R-CHAR-12), by mark id or part key, labels included; nothing is laid out again. A mark
 * in a group is deformed in its group's space.
 */
export const deform: {
  (ids: ReadonlyArray<string>, by: Deform): (scene: Scene) => Scene
  (scene: Scene, ids: ReadonlyArray<string>, by: Deform): Scene
} = /*#__PURE__*/ dual(3, Plain.deform)

/**
 * The same scene in a look whose change only paints (`Look.affects` is "paint": the defs). No layout or drawing runs,
 * so what a type chose by the palette as it drew (a tint of an author's colour, a rim by contrast) is kept as it
 * was: a new palette is a redraw. The look is the one the scene was drawn in, the model's own `look` field and the
 * type's refinements on it (`Look.forType(Look.merge(look, model.look), type)`). Swatches the look does not name are
 * kept as they were. The scene's `defs` become the
 * gradients, patterns and effects its marks and groups name, the look's over the scene's own, and their colours
 * join the palette.
 */
export const repaint: {
  (look: Look.Look): (scene: Scene) => Scene
  (scene: Scene, look: Look.Look): Scene
} = /*#__PURE__*/ dual(2, Plain.repaint)

/**
 * Checks any scene, whatever drew it, as it is drawn (every group, pose and the camera applied): duplicate ids,
 * groups that loop or that marks name but the scene lacks, see-through groups drawn in more than one run, non-finite
 * numbers, marks outside the scene (those the camera moves may leave it), text over text or over lines, text under
 * `minText` (11 px) as drawn, text outside `safeArea` when given one, press targets under 24 px, and text contrast
 * against what it sits on.
 */
export const lint: {
  (options?: Lints.LintOptions): (scene: Scene) => ReadonlyArray<Problem.Problem>
  (scene: Scene, options?: Lints.LintOptions): ReadonlyArray<Problem.Problem>
} = /*#__PURE__*/ dual((args) => isScene(args[0]), Lints.lint)

/**
 * Words (4.5:1) and lines and borders (3:1) made to read on authors' colours (WCAG 1.4.3, 1.4.11), measured where the
 * marks are drawn: the scene with the colours chosen put back on its marks as authored, and a problem for each mark
 * that reads on none. Every draw runs it last. Plain.
 */
export const legible: {
  (look: Look.Look): (scene: Scene) => readonly [Scene, ReadonlyArray<Problem.Problem>]
  (scene: Scene, look: Look.Look): readonly [Scene, ReadonlyArray<Problem.Problem>]
} = /*#__PURE__*/ dual(2, Lints.legible)

/** Text over text, lines or another part's shape: the one check of `lint` that every draw reports. Plain. */
export const overlaps: (scene: Scene) => ReadonlyArray<Problem.Problem> = Lints.overlapsOf

/** The box of what marks draw, each mark's cut by its clip; none (all zero) for no marks. */
export const bounds: (
  marks: ReadonlyArray<Mark>
) => { readonly x: number; readonly y: number; readonly width: number; readonly height: number } = Outlines.bounds

/** A scene `width` by `height` that draws nothing: type "empty", no marks, in the standard look. */
export const empty: (width: number, height: number) => Scene = Plain.empty
/** The scene with marks drawn over it, after its own. */
export const overlay: {
  (marks: ReadonlyArray<Mark>): (scene: Scene) => Scene
  (scene: Scene, marks: ReadonlyArray<Mark>): Scene
} = /*#__PURE__*/ dual(2, Plain.overlay)
/** The scene moved by `by`: its points, the marks in no group, and each outermost group (its marks move with it). */
export const translate: {
  (by: Point): (scene: Scene) => Scene
  (scene: Scene, by: Point): Scene
} = /*#__PURE__*/ dual(2, Plain.translate)
/**
 * A mark's whole map as drawn: its transform, then its pose, then each of its groups' from the innermost out, then
 * the camera, as much of it as the mark's root group takes. The identity for a mark nothing places.
 */
export const worldTransform: {
  (mark: Mark): (scene: Scene) => Matrix
  (scene: Scene, mark: Mark): Matrix
} = /*#__PURE__*/ dual(2, (scene: Scene, mark: Mark): Matrix => Space.worldMatrix(scene, mark) ?? [1, 0, 0, 1, 0, 0])

/**
 * What every frame of these scenes needs before the first is drawn (`Manifest`): the faces their text names, each
 * picture's address at the most CSS px any of them draws its box at (through every map, the camera's zoom included),
 * and each grain's size and seed. Each scene is read once; one given again in a row is read once. A timeline gives
 * this as its `manifest`, so a film reads no frame twice; `dynamic` (false unless given) says frames may name more.
 */
export const manifestOf: (scenes: Iterable<Scene>, dynamic?: boolean) => Manifests.Manifest = Manifests.manifestOf

/**
 * The effects `names` names that `defs` defines, in order, those it does not define left out (lint reports them as
 * `unknown-effect`): what a writer draws for a mark's or a group's `effect`.
 */
export const effectsOf: (
  defs: SceneDefs | undefined,
  names: string | ReadonlyArray<string> | undefined
) => ReadonlyArray<EffectDef> = Manifests.effectsOf

/** A face's key in a manifest's `fonts`: its family, weight and style, so one face is loaded once. */
export const fontKey: (font: Text.Font) => string = Manifests.fontKey

/** A grain tile's key in a manifest's `grains`: its size and seed, so one tile is made once. */
export const grainKey: (size: number, seed: number) => string = Manifests.grainKey

/**
 * The box of what a group holds in its parent's space: its own map applied (transform and pose), its parents' and the
 * camera's not. None (all zero) for a group the scene lacks or one that holds nothing.
 */
export const groupBounds: {
  (id: string): (scene: Scene) => Box
  (scene: Scene, id: string): Box
} = /*#__PURE__*/ dual(2, Space.groupBounds)

/** A mark's opacity as drawn: its own times each of its groups'. */
export const effectiveOpacity: {
  (mark: Mark): (scene: Scene) => number
  (scene: Scene, mark: Mark): number
} = /*#__PURE__*/ dual(2, Space.opacityOf)

/** Where a point of the drawing (the world) shows on the screen: through the camera. */
export const project: {
  (point: Point): (scene: Scene) => Point
  (scene: Scene, point: Point): Point
} = /*#__PURE__*/ dual(2, Space.project)

/**
 * The point of the drawing (the world) that shows at a point of the screen: `project` undone. None when the camera
 * flattens the drawing to a line or a point, as no one point shows there.
 */
export const unproject: {
  (point: Point): (scene: Scene) => Option.Option<Point>
  (scene: Scene, point: Point): Option.Option<Point>
} = /*#__PURE__*/ dual(2, Space.unproject)

/**
 * Marks added as one group that moves, turns, scales and fades as one: each takes the group's id and they follow
 * the scene's marks, so a writer draws them in one element. A group of the same id is replaced.
 */
export const group: {
  (group: Group, marks: ReadonlyArray<Mark>): (scene: Scene) => Scene
  (scene: Scene, group: Group, marks: ReadonlyArray<Mark>): Scene
} = /*#__PURE__*/ dual(3, Space.group)

/**
 * The scene as writers draw it: its marks in order, each consecutive run of a group (or a layer) in one node with
 * the group's map and opacity, the runs in the camera's world inside its node, and a posed mark with its own map.
 */
export const nested: (scene: Scene) => ReadonlyArray<Space.Nested> = Space.nested

/**
 * An image's address if a writer may load it: http(s), a relative path (not `//`), an `asset:` id for an `Assets`
 * service, or base64 PNG, JPEG, WebP, GIF or AVIF data. Never SVG data (it can carry script), another scheme, a bare
 * fragment (`#…`), or an address with whitespace, controls, quotes, angle brackets or backslashes: for those, none.
 * Plain.
 */
export const safeImageHref = (href: string): Option.Option<string> => Option.fromUndefinedOr(Images.safeImageHref(href))

/**
 * Where an image's picture sits in its box, as CSS's `object-fit` and `object-position` put it: the rectangle it is
 * drawn in, how it keeps its shape there (SVG's `preserveAspectRatio`), and the box it is cut to, with the image's
 * round corners. Exact when the image knows its picture's own size (`natural`); else the focus goes to the nearest
 * third and a `cover` crops itself. Plain.
 */
export const placeImage: (image: Image) => Images.Placed = Images.placeImage

/** A mark moved by `by`: through its transform when it has one, else its geometry. */
export const move: {
  (by: Point): (mark: Mark) => Mark
  (mark: Mark, by: Point): Mark
} = /*#__PURE__*/ dual(2, (mark: Mark, by: Point): Mark => Outlines.move(mark, by.x, by.y))
/**
 * A scene placed inside another as a group of its own: its marks and groups take the placement's id as a prefix and
 * hang from one root group with the placement's map, and its named points come along, mapped. A scene placed before
 * under the same id is replaced. A character drawn into a film's frame; a prop at its holder's hand.
 * @stability unstable
 */
export const place: {
  (guest: Scene, options: Places.PlaceOptions): (host: Scene) => Scene
  (host: Scene, guest: Scene, options: Places.PlaceOptions): Scene
} = /*#__PURE__*/ dual(3, Places.place)

/**
 * Where a drawing's origin goes so that its named point `by` (its origin unless named, or one it lacks) lands at `at`,
 * turned and scaled about that point: a prop by its grip at its holder's hand. `matrixOf` makes it a map for `place`.
 * @stability unstable
 */
export const placementOf: {
  (options: Places.PlacementOptions): (drawing: Scene) => Placement
  (drawing: Scene, options: Places.PlacementOptions): Placement
} = /*#__PURE__*/ dual(2, Places.placementOf)

/**
 * A placement as a map, for `place` and a group's transform: scaled, turned about the origin, then moved.
 * @stability unstable
 */
export const matrixOf: (placement: Placement) => Matrix = Places.matrixOf

/**
 * The floor under a point: of the surfaces whose span covers its `x` (a scene's `surfaces`, or a stage's), the nearest
 * whose height there is at or below `y − slop` (1 px unless given), with that height as `y`. Where a shadow falls and a
 * landing stands.
 * @stability unstable
 */
export const surfaceUnder: {
  (point: Point, options?: { readonly slop?: number | undefined }): <S extends Places.Spanning>(
    surfaces: ReadonlyArray<S>
  ) => Option.Option<S & { readonly y: number }>
  <S extends Places.Spanning>(
    surfaces: ReadonlyArray<S>,
    point: Point,
    options?: { readonly slop?: number | undefined }
  ): Option.Option<S & { readonly y: number }>
} = /*#__PURE__*/ dual((args) => Arr.isArray(args[0]), Places.surfaceUnder)

/**
 * The box around everything a scene draws, as drawn: each mark through its groups and its pose, and the camera.
 * None (all zero) when it draws nothing. Where an actor is, for a camera to frame.
 * @stability unstable
 */
export const extent = (scene: Scene): Box => Outlines.bounds(Space.placed(scene).marks)

/** The scene with only the marks `keep` passes. */
export const filter: {
  (keep: (mark: Mark) => boolean): (scene: Scene) => Scene
  (scene: Scene, keep: (mark: Mark) => boolean): Scene
} = /*#__PURE__*/ dual(2, Plain.filter)
