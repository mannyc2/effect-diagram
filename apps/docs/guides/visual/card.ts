// A graphic that is no diagram: three cards in a row, lines between them, a note and a frame, written as SVG.
import * as Look from "effect-diagram/Look"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Visual from "effect-diagram/Visual"
import * as Effect from "effect/Effect"

// A card: two lines of text, padded, on a rounded box. The box names no size, so it takes the size of what it backs.
const card = (title: string, note: string) =>
  Visual.column([
    Visual.text(title, { size: 15, weight: 600 }),
    Visual.text(note, { size: 12, fill: "text2" })
  ], { gap: 4 }).pipe(
    Visual.pad({ x: 18, y: 12 }),
    Visual.withBackdrop(Visual.rect({ radius: 10, fill: "surface", stroke: "border" }))
  )

// A ref names a visual before it is laid out. `bind` says which visual it names.
const build = Visual.ref("build")
const test = Visual.ref("test")
const deploy = Visual.ref("deploy")

export const graphic = Visual.row([
  card("Build", "bun run build").pipe(Visual.bind(build)),
  card("Test", "1,652 tests").pipe(Visual.bind(test)),
  card("Deploy", "Static files").pipe(Visual.bind(deploy))
], { gap: 48, align: "center" }).pipe(
  // Overlays are drawn over the row and take no room in it: a line from one ref's side to another's, and a note.
  Visual.withOverlay([
    Visual.connect(build.right, test.left, { id: "build-test", arrow: "end" }),
    Visual.connect(test.right, deploy.left, { id: "test-deploy", label: "green", arrow: "end", stroke: "accent" }),
    Visual.callout(deploy.top, Visual.text("Only from main", { size: 11 }), {
      id: "main-only",
      anchor: Visual.Anchor.offset(deploy.top, 0, -28)
    })
  ]),
  // A relation is settled over the refs bound inside: here a labelled frame round two of the cards.
  Visual.withRelations([
    Visual.surround([build, test], { padding: 16, radius: 14, label: "Every push" })
  ]),
  Visual.pad(24)
)

// `compile` measures, lays out and gives the scene. It asks for `Text.TextMetrics`, and names no provider: whoever
// runs the program provides it, once, with `Effect.provide(Layers.headless)`.
// `Look.withOverride` changes the look for what it wraps: the accent, which the second line is drawn in.
export const scene = Visual.compile(graphic).pipe(
  Look.withOverride({ light: { accent: "#0f766e" } })
)

// With `colorMode: "variables"` the SVG names each colour once, as a custom property (`--ed-accent`).
export const svg = Effect.map(scene, (drawn) => Svg.write(drawn, { colorMode: "variables" }))

// `Scene.lint` checks any scene, whatever drew it: text too small or too pale, marks outside the room, overlaps.
export const problems = Effect.map(scene, (drawn) => Scene.lint(drawn))

// Where everything landed. `prepare` is `compile` with the layout kept: `boxOf` gives the box of a ref, or of anything
// with an id (a frame's is `surround(<refs>)` unless its options name one). A connector given an `id` is the mark of
// that id and its arrowhead `<id>.head0`: `Scene.boundsOf` gives the box round the marks named, the line end to end.
export const places = Effect.map(Visual.prepare(graphic), (prepared) => ({
  build: prepared.boxOf(build),
  test: prepared.boxOf(test),
  deploy: prepared.boxOf(deploy),
  frame: prepared.boxOf("surround(build,test)"),
  line: Scene.boundsOf(prepared.scene, ["build-test", "build-test.head0"]),
  // What an overlay holds is numbered from its id: a connector's label is the mark `<id>.0`, and so is a callout's
  // content, whose leader line is the mark `<id>`.
  label: Scene.boundsOf(prepared.scene, ["test-deploy.0"]),
  note: Scene.boundsOf(prepared.scene, ["main-only.0"]),
  leader: Scene.boundsOf(prepared.scene, ["main-only"]),
  // The whole graphic, the outer pad included: a scene has a `width` and a `height`.
  size: { width: prepared.scene.width, height: prepared.scene.height }
}))
