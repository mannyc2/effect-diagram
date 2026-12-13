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
 * Hit-testing is code (`hit`, a grid index built once per scene), never invisible bands in the SVG.
 *
 * Geometry for whatever moves over a drawing: placements map a drawing into a page and back, a page the library
 * does not draw arrives as boxes and becomes a scene, outlines are measured by arc length and trimmed, and marks
 * deform after layout without a new layout.
 *
 * @since 1.0.0
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Text from "@effect-diagram/text/Text"
import * as Arr from "effect/Array"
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
import * as Outlines from "./internal/scene/outline.ts"
import * as Places from "./internal/scene/place.ts"
import * as Plain from "./internal/scene/scene.ts"
import type {
  Box,
  Deform,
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

export type { Placed } from "./internal/scene/image.ts"
export type { LintOptions } from "./internal/scene/lint.ts"
export type { PlacementOptions, PlaceOptions, Spanning } from "./internal/scene/place.ts"
export type {
  BlendMode,
  Blur,
  Box,
  ClipShape,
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
  Matrix,
  Origin,
  Outline,
  PageBox,
  Paint,
  Path,
  PatternKind,
  Placement,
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

/** The scene Schema, built on first use. Numbers may be non-finite (`lint` reports them); `given` may be absent. */
// dprint-ignore: the fields of each mark, a few per line
const codec = () => {
  // A scene keeps what it was drawn with, non-finite numbers too, for `lint` to report.
  // oxlint-disable-next-line effecttsgo/schema-number
  const [num, str, opt, list] = [Schema.Number, Schema.String, Schema.optionalKey, Schema.Array]
  const matrix = Schema.Tuple([num, num, num, num, num, num])
  const origin = Schema.Union([
    Schema.Literals(["center", "top-left", "top", "top-right", "left", "right", "bottom-left", "bottom", "bottom-right"]),
    Schema.Tuple([num, num]), Schema.Struct({ x: num, y: num })
  ])
  const pose = Schema.Struct({
    x: opt(num), y: opt(num), scale: opt(Schema.Union([num, Schema.Tuple([num, num])])), rotate: opt(num),
    skew: opt(Schema.Tuple([num, num])), origin: opt(origin)
  })
  const outline = Schema.Struct({ points: list(num), closed: Schema.Boolean })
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
      fill: opt(str), stroke: opt(str), strokeWidth: opt(num), dash: opt(list(num)), dashOffset: opt(num),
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
}

/**
 * Scenes cross RPC, hydration and the board's props through this. Decoding brands the scene (`TypeId`); encoding
 * leaves the brand out, so the JSON is as it was.
 */
export const schema: Schema.Codec<Scene, unknown> = /*#__PURE__*/ codec()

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
 * A scene with some of its fields changed: what `f` returns replaces those fields, and the brand stays. The way to
 * derive a scene outside this module, in place of a spread that says nothing of what it keeps.
 */
export const modify: {
  (f: (scene: Scene) => Partial<Omit<Scene, TypeId>>): (self: Scene) => Scene
  (self: Scene, f: (scene: Scene) => Partial<Omit<Scene, TypeId>>): Scene
} = /*#__PURE__*/ dual(
  (args) => isScene(args[0]),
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
  readonly width: number
  readonly height: number
}

/** A size `width` by `height`: a plain record, compared by its fields (see `point`). */
export const size = (width: number, height: number): Size => ({ width, height })

/**
 * The topmost mark of a part under a point (decorations are skipped): a shape within `slop` px (default 4), a line
 * within `slop + 2` px of its drawn curve, never its control polygon (cubics cut into chords within half a pixel,
 * by Wang's bound). A point a clip hides, the mark's own or a group's it sits in, is as far as the clip's edge.
 * A grid index is built once per scene. None when no part is under the point.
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
  (args) => isScene(args[0]),
  (scene: Scene, id: string): Option.Option<Mark> => Option.fromUndefinedOr(Plain.find(scene, id))
)

/** The marks that draw one part (`part`) or show it (`parts`). */
export const ofPart: {
  (part: string): (scene: Scene) => ReadonlyArray<Mark>
  (scene: Scene, part: string): ReadonlyArray<Mark>
} = /*#__PURE__*/ dual(2, Plain.ofPart)

/** Where a line attaches to a mark, on a side or toward a point. */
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

/** Any mark as an outline with `segments` cubic segments, for morphing; rectangles keep their round corners. */
export const outline: {
  (segments?: number): (mark: Mark) => Outline
  (mark: Mark, segments?: number): Outline
} = /*#__PURE__*/ dual((args) => isMark(args[0]), Outlines.outline)

/**
 * A point along an outline by arc length (R-CHAR-08): at a distance in px or a share of the length, with the unit
 * tangent and its angle in degrees, so equal steps move at even speed. "30% along the edge from A to B" (R-CHAR-02)
 * is `pointAt(outline(edge), { share: 0.3 })`. The arc-length table is built once per outline.
 */
export const pointAt: {
  (
    at: { readonly distance: number } | { readonly share: number }
  ): (outline: Outline) => { readonly point: Point; readonly tangent: Point; readonly angle: number }
  (
    outline: Outline,
    at: { readonly distance: number } | { readonly share: number }
  ): { readonly point: Point; readonly tangent: Point; readonly angle: number }
} = /*#__PURE__*/ dual(2, Outlines.pointAt)

/** An outline's length in px, by arc length (R-CHAR-08). */
export const length: (outline: Outline) => number = Outlines.length

/** The stretch of an outline between two shares of its length: an edge drawn 60%, a line unrolling (R-CHAR-08). */
export const trim: {
  (from: number, to: number): (outline: Outline) => Outline
  (outline: Outline, from: number, to: number): Outline
} = /*#__PURE__*/ dual(3, Outlines.trim)

/** An open outline through points, straight between each two: a path to send a mark along. */
export const polyline: (points: ReadonlyArray<Point>) => Outline = Outlines.polyline

/**
 * Adds to an outline's points, as they are built after the first point, a straight segment from the last point to
 * `(x, y)`, written as the cubic it is, its handles at the thirds. Plain.
 */
export const lineTo: (points: Array<number>, x: number, y: number) => void = Outlines.line

/** The placement of a drawing that sits at `inner` inside a drawing that sits at `outer` (R-CHAR-03). */
export const compose: (outer: Placement, inner: Placement) => Placement = Outlines.compose

/** A drawing's point, or outline (R-CHAR-17), in the space a placement maps it into (R-CHAR-03). */
export const toSpace: {
  (point: Point): (placement: Placement) => Point
  (outline: Outline): (placement: Placement) => Outline
  (placement: Placement, point: Point): Point
  (placement: Placement, outline: Outline): Outline
} = /*#__PURE__*/ dual(2, Outlines.toSpace)

/** A point of the placed space back in the drawing's coordinates: where the reader tapped (R-CHAR-03). */
export const fromSpace: {
  (point: Point): (placement: Placement) => Point
  (placement: Placement, point: Point): Point
} = /*#__PURE__*/ dual(2, Outlines.fromSpace)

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
 * part, or a group (all it holds).
 */
export const frame: {
  (ids: ReadonlyArray<string>, padding?: number): (scene: Scene) => Box
  (scene: Scene, ids: ReadonlyArray<string>, padding?: number): Box
} = /*#__PURE__*/ dual((args) => isScene(args[0]), Plain.frame)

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
 * Two transforms mixed at `t`: turned, scaled and sheared apart, so that a half turn stays a turn rather than
 * collapsing through a point, and moved in a straight line. Exact at both ends; past them it carries on (a curve that
 * overshoots).
 */
export const mixMatrix: (from: Matrix, to: Matrix, t: number) => Matrix = Space.mixMatrix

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
