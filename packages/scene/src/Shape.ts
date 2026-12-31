/**
 * Shapes drawn once and used anywhere: a truck, a counter, a badge. A shape says what each of its surfaces is made of
 * (`"metal"`, `"glass"`) and how it is lit, never a colour, so any look's finish can paint it; and it names the points
 * others may count on (`load`), so another shape with the same points takes its place and nothing round it changes.
 *
 * A shape is a value and draws with a `Brush`, which is plain. `scene` is the one Effect: it reads the look around it
 * (`Look.Current`) and prepares its fonts. A cast is swapped as everything is in Effect, by a service that holds a
 * shape: `yield* Carrier` in the scene, `Effect.provideService(Carrier, mule)` outside it.
 *
 * ```ts
 * const van = Shape.make({
 *   name: "van",
 *   box: { width: 200, height: 100 },
 *   anchors: { load: [70, 80] },
 *   draw: (brush) => {
 *     brush.body("side", "M0 10H150V85H0Z", "wall")
 *     brush.body("cab", "M150 30H180L200 60V85H150Z", "metal", "shade")
 *   }
 * })
 * const street = Shape.scene({ width: 640, height: 360 }, (brush) => {
 *   brush.place("van", van, { at: [320, 300] })
 * })
 * ```
 *
 * @stability unstable
 * @since 4.1.0
 */
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Geometry from "./Geometry.ts"
import * as Look from "./Look.ts"
import * as Pen from "./Pen.ts"
import * as Scene from "./Scene.ts"

/** A form as SVG path data, in the px of what it is drawn in. */
export type Form = string

/** How a surface stands to the light. */
export type Light = "lit" | "plain" | "shade"

/** How a line is drawn. */
export interface LineOptions<Material extends string = string> {
  /** How wide it is: a look's finish says how many px each of the three is. */
  readonly weight?: "fine" | "plain" | "bold" | undefined
  /** What it is made of, where that is not the finish's own line. */
  readonly of?: Material | undefined
  /** Its dashes and gaps, in px. */
  readonly dash?: ReadonlyArray<number> | undefined
}

/** How words are set. */
export interface WordOptions<Material extends string = string> {
  /** Their size, in px. */
  readonly size: number
  /** In the look's weight for titles, not the one for running text. */
  readonly strong?: boolean | undefined
  /** Which part of each line sits at the point given: its start unless given. */
  readonly anchor?: Scene.Text["anchor"] | undefined
  /**
   * What they stand on, `"canvas"` for the bare sheet. Found when a look is put on, unless given, from all the scene
   * holds: give it where a film shows the words when what lies behind them is not there.
   */
  readonly on?: Material | "canvas" | undefined
  /** Quieter than the rest. */
  readonly soft?: boolean | undefined
  /** The width they wrap at; one line unless given. */
  readonly maxWidth?: number | undefined
}

/** How a part is held: moved, turned, faded, cut, or left behind by the camera, as one. */
export interface PartOptions<Material extends string = string>
  extends Pick<Scene.Group, "pose" | "transform" | "opacity" | "clip" | "space" | "parallax">
{
  /** What the words in it stand on, where a word does not say: `"canvas"` for the bare sheet. */
  readonly on?: Material | "canvas" | undefined
}

/** Where a shape is stood. */
export interface PlaceOptions {
  /** Where the middle of its foot goes. */
  readonly at: Pen.At
  /** How big it is drawn: 1 unless given. */
  readonly scale?: number | undefined
}

/** A shape where it was stood. */
export interface Placed<Anchor extends string = never> {
  /** Its group's id: what a motion moves, and what the ids of its parts start with. */
  readonly id: string
  readonly scale: number
  readonly box: Scene.Box
  /** One of its points, in the px of what it was stood in. */
  readonly at: (anchor: Anchor) => Pen.At
}

/**
 * What a shape draws with. Each thing it draws has a name, unique in its part, and its id is that name under the ids of
 * the parts it is in (`truck/cab/window`), for a motion or a test to point at.
 */
export interface Brush<Material extends string = string> {
  /** The id of the part it draws in. */
  readonly id: string
  /** A surface: what it is made of, and how it is lit. */
  readonly body: (name: string, form: Form, of: NoInfer<Material>, light?: Light) => void
  /** A surface that tells a number: `share` from 0 to 1. */
  readonly tone: (name: string, form: Form, share: number) => void
  /** A flat mark in the colour of lines, as type is: bars, a sign. */
  readonly print: (name: string, form: Form) => void
  readonly line: (name: string, form: Form, options?: LineOptions<NoInfer<Material>>) => void
  /** Words, `at` the top of their first line; gives back the room they take. */
  readonly words: (name: string, text: string, at: Pen.At, options: WordOptions<NoInfer<Material>>) => Text.Box
  /** A brush for a part of its own, which can be moved, turned, faded and cut as one. */
  readonly part: (name: string, options?: PartOptions<NoInfer<Material>>) => Brush<Material>
  /** A shape stood in a part of its own, the middle of its foot at a point. */
  readonly place: <Anchor extends string>(
    name: string,
    shape: Shape<Anchor, Material>,
    options: PlaceOptions
  ) => Placed<Anchor>
}

/** Something drawn once and used anywhere: its size, the points others may count on, and how it is drawn. */
export interface Shape<Anchor extends string = never, out Material extends string = string> {
  readonly name: string
  /** The room it takes, its feet at the bottom. */
  readonly box: Scene.Size
  /** Points on it by name, in its own px. */
  readonly anchors: Readonly<Record<Anchor, Pen.At>>
  /** Draws it, from (0, 0) to its box's far corner. */
  readonly draw: (brush: Brush<Material>) => void
}

/** A shape as it is written, its points' names read from it. */
export const make = <const Anchor extends string, Material extends string = string>(
  shape: Shape<Anchor, Material>
): Shape<Anchor, Material> => shape

/** The px a pen draws each weight at, which a finish draws at its own (`Finish.line.widths`). */
const WEIGHTS = { fine: 1, plain: 1.75, bold: 3.5 } as const

/** Path data as an outline: every run closed for a surface, each as it is written for a line. */
export const outline = (form: Form, closed = true): Scene.Outline =>
  Scene.cubicOutline(
    Array.map(Geometry.parsePath(form), (run) => ({ points: run.points, closed: closed || run.closed }))
  )

/** What a brush sets words in: the look's face, in the two weights a shape may ask for. */
const facesOf = ({ metrics: { font, type } }: Look.Look) => {
  const face = (weight: number) => (size: number): Text.Font => ({ ...font, size, weight })
  return { plain: face(type.body.weight), strong: face(type.title.weight) }
}

const brushOf = <Material extends string>(
  pen: Pen.Pen,
  id: string,
  look: Look.Look,
  measure: Text.Measure
): Brush<Material> => {
  const faces = facesOf(look)
  const within = (sheet: Pen.Pen, id: string, under?: string): Brush<Material> => {
    const own = (name: string) => (id === "" ? name : `${id}/${name}`)
    const surface = (name: string, form: Form, made: Scene.Made | undefined, fill: string, stroke?: string) =>
      sheet.path({ id: own(name) }, "", outline(form), { fill, ...(stroke !== undefined && { stroke }) }, {
        role: "decoration",
        ...(made && { made })
      })
    const part: Brush<Material>["part"] = (name, { on = under, ...options } = {}) =>
      within(sheet.group({ ...options, id: own(name) }), own(name), on)
    return {
      id,
      body: (name, form, of, light = "plain") =>
        surface(
          name,
          form,
          { of, ...(light !== "plain" && { light }) },
          light === "shade" ? "muted" : "surface",
          "border"
        ),
      tone: (name, form, share) =>
        surface(
          name,
          form,
          { tone: share },
          `sequential.${1 + Math.round(Number.clamp(share, { minimum: 0, maximum: 1 }) * 4)}`
        ),
      print: (name, form) => surface(name, form, undefined, "text"),
      line: (name, form, { dash, of, weight = "plain" } = {}) =>
        sheet.path(
          { id: own(name) },
          "",
          outline(form, false),
          {
            stroke: of === "accent" ? "accent" : "strong",
            strokeWidth: WEIGHTS[weight],
            cap: "round",
            ...(dash && { dash })
          },
          { role: "decoration", ...(of !== undefined && { made: { of } }) }
        ),
      words: (name, text, at, { anchor = "start", maxWidth, on = under, size, soft = false, strong = false }) => {
        const font = (strong ? faces.strong : faces.plain)(size)
        const box = measure({
          text,
          font,
          ...(maxWidth !== undefined && { maxWidth }),
          wrap: maxWidth === undefined ? "none" : "fill"
        })
        sheet.text({ id: own(name) }, "", { box, font, fill: soft ? "text2" : "text" }, at, {
          anchor,
          ...(on !== undefined && { on })
        })
        return box
      },
      part,
      place: (name, shape, { at: [x, y], scale = 1 }) => {
        const left = x - (shape.box.width * scale) / 2
        const top = y - shape.box.height * scale
        // What a shape's words stand on is the shape's own to say.
        const stood = within(sheet.group({ id: own(name), transform: [scale, 0, 0, scale, left, top] }), own(name))
        shape.draw(stood)
        return {
          id: stood.id,
          scale,
          box: { x: left, y: top, width: shape.box.width * scale, height: shape.box.height * scale },
          at: (anchor) => {
            const [ax, ay] = shape.anchors[anchor]
            return [left + ax * scale, top + ay * scale]
          }
        }
      }
    }
  }
  return within(pen, id)
}

/**
 * What draws a scene of shapes: a brush for what the camera moves, and one for what stays put over it (captions, a rail).
 * Annotate the first (`(brush: Shape.Brush<Material>) => …`) to hold what is drawn to an app's own materials.
 */
export type Draw<Material extends string = string> = (brush: Brush<Material>, over: Brush<Material>) => void

/** A scene of shapes: its size, and what it is called. */
export interface SceneOptions extends Scene.Size {
  /** Its title, for screen readers and the page. */
  readonly title?: string | undefined
}

/** What `drawn` draws with, in place of what `scene` reads from Effect. */
export interface DrawnOptions extends SceneOptions {
  /** The look the scene is in: `Look.standard` unless given. */
  readonly look?: Look.Look | undefined
  /** How words are measured: by the built-in face's tables unless given. */
  readonly measure?: Text.Measure | undefined
}

const TABLES: ReadonlyMap<string, Text.Table> = /*#__PURE__*/ new Map()

/** A scene of shapes with no Effect to run, for a test or a script: `scene` with its look and its measure given. */
export const drawn = <Material extends string = string>(
  { height, look = Look.standard, measure = Text.fromTables(TABLES), title = "", width }: DrawnOptions,
  draw: Draw<Material>
): Scene.Scene => {
  // A sheet each, so what stays put lies over the rest in whatever order the two are drawn on.
  const sheets = [Pen.make(), Pen.make()] as const
  draw(
    brushOf(sheets[0], "", look, measure),
    brushOf(sheets[1].group({ id: "over", space: "viewport" }), "over", look, measure)
  )
  const under = sheets[0].drawn()
  const over = sheets[1].drawn()
  const all = { marks: [...under.marks, ...over.marks], groups: [...under.groups, ...over.groups] }
  return Scene.repaint(Scene.modify({ ...Scene.empty(width, height), type: "shapes", title }, () => all), look)
}

/**
 * A scene of shapes in the look around it (`Look.Current`), its words measured in the look's fonts. The same scene in
 * another look of the same fonts is `Scene.repaint(scene, look)`.
 */
export const scene = <Material extends string = string>(
  options: SceneOptions,
  draw: Draw<Material>
): Effect.Effect<Scene.Scene, Text.FontError, Text.TextMetrics> =>
  Effect.gen(function*() {
    const look = yield* Look.Current
    const { prepare } = yield* Text.TextMetrics
    const { plain, strong } = facesOf(look)
    const measure = yield* prepare([plain(16), strong(16)])
    return drawn({ ...options, look, measure }, draw)
  })
