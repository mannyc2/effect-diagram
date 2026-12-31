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
 * Hit-testing is code (`hit`, over boxes `index` keeps once per scene), never invisible bands in the SVG.
 *
 * Geometry for whatever moves over a drawing: placements (`Camera.Placement`, `Camera.toSpace`) map a drawing into a
 * page and back, a page the library does not draw arrives as boxes and becomes a scene, outlines are measured by arc
 * length and trimmed, and marks deform after layout without a new layout.
 *
 * @since 1.0.0
 */
import type * as Observe from "@effect-diagram/doc/Observe"
import * as Problem from "@effect-diagram/doc/Problem"
import type { Font } from "@effect-diagram/text/Text"
import * as Arr from "effect/Array"
import * as Combiner from "effect/Combiner"
import { constTrue, dual } from "effect/Function"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import type * as Look from "./internal/look/lookTypes.ts"
import * as Finishes from "./internal/scene/finish.ts"
import { isBoxed, isEllipse, isGlyph, isPath } from "./internal/scene/guards.ts"
import * as Images from "./internal/scene/image.ts"
import * as Kinds from "./internal/scene/kinds.ts"
import * as Legibles from "./internal/scene/legible.ts"
import * as Lints from "./internal/scene/lint.ts"
import * as Manifests from "./internal/scene/manifest.ts"
import * as Marks from "./internal/scene/marks.ts"
import * as Outlines from "./internal/scene/outline.ts"
import * as Places from "./internal/scene/place.ts"
import * as Plain from "./internal/scene/scene.ts"
import type {
  Box,
  Contour,
  Deform,
  Defs as SceneDefs,
  Group,
  Image,
  Mark,
  Matrix,
  Outline,
  PageBox,
  Path,
  Placement,
  Point,
  Role,
  Scene,
  Size
} from "./internal/scene/sceneTypes.ts"
import { SceneSchema, TypeId } from "./internal/scene/sceneTypes.ts"
import * as Space from "./internal/scene/space.ts"
import * as Traces from "./internal/scene/trace.ts"

export type { FinishOptions } from "./internal/scene/finish.ts"
export {
  isEllipse,
  isIcon,
  isImage,
  isPath,
  isRect,
  isShape,
  isText,
  matchClip,
  matchEffect,
  matchFill,
  matchMark
} from "./internal/scene/guards.ts"
export type { Placed } from "./internal/scene/image.ts"
export {
  fillOf,
  inkOf,
  leading,
  type Numbers,
  numbersOf,
  overLeading,
  piecesAt,
  type Redrawn
} from "./internal/scene/kinds.ts"
export type { LintOptions } from "./internal/scene/lint.ts"
export type { Manifest } from "./internal/scene/manifest.ts"
export type { PlacementOptions, PlaceOptions, Spanning } from "./internal/scene/place.ts"
export type {
  BlendMode,
  Blur,
  Box,
  ClipShape,
  Coat,
  Coats,
  Contour,
  Deform,
  Defs,
  EffectDef,
  Ellipse,
  FillDef,
  Finish,
  Fit,
  Glow,
  Grain,
  Group,
  Icon,
  Image,
  ImageFit,
  Made,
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
  Size,
  Sticker,
  Stop,
  Surface,
  Swatch,
  Text
} from "./internal/scene/sceneTypes.ts"
export type { Nested, Posed } from "./internal/scene/space.ts"
export type { TraceOptions } from "./internal/scene/trace.ts"

/** A scene's marks by their boxes where they are drawn (`index`): what meets a box, and what is nearest a point. */
export interface SpatialIndex {
  /** The ids of the marks whose boxes, where they are drawn, meet `box` (edges touching count), in the scene's order. */
  readonly search: (box: Box) => ReadonlyArray<string>
  /**
   * The ids of up to `k` marks nearest `point` by their boxes where they are drawn (0 inside one), those `keep` passes,
   * nearest first and, at the same distance, in the scene's order.
   */
  readonly kNearest: (point: Point, k: number, keep?: (id: string) => boolean) => ReadonlyArray<string>
}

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
 * associative, and `{}` changes nothing on either side. `place` puts a host's defs over its guest's this way, each the
 * guest would lose first renamed, and `Look.merge` a later look's over an earlier's; `repaint` keeps the same order, the
 * look's over the scene's own.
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

/** A size `width` by `height`: a plain record, compared by its fields (see `point`). */
export const size = (width: number, height: number): Size => ({ width, height })

/**
 * The topmost mark of a part under a point (decorations are skipped): a shape within `slop` px (default 4), a line
 * within `slop + 2` px of its drawn curve, never its control polygon (cubics cut into chords within half a pixel,
 * by Wang's bound). A point a clip hides, the mark's own or a group's it sits in, is as far as the clip's edge.
 * Only the marks whose boxes (`index`) are near the point are measured. None when no part is under the point.
 */
export const hit: {
  (at: Point, slop?: number): (scene: Scene) => Option.Option<Mark>
  (scene: Scene, at: Point, slop?: number): Option.Option<Mark>
} = /*#__PURE__*/ dual(
  (args) => isScene(args[0]),
  (scene: Scene, at: Point, slop?: number): Option.Option<Mark> => Option.fromUndefinedOr(Marks.hit(scene, at, slop))
)

/** The marks within `radius` of a point, nearest first, each with its `distance` from the point. */
export const near: {
  (at: Point, radius: number): (scene: Scene) => ReadonlyArray<{ readonly mark: Mark; readonly distance: number }>
  (scene: Scene, at: Point, radius: number): ReadonlyArray<{ readonly mark: Mark; readonly distance: number }>
} = /*#__PURE__*/ dual(3, Marks.near)

/**
 * The scene's marks by their boxes where they are drawn, every group, pose and the camera applied: boxes round runs of
 * marks in drawing order, made on first use and kept for the scene. A mark whose box is not a number is in none of its
 * answers. `hit`, `near` and the checks search the same boxes.
 */
export const index = (self: Scene): SpatialIndex => ({
  search: (box) => Arr.map(Marks.meeting(self, box), (m) => m.id),
  kNearest: (point, k, keep = constTrue) => Arr.map(Marks.nearest(self, point, k, (m) => keep(m.id)), (m) => m.id)
})

/**
 * Where a ray from inside a mark, along `direction`, meets its outline where it is drawn (its transform and pose
 * applied): the outermost crossing, unless `options.hit` asks for the first, from the centre of the mark's own box
 * unless `options.origin` says otherwise. Exact on each cubic, and worked in the mark's own space, so a mark moved,
 * turned or scaled traces the same point moved, turned or scaled. With `stroke: "outer"` it goes on through the stroke
 * to its far edge, the outer one for a ray from inside, and `setback` goes that much farther. With no crossing, where
 * the ray leaves the outline's box. A mark its map flattens (a scale of 0 on one axis or on both, so the map cannot be
 * undone) is traced where it is drawn, as a line or a point, as a mark with no area is: a ray along the line leaves it
 * at its end, and any other ray from the mark where it starts. None when the direction is 0 or not a number, the mark's
 * map is not a number, its outline has no box, or the ray misses that box; never a point that is not a number.
 */
export const trace: {
  (direction: Point, options?: Traces.TraceOptions): (self: Mark) => Option.Option<Point>
  (self: Mark, direction: Point, options?: Traces.TraceOptions): Option.Option<Point>
} = /*#__PURE__*/ dual((args) => isMark(args[0]), Traces.trace)

/** The distance from a point to a mark's outline; 0 inside a closed shape, and at least its clip's. */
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

/** A value with a mark's tag, one per kind of mark: each kind's guard takes any value. */
const hasMarkTag = /*#__PURE__*/ Predicate.or(
  /*#__PURE__*/ Predicate.or(isBoxed, isGlyph),
  /*#__PURE__*/ Predicate.or(isPath, isEllipse)
)

/**
 * Whether a value is a mark: an object with a mark's tag (`Rect`, `Ellipse`, `Path`, `Text`, `Icon`, `Image`) and a
 * string id. Total: any value may be asked.
 */
export const isMark = (u: unknown): u is Mark =>
  hasMarkTag(u) && Predicate.hasProperty(u, "id") && Predicate.isString(u.id)

/**
 * Any mark as an outline in its own space (its transform and pose not applied), each contour cut to at least
 * `segments` cubic segments (held to 4096: cutting costs the square of the count), for morphing; rectangles keep
 * their round corners. A path keeps its contours and fill rule; any other mark is one closed contour.
 */
export const outline: {
  (segments?: number): (mark: Mark) => Outline
  (mark: Mark, segments?: number): Outline
} = /*#__PURE__*/ dual((args) => isMark(args[0]), Outlines.outline)

/**
 * A point along an outline by arc length: at a distance in px or a share of the length, with the unit tangent and its
 * angle in degrees, so equal steps move at even speed. "30% along the edge from A to B" is
 * `pointAt(outline(edge), { share: 0.3 })`. The contours are walked one after the other, as listed. The arc-length
 * table is built once per contour.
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

/** An outline's length in px, by arc length: its contours' lengths added. */
export const length: (self: Outline) => number = Outlines.length

/**
 * The stretch of an outline between two shares of its length, a contour per piece: an edge drawn 60%, a line
 * unrolling. A contour wholly inside the stretch stays closed if it was.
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
 * A page's boxes as a scene, in viewport or document coordinates: each box a `Rect` whose id and part are the box's id,
 * labelled by its name or text. `hit`, `near`, `anchor`, `surfaces` and `parts` work on it as on any drawing.
 */
export const fromPage: (boxes: ReadonlyArray<PageBox>, space: "viewport" | "document") => Scene = Plain.fromPage

/**
 * Every addressable part with its key, role, label and box, in reading order and the same for the same model: what a
 * language model picks from instead of inventing coordinates, on a drawing or a page.
 */
export const parts: (
  scene: Scene
) => ReadonlyArray<{ readonly part: string; readonly role: Role; readonly label: string; readonly box: Box }> =
  Plain.parts

/**
 * The box around some marks plus padding, as drawn, each through its groups, its pose and the camera: what a camera
 * frames or a note points at. Each id names a mark, a part, or a group (all it holds); with no ids, every mark. None
 * (all zero, then padded) when nothing is named or drawn.
 */
export const boundsOf: {
  (ids?: ReadonlyArray<string>, padding?: number): (self: Scene) => Box
  (self: Scene, ids?: ReadonlyArray<string>, padding?: number): Box
} = /*#__PURE__*/ dual((args) => isScene(args[0]), Marks.boundsOf)

/** Top edges of boxes and shapes, left to right: surfaces a character can stand on. */
export const surfaces: (
  scene: Scene
) => ReadonlyArray<{ readonly id: string; readonly from: Point; readonly to: Point }> = Plain.surfaces

/**
 * Marks deformed after layout, by mark id or part key, labels included; nothing is laid out again. A mark in a group is
 * deformed in its group's space.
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
 * join the palette. The look's finish is put on, or taken off for a look with none: the marks stay as they are, but
 * for what words stand on, which is found once and said on them (`on`).
 */
export const repaint: {
  (look: Look.Look): (scene: Scene) => Scene
  (scene: Scene, look: Look.Look): Scene
} = /*#__PURE__*/ dual(2, Plain.repaint)

/**
 * The scene as it is drawn: each mark as the coats its look's finish makes of it, over the finish's sheet and under its
 * frame, with the finish's colours. It is the last thing done to a scene, by whatever writes one (`Svg`, `Png`, a film,
 * a board's view), so a program calls it only to see what a finish makes, or to write a scene itself. A scene with no
 * finish is given back as it is, and so is what this gives.
 * @stability unstable
 */
export const finished: {
  (options?: Finishes.FinishOptions): (scene: Scene) => Scene
  (scene: Scene, options?: Finishes.FinishOptions): Scene
} = /*#__PURE__*/ dual((args) => isScene(args[0]), Finishes.finished)

/**
 * Checks any scene, whatever drew it, as it is drawn (every group, pose and the camera applied): duplicate ids,
 * groups that loop or that marks name but the scene lacks, see-through groups drawn in more than one run, pictures no
 * writer loads, effects the scene does not define, colours that are neither the scene's nor CSS (`Color.rgba`; a call
 * such as `var(--ink)` passes), of its marks and its defs, non-finite numbers, marks outside the scene (those the camera
 * moves may leave it), text over text or over lines, text under `minText` (11 px) as drawn, text outside `safeArea` when
 * given one, press targets under 24 px, and text contrast against what it sits on.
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
  (scene: Scene, look: Look.Look, sink?: Observe.Sink): readonly [Scene, ReadonlyArray<Problem.Problem>]
} = /*#__PURE__*/ dual((args) => isScene(args[0]), Legibles.legible)

/** Text over text, lines or another part's shape: the one check of `lint` that every draw reports. Plain. */
export const overlaps: (scene: Scene, sink?: Observe.Sink) => ReadonlyArray<Problem.Problem> = Lints.overlapsOf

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

/** The fonts a scene's words are set in, each family, weight, style and file once: what a writer has a file for. */
export const fontsOf: (scene: Scene) => ReadonlyArray<Font> = Manifests.fontsOf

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

/** A mark moved by `by`, its clip with it: through its transform when it has one or is cut, else its geometry. */
export const move: {
  (by: Point): (mark: Mark) => Mark
  (mark: Mark, by: Point): Mark
} = /*#__PURE__*/ dual(2, (mark: Mark, by: Point): Mark => Outlines.move(mark, by.x, by.y))
/**
 * A scene placed inside another as a group of its own: its marks and groups take the placement's id as a prefix and
 * hang from one root group with the placement's map, and its named points come along, mapped. Its gradients, patterns
 * and effects come with it: one that is another's by its name in the host takes the prefix too, and one the host has
 * alike is shared. A token both palettes have is the host's. A scene placed before under the same id is replaced. A
 * character drawn into a film's frame; a prop at its holder's hand.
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
export const matrixOf: (placement: Placement) => Matrix = Outlines.matrixOf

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
 * A mark drawn by other numbers, as many as its own (`numbersOf`): at other places, and of other sizes where they are
 * given (one under 0 as 0). What a blend or a change of a drawing by hand gives back.
 */
export const drawnBy: {
  (by: Kinds.Redrawn): (self: Mark) => Mark
  (self: Mark, by: Kinds.Redrawn): Mark
} = /*#__PURE__*/ dual(2, Kinds.drawnBy)

/**
 * Whether two marks show the same thing, wherever and however large each is drawn: the same words in the same face, the
 * same icon, the same picture filling its box the same way, outlines of as many points, or two boxes or two ellipses.
 */
export const alike: {
  (that: Mark): (self: Mark) => boolean
  (self: Mark, that: Mark): boolean
} = /*#__PURE__*/ dual(2, Kinds.alike)

/** Whether a mark is a line: a path none of whose contours closes. */
export const isLine = (mark: Mark): mark is Path => isPath(mark) && Outlines.isOpen(mark.outline)

/**
 * The scene with each mark where it is drawn: its whole map (`worldTransform`) as its transform, its groups' opacity in
 * its own, and no pose, group or camera left to apply. Itself where nothing but marks' transforms places them; kept per
 * scene. What to read a drawing's boxes, outlines and points from.
 */
export const placed: (scene: Scene) => Scene = Space.placed

/** The scene with only the marks `keep` passes. */
export const filter: {
  (keep: (mark: Mark) => boolean): (scene: Scene) => Scene
  (scene: Scene, keep: (mark: Mark) => boolean): Scene
} = /*#__PURE__*/ dual(2, Plain.filter)
