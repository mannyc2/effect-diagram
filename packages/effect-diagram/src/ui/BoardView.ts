/**
 * Effect UI views for scenes and boards: the `effect-diagram/ui` entry. Effect 4.2.0 ships Effect UI inside `effect`,
 * so the views live in the one package (DECISIONS 1).
 *
 * - `DiagramView` draws a scene as keyed SVG elements, so a new frame patches only the marks that changed; server
 *   rendering ships no script for a page that only shows diagrams, responsive ones included.
 * - `BoardView` mounts a `Board` session: pointer and key events go to `Board.input`, hit-testing is `Scene.hit`
 *   with 24 px press plates (no hit bands), a `ResizeObserver` feeds `Board.resize`, the palette is CSS custom
 *   properties.
 * - `Figure` is a static diagram that re-forms when its box resizes, animating between forms.
 *
 * The views paint inline (`fill:var(--ed-accent,#3764cd)`, both schemes through `light-dark()` for `auto` and
 * `attribute`), not with classes in a `style` element: one inside an `svg` broke hydration (s1 F7). A live session
 * rides in the props through `Schema.declare`, never serialized, and the Model is a change counter, the view's
 * zoom and how far a build has played: hydration ships no scene. One element takes one mount, so one mount on the
 * board's box takes the pointer, the wheel, a pinch and the box's size.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { Command, Component, Mount, Subscription, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html, HtmlSubscription, Markdown, MarkdownParser } from "effect/ui/html"
import type * as Board from "../Board.ts"
import * as Diagram from "../Diagram.ts"
import { pressedAt, viewOf } from "../internal/board.ts"
import type { Viewed } from "../internal/board.ts"
import { pathData, safeHref } from "../internal/scene.ts"
import type * as Look from "../Look.ts"
import * as Motion from "../Motion.ts"
import type * as Png from "../Png.ts"
import * as Scene from "../Scene.ts"
import * as Text from "../Text.ts"

const FALLBACK = `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`
const HIDDEN = "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap"
const FADED = 0.2
const num = (v: number): string => String(Math.round(v * 100) / 100 || 0)
/** A token's variable as `Svg` names it: letters, digits and `-` kept, any other character as `_<hex>_`. */
const ident = (t: string): string => t.replace(/[^A-Za-z0-9-]/g, (c) => `_${c.charCodeAt(0).toString(16)}_`)

interface Paints {
  readonly palette: Scene.Scene["palette"]
  readonly scheme: Look.Scheme
}

/** A token through its variable, the scheme's colour the fallback; `auto` and `attribute` take both by `light-dark()`. */
const colour = (p: Paints, token: string, s: Scene.Swatch): string => {
  const d = s.dark ?? s.light
  return `var(--ed-${ident(token)},${
    p.scheme === "light" ? s.light : p.scheme === "dark" ? d : `light-dark(${s.light},${d})`
  })`
}

/** A mark's paint: tokens inline, literals as attributes (which no CSS can leave), `fill` its colour when unpainted. */
const paintOf = (p: Paints, m: Scene.Mark, fill: string, fade: number) => {
  const f = m.paint?.fill ?? fill
  const s = m.paint?.stroke === "none" ? undefined : m.paint?.stroke
  const [fs, ss] = [p.palette[f], s === undefined ? undefined : p.palette[s]]
  const css = [fs && `fill:${colour(p, f, fs)}`, ss && s !== undefined && `stroke:${colour(p, s, ss)}`]
  const opacity = (m.paint?.opacity ?? 1) * fade
  return {
    style: css.filter((c) => typeof c === "string").join(";") || undefined,
    fill: fs === undefined ? f : undefined,
    stroke: ss === undefined ? s : undefined,
    "stroke-width": s === undefined ? undefined : num(m.paint?.strokeWidth ?? 1),
    "stroke-dasharray": m.paint?.dash?.map(num).join(" ") || undefined,
    opacity: opacity === 1 ? undefined : num(opacity),
    transform: m.transform && `matrix(${m.transform.map(num).join(" ")})`
  }
}

/** How the live board marks a part: faded by a pin, draggable, or in a presenter state. */
interface Marking {
  readonly fade: (part: string | undefined) => number
  readonly grab: (part: string | undefined) => boolean
  readonly held: string | undefined
}

const markOf = <Msg>(h: Html.H<Msg>, p: Paints, m: Scene.Mark, face: string, k: Marking | undefined) => {
  const fill = m._tag === "Text" ? "text" : m._tag === "Icon" ? "text2" : "none"
  // Only a draggable mark takes the touch: a swipe anywhere else scrolls the page (feature 62).
  const grab = k?.grab(m.part) === true
  const cursor = grab ? `;cursor:${k?.held === m.part ? "grabbing" : "grab"};touch-action:none` : ""
  const { style, ...paint } = paintOf(p, m, fill, k?.fade(m.part) ?? 1)
  const a = {
    "data-mark": m.id,
    "data-drag": grab ? "" : undefined,
    style: (style ?? "") + cursor || undefined,
    ...paint
  }
  switch (m._tag) {
    case "Rect": {
      const rx = (m.radius ?? 0) > 0 ? num(Math.min(m.radius ?? 0, m.width / 2, m.height / 2)) : undefined
      return h.rect.attrs({ x: num(m.x), y: num(m.y), width: num(m.width), height: num(m.height), rx, ...a })
    }
    case "Ellipse":
      return h.ellipse.attrs({ cx: num(m.cx), cy: num(m.cy), rx: num(m.rx), ry: num(m.ry), ...a })
    case "Path":
      return h.path.attrs({ d: pathData(m.outline), ...a })
    case "Icon":
      return h.svgText.attrs({ x: num(m.x), y: num(m.y + m.size * 0.8), "font-size": num(m.size), ...a }).children(
        m.name
      )
    case "Text": {
      const f = m.font
      const lh = (f.lineHeight ?? 1.25) * f.size
      return h.svgText.attrs({
        ...a,
        "font-size": num(f.size),
        "font-weight": f.weight === undefined || f.weight === 400 ? undefined : String(f.weight),
        "font-style": f.style === "italic" ? "italic" : undefined,
        "font-family": f.family === face ? undefined : `${f.family}, ${FALLBACK}`,
        "text-anchor": m.anchor === "start" ? undefined : m.anchor
      }).children(...m.lines.map((line, i) => {
        const width = m.widths[i] ?? 0
        const fit = width > 0 ? { textLength: num(width), lengthAdjust: "spacingAndGlyphs" } : {}
        return h.tspan.attrs({ x: num(m.x), y: num(m.y + i * lh), ...fit }).children(line)
      }))
    }
  }
}

interface Options {
  readonly label?: string | undefined
  readonly scheme?: Look.Scheme | undefined
  /** A presenter state per mark id, as `data-state`. */
  readonly state?: ReadonlyMap<string, string> | undefined
  /** `<desc>` with the description; the live and responsive views write it as HTML beside the drawing instead. */
  readonly desc?: boolean | undefined
  /** Width 100% up to the natural width (responsive and live views); a scene that scrolls keeps it as the least. */
  readonly fill?: boolean | undefined
  /** The live board: its marking, the selection's ring and the view's placement (zoom and pan). */
  readonly live?: { readonly marking: Marking; readonly ring: ReadonlyArray<string>; readonly zoom: Zoom } | undefined
  /** The live board's state per part (`selected`, `dragging`), on every mark of the part. */
  readonly parts?: ReadonlyMap<string, string> | undefined
}

const svgOf = <Msg>(h: Html.H<Msg>, scene: Scene.Scene, o: Options) => {
  const p: Paints = { palette: scene.palette, scheme: o.scheme ?? "light" }
  const face = scene.marks.find((m): m is Scene.Text => m._tag === "Text")?.font.family ?? "Geist"
  const marks = scene.marks.map((m) => {
    const state = o.state?.get(m.id) ?? (m.part === undefined ? undefined : o.parts?.get(m.part))
    const node = markOf(h, p, m, face, o.live?.marking).attr("data-state", state)
    const href = m.link === undefined ? undefined : safeHref(m.link)
    return href === undefined ? node.key(m.id) : h.a.key(m.id).attrs({ href, rel: "noopener" }).children(node)
  })
  const accent = p.palette["accent"]
  const rings = (o.live?.ring ?? []).flatMap((part) => {
    const b = boxesOf(scene).get(part)?.box
    if (b === undefined) return []
    const stroke = accent === undefined ? "#3764cd" : colour(p, "accent", accent)
    const box = { x: num(b.x - 4), y: num(b.y - 4), width: num(b.width + 8), height: num(b.height + 8), rx: "6" }
    const style = `stroke:${stroke};stroke-width:2;stroke-dasharray:5 3`
    return [h.rect.key(`ed-ring:${part}`).attrs({ ...box, fill: "none", style })]
  })
  const [width, height] = [scene.width * scene.fit.scale, scene.height * scene.fit.scale]
  const title = o.label ?? (scene.title === "" ? scene.type : scene.title)
  // A drawing that cannot fit its room at the text floor (`scrolls`) keeps the floor, and its box scrolls.
  const scrolls = scene.fit.given !== undefined && width > scene.fit.given + 0.5
  const sizing = o.fill === true
    ? `;max-width:${num(width)}px;${scrolls ? `min-width:${num(width)}px;` : ""}height:auto;display:block`
    : ""
  const canvas = p.palette["canvas"]
  const z = o.live?.zoom
  const placed = z === undefined || (z.scale === 1 && z.x === 0 && z.y === 0)
    ? undefined
    : `translate(${num(z.x)} ${num(z.y)}) scale(${num(z.scale)})`
  return h.svg.attrs({
    xmlns: "http://www.w3.org/2000/svg",
    class: "ed-root",
    viewBox: `0 0 ${num(scene.width)} ${num(scene.height)}`,
    width: o.fill === true ? "100%" : num(width),
    height: o.fill === true ? undefined : num(height),
    style: `font-family:"${face}", ${FALLBACK};stroke-linejoin:round;paint-order:stroke${
      p.scheme === "auto" ? ";color-scheme:light dark" : ""
    }${sizing}`,
    role: "img",
    "aria-label": title
  }).children(
    h.el("title").children(title),
    ...(o.desc === false || scene.description === "" ? [] : [h.el("desc").children(scene.description)]),
    ...(canvas === undefined
      ? []
      : [h.rect.attrs({ width: "100%", height: "100%", style: `fill:${colour(p, "canvas", canvas)}` })]),
    ...(o.live === undefined
      ? marks
      : [h.g.attrs({ class: "ed-plane", transform: placed }).children(...marks, ...rings)])
  )
}

/** The description as HTML for a screen reader (feature 52): headings from h3, lists, tables. Hidden from sight. */
const said = <Msg>(h: Html.H<Msg>, scene: Scene.Scene) =>
  scene.description === ""
    ? []
    : [
      Markdown.view(h, MarkdownParser.parseMarkdownLenient(scene.description).document, {
        views: { Heading: (h, { level }, content) => h.el(`h${Math.min(6, level + 2)}`).children(content) }
      }).attrs({ class: "ed-said", style: HIDDEN })
    ]

/**
 * A scene as an `svg` element with title, description and a viewBox.
 * @stability unstable
 */
export const DiagramView = <Msg>(
  h: Html.H<Msg>,
  scene: Scene.Scene,
  options?: {
    readonly label?: string | undefined
    readonly scheme?: Look.Scheme | undefined
    readonly state?: ReadonlyMap<string, string> | undefined
  }
): View.Content<Msg> => svgOf(h, scene, options ?? {})

/** The forms, each shown by a container query on the box's width; the first from no width at all. */
const forms = <Msg>(
  h: Html.H<Msg>,
  drawings: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>,
  o: Options
) => {
  const sorted = [...drawings].sort((a, b) => a.from - b.from)
  const name = (i: number) => `ed-r${i}-${num(sorted[i]?.from ?? 0)}`
  const rules = sorted.map((d, i) => {
    const next = sorted[i + 1]
    const q = [i === 0 ? "" : `(min-width:${num(d.from)}px)`, next ? `(max-width:${num(next.from - 0.02)}px)` : ""]
      .filter((c) => c !== "").join(" and ") || "(min-width:0px)"
    return `.${name(i)}{display:none}@container ${q}{.${name(i)}{display:block}}`
  })
  return [
    h.el("style").children(rules.join("")),
    ...sorted.map((d, i) =>
      h.div.key(name(i)).attrs({ class: name(i) }).children(svgOf(h, d.scene, { ...o, fill: true, desc: false }))
    )
  ]
}

/**
 * Every form of a drawing, switched by container queries: responsive with no client script.
 * @stability unstable
 */
export const Responsive = <Msg>(
  h: Html.H<Msg>,
  drawings: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>,
  options?: { readonly label?: string | undefined; readonly scheme?: Look.Scheme | undefined }
): View.Content<Msg> => {
  const last = drawings.at(-1)
  return h.div.attrs({ class: "ed-responsive", style: "container-type:inline-size" })
    .children(...forms(h, drawings, options ?? {}), ...(last === undefined ? [] : said(h, last.scene)))
}

// THE LIVE BOARD ---------------------------------------------------------------------------------------------------

/** The view's own placement: a scale about the drawing's origin, then a move, in scene units. */
interface Zoom {
  readonly x: number
  readonly y: number
  readonly scale: number
}
const UNZOOMED: Zoom = { x: 0, y: 0, scale: 1 }

/** Zoomed by `by` about a point of the box, between 1 and 8 times, and panned so a quarter of the room still shows it. */
const zoomed = (z: Zoom, scene: Scene.Scene, by: number, at: Scene.Point, pan: Scene.Point = { x: 0, y: 0 }): Zoom => {
  const scale = Math.min(8, Math.max(1, z.scale * by))
  const k = scale / z.scale
  const [w, h] = [scene.width, scene.height]
  const clamp = (v: number, size: number) => Math.min(size * 0.75, Math.max(size / 4 - size * scale, v))
  return { scale, x: clamp(at.x - (at.x - z.x) * k + pan.x, w), y: clamp(at.y - (at.y - z.y) * k + pan.y, h) }
}

/** What the view needs of a board; a `Board` is one, whatever its model, and `viewOf` reads the rest. */
interface Session {
  readonly input: (event: Board.Input) => Effect.Effect<void>
  readonly resize: (width: number, sizes?: Readonly<Record<string, Board.Size>>) => Effect.Effect<void>
}
const isSession = (u: unknown): u is Session => typeof u === "object" && u !== null && viewOf(u) !== undefined

/** How the board's build plays: each part `step` ms (default 400), then held `hold` ms (default none). */
interface Build {
  readonly order?: ReadonlyArray<string> | undefined
  readonly step?: number | undefined
  readonly hold?: number | undefined
}

/** A page's card for a part, drawn over its mark; the overlay lets every pointer event through to the board. */
type Cards = <Msg>(part: string, h: Html.H<Msg>) => View.Content<Msg> | undefined

/** A page's PNG of a scene, such as `Png.write` with the page's rasterizer and fonts provided. */
type Copy = (
  scene: Scene.Scene,
  options: { readonly scale: number; readonly scheme: "light" | "dark"; readonly look: Look.Look }
) => Effect.Effect<Uint8Array, Png.PngError | Text.FontError>

const isCards = (u: unknown): u is Cards => typeof u === "function"
const isCopy = (u: unknown): u is Copy => typeof u === "function"
const Keys = ["Space", "Enter", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"] as const
const Key = /*#__PURE__*/ Schema.Literals(Keys)
const Phase = /*#__PURE__*/ Schema.Literals(["Down", "Move", "Up", "Cancel"])
const Size = /*#__PURE__*/ Schema.Struct({
  width: Schema.optional(Schema.Finite),
  height: Schema.optional(Schema.Finite)
})
const Sizes = /*#__PURE__*/ Schema.Record(Schema.String, Size)

const LiveProps = /*#__PURE__*/ Schema.Struct({
  board: /*#__PURE__*/ Schema.declare(isSession, { expected: "Board" }),
  scheme: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Literals(["light", "dark", "attribute", "auto"])),
  label: /*#__PURE__*/ Schema.optional(Schema.String),
  zoom: /*#__PURE__*/ Schema.optional(Schema.Boolean),
  build: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Struct({
    order: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Array(Schema.String)),
    step: /*#__PURE__*/ Schema.optional(Schema.Finite),
    hold: /*#__PURE__*/ Schema.optional(Schema.Finite)
  })),
  cards: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.declare(isCards, { expected: "cards" })),
  copy: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.declare(isCopy, { expected: "copy" }))
})

const ZoomModel = /*#__PURE__*/ Schema.Struct({ x: Schema.Finite, y: Schema.Finite, scale: Schema.Finite })

/**
 * The board's messages, points in the drawing's box (the viewBox, before the view's zoom). `TestBoard` answers for
 * the gesture mount with them, as plain objects.
 */
const LiveMessage = /*#__PURE__*/ UiSchema.TaggedEnum({
  Pointed: { phase: Phase, x: Schema.Finite, y: Schema.Finite, pointer: Schema.Number },
  Pressed: { key: Key, shift: Schema.Boolean },
  Zoomed: { by: Schema.Finite, x: Schema.Finite, y: Schema.Finite },
  Unzoomed: {},
  Resized: { width: Schema.Finite, sizes: Sizes },
  Changed: { seen: Schema.Number },
  Ticked: { delta: Schema.Finite },
  Copy: {},
  Copied: { said: Schema.String }
})
type LiveMessage = typeof LiveMessage.Type

/** The session's Commands, made once per session, since a Command's body reaches only what it closes over. */
const commands = /*#__PURE__*/ new WeakMap<Session, ReturnType<typeof commandsFor>>()
const commandsFor = (board: Session) => ({
  pointer: Command.make("BoardPointer", {
    args: { phase: Phase, x: Schema.Finite, y: Schema.Finite, pointer: Schema.Number }
  }, ({ phase, x, y, pointer }) => board.input({ _tag: phase, at: { x, y }, pointer }).pipe(Effect.as(Component.noop))),
  key: Command.make(
    "BoardKey",
    { args: { key: Key, shift: Schema.Boolean } },
    ({ key, shift }) => board.input({ _tag: "Key", key, shift }).pipe(Effect.as(Component.noop))
  ),
  resize: Command.make(
    "BoardResize",
    { args: { width: Schema.Finite, sizes: Sizes } },
    ({ width, sizes }) =>
      board.resize(width, Object.keys(sizes).length === 0 ? undefined : sizes).pipe(Effect.as(Component.noop))
  )
})
const commandsOf = (board: Session) => {
  const known = commands.get(board) ?? commandsFor(board)
  commands.set(board, known)
  return known
}

let seen = 0
const SAID = {
  held: "Arrow keys choose a place, Space drops, Escape cancels.",
  picked: "Space picks it up.",
  copied: "Picture copied.",
  unCopied: "Couldn't copy the picture: "
}

const reasonOf = (e: unknown): string =>
  typeof e === "object" && e !== null && "reason" in e ? String(e.reason) : e instanceof Error ? e.message : String(e)

/**
 * Feature 65: the picture on the clipboard as a PNG. The clipboard's write starts first, inside the key's listener and
 * its user activation, with the image as a promise the PNG settles; then the page's `copy` makes the PNG.
 */
const copied = (png: () => Effect.Effect<Uint8Array, Png.PngError | Text.FontError>): Effect.Effect<LiveMessage> =>
  Effect.suspend(() => {
    const clipboard = globalThis.navigator?.clipboard
    if (clipboard === undefined || typeof ClipboardItem !== "function") {
      return Effect.succeed(LiveMessage.Copied({ said: `${SAID.unCopied}this page has no clipboard.` }))
    }
    let made = (_: Blob) => {}
    let failed = (_: unknown) => {}
    // ClipboardItem takes the image as a Promise, made here so the write can start before the PNG exists.
    // @effect-diagnostics-next-line newPromise:off
    const image = new Promise<Blob>((resolve, reject) => ([made, failed] = [resolve, reject]))
    const written = clipboard.write([new ClipboardItem({ "image/png": image })])
    // A PNG that fails rejects the write too; the PNG's failure is the one told.
    written.catch(() => undefined)
    return png().pipe(
      Effect.tapError((e) => Effect.sync(() => failed(e))),
      Effect.flatMap((bytes) => {
        made(new Blob([bytes.slice()], { type: "image/png" }))
        return Effect.tryPromise({ try: () => written, catch: reasonOf })
      }),
      Effect.match({
        onSuccess: () => LiveMessage.Copied({ said: SAID.copied }),
        onFailure: (e) => LiveMessage.Copied({ said: SAID.unCopied + reasonOf(e) })
      })
    )
  })

/** The part's words for the live region: its label, else its key. */
const labelOf = (scene: Scene.Scene, part: string) => Scene.parts(scene).find((p) => p.part === part)?.label ?? part

/** What changed, in words: the place a drop lands, the part held, the part pinned or selected, or the pin let go. */
const sayOf = (s: Board.State<unknown>, pin: boolean, gone: string | undefined): string => {
  if (s.drag !== undefined) {
    return s.drag.frame.choice?.label ?? `Holding ${labelOf(s.scene, s.drag.part)}. ${SAID.held}`
  }
  const part = s.selection[0]
  if (part !== undefined) return `${labelOf(s.scene, part)}${pin ? ", pinned." : ` selected. ${SAID.picked}`}`
  return pin && gone !== undefined ? `${labelOf(s.scene, gone)}, unpinned.` : ""
}

/** The parts a pin keeps lit: the part, the lines that touch it and their other ends, the parts that hold it. */
/** Each part's role and box (all its marks), in reading order, once per scene. */
const boxes = /*#__PURE__*/ new WeakMap<
  Scene.Scene,
  Map<string, { readonly role: Scene.Role; readonly box: Scene.Box }>
>()
const boxesOf = (scene: Scene.Scene) => {
  const known = boxes.get(scene) ?? new Map(Scene.parts(scene).map((p) => [p.part, p]))
  boxes.set(scene, known)
  return known
}

const tiesOf = (scene: Scene.Scene, part: string): ReadonlySet<string> => {
  const keep = new Set([part])
  const all = boxesOf(scene)
  const idOf = (key: string) => key.slice(key.indexOf("/") + 1)
  const ends = (key: string) => idOf(key).split("->")
  const box = all.get(part)?.box
  for (const [key, { role, box: b }] of all) {
    const [from, to] = ends(key)
    if (to !== undefined && (from === idOf(part) || to === idOf(part))) keep.add(key)
    if (to === undefined && ends(part).includes(idOf(key))) keep.add(key)
    const holds = (role === "group" || role === "lane") && box !== undefined && b.x <= box.x && b.y <= box.y &&
      b.x + b.width >= box.x + box.width && b.y + b.height >= box.y + box.height
    if (holds) keep.add(key)
  }
  for (const key of [...keep]) {
    const [from, to] = ends(key)
    if (to !== undefined && key !== part) { for (const k of all.keys()) if ([from, to].includes(idOf(k))) keep.add(k) }
  }
  for (const m of scene.marks) if (m.part !== undefined && m.parts?.includes(part)) keep.add(m.part)
  return keep
}

const ties = /*#__PURE__*/ new WeakMap<Scene.Scene, Map<string, ReadonlySet<string>>>()
const tied = (scene: Scene.Scene, part: string) => {
  const known = ties.get(scene) ?? new Map<string, ReadonlySet<string>>()
  ties.set(scene, known)
  const got = known.get(part) ?? tiesOf(scene, part)
  known.set(part, got)
  return got
}

/** Every form of a board given no width, drawn once per look and model with the board's text metrics. */
type Forms = ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
const drawings = /*#__PURE__*/ new WeakMap<object, WeakMap<object, Forms>>()
const formsOf = (v: Viewed) =>
  v.drawing((diagram, model, look, services) => {
    const byModel = drawings.get(look) ?? new WeakMap<object, Forms>()
    const key = typeof model === "object" && model !== null ? model : v
    const all = Diagram.responsive(diagram)(model, { look, min: 320, max: 1440 })
    const known = byModel.get(key) ??
      Effect.runSync(Effect.provideContext(all, services)).map((d) => ({ from: d.from, scene: d.drawn.scene }))
    drawings.set(look, byModel.set(key, known))
    return known
  })

/** The build's timeline on a scene, holds between its parts, laid out once per scene and build. */
const walks = /*#__PURE__*/ new WeakMap<Scene.Scene, Motion.Timeline>()
const walkOf = (scene: Scene.Scene, build: Build): Motion.Timeline => {
  const known = walks.get(scene)
  if (known !== undefined) return known
  const steps = Motion.build(scene, { order: build.order, step: build.step }).steps
  const hold = build.hold ?? 0
  const held = steps.flatMap((
    s,
    i
  ): ReadonlyArray<Motion.Step> => (i < 2 || hold <= 0 ? [s] : [{ _tag: "Hold", duration: hold }, s]))
  const t = Motion.timeline(held)
  walks.set(scene, t)
  return t
}

/**
 * The pointer on the board's box in drawing units, captured for a press; Control or Command with the wheel, and two
 * fingers, zoom; the box's width and the measured copies of the page's cards.
 * One mount, since an element takes one. Never runs on the server; `TestHost` records it and `TestBoard` answers.
 */
const Gestures = /*#__PURE__*/ Mount.makeStream(
  "BoardGestures",
  {},
  (node: unknown) =>
    Stream.callback<LiveMessage>((queue) => {
      if (typeof HTMLElement === "undefined" || !(node instanceof HTMLElement)) return Effect.void
      return Effect.acquireRelease(
        Effect.sync(() => listen(node, (m) => Queue.offerUnsafe(queue, m))),
        (stop) => Effect.sync(stop)
      )
    })
)

const listen = (node: HTMLElement, send: (m: LiveMessage) => void): () => void => {
  const points = new Map<number, { x: number; y: number }>()
  // The viewBox drawn into the shown form's box with `xMidYMid meet`: one scale, centred. A hidden form is 0 wide.
  const at = (cx: number, cy: number) => {
    const svg = [...node.querySelectorAll<SVGSVGElement>("svg.ed-root")].find((s) => s.clientWidth > 0)
    if (svg === undefined) return { x: cx, y: cy }
    const [r, v] = [svg.getBoundingClientRect(), svg.viewBox.baseVal]
    const k = Math.max(v.width / r.width, v.height / r.height)
    return { x: (cx - r.left - (r.width - v.width / k) / 2) * k, y: (cy - r.top - (r.height - v.height / k) / 2) * k }
  }
  const point = (e: PointerEvent, phase: "Down" | "Move" | "Up" | "Cancel") =>
    send(LiveMessage.Pointed({ phase, ...at(e.clientX, e.clientY), pointer: e.pointerId }))
  let pinch: number | undefined
  const spread = () => {
    const [a, b] = [...points.values()]
    return a && b ? { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : undefined
  }
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return
    points.set(e.pointerId, { x: e.clientX, y: e.clientY })
    // A second finger: the first one's press is no press, and the two pinch.
    if (points.size === 2) {
      for (const id of points.keys()) {
        if (id !== e.pointerId) send(LiveMessage.Pointed({ phase: "Cancel", x: 0, y: 0, pointer: id }))
      }
      pinch = spread()?.d
      return
    }
    node.setPointerCapture?.(e.pointerId)
    point(e, "Down")
  }
  const move = (e: PointerEvent) => {
    if (points.has(e.pointerId)) points.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const s = pinch === undefined ? undefined : spread()
    if (s === undefined || pinch === undefined) return point(e, "Move")
    send(LiveMessage.Zoomed({ by: s.d / pinch, ...at(s.x, s.y) }))
    pinch = s.d
  }
  const end = (e: PointerEvent) => {
    const pinching = pinch !== undefined
    points.delete(e.pointerId)
    if (points.size < 2) pinch = undefined
    if (!pinching) point(e, e.type === "pointerup" ? "Up" : "Cancel")
  }
  const wheel = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    send(LiveMessage.Zoomed({ by: Math.exp(-e.deltaY / 200), ...at(e.clientX, e.clientY) }))
  }
  let width = -1
  const observer = new ResizeObserver((entries) => {
    const w = Math.round(entries[0]?.contentRect.width ?? 0)
    const sizes: Record<string, Board.Size> = {}
    for (const copy of node.querySelectorAll<HTMLElement>("[data-measure]")) {
      const r = copy.getBoundingClientRect()
      sizes[copy.dataset["measure"] ?? ""] = { width: r.width, height: r.height }
    }
    if (w > 0 && w !== width) send(LiveMessage.Resized({ width: (width = w), sizes }))
  })
  observer.observe(node)
  const on = [["pointerdown", down], ["pointermove", move], ["pointerup", end], ["pointercancel", end]] as const
  for (const [name, f] of on) node.addEventListener(name, f)
  node.addEventListener("wheel", wheel, { passive: false })
  return () => {
    observer.disconnect()
    for (const [name, f] of on) node.removeEventListener(name, f)
    node.removeEventListener("wheel", wheel)
  }
}

const keyOf = (
  key: string,
  shift: boolean,
  command: boolean,
  o: { readonly zoom: boolean; readonly copy: boolean },
  scene: Scene.Scene
): LiveMessage | undefined => {
  const k = key === " " ? "Space" : key
  if (command) return o.copy && k.toLowerCase() === "c" ? LiveMessage.Copy() : undefined
  const zoom = o.zoom
  if (zoom && (k === "+" || k === "=")) return LiveMessage.Zoomed({ by: 1.25, x: scene.width / 2, y: scene.height / 2 })
  if (zoom && k === "0") return LiveMessage.Unzoomed()
  // Tab stays the browser's: focus moves on, and the arrow keys walk the parts instead.
  const board = Keys.find((x) => x === k)
  return board === undefined ? undefined : LiveMessage.Pressed({ key: board, shift })
}

/** The live board component, which `BoardView` writes. */
const Live = /*#__PURE__*/ Html.component({
  name: "DiagramBoard",
  props: LiveProps,
  model: /*#__PURE__*/ Schema.Struct({
    seen: Schema.Number,
    zoom: ZoomModel,
    pan: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
    walk: /*#__PURE__*/ Schema.optional(Schema.Finite),
    /** The part the live region last named as selected, and its words. */
    last: /*#__PURE__*/ Schema.optional(Schema.String),
    said: Schema.String
  }),
  message: LiveMessage
}).make({
  init: ($) => ({ seen: 0, zoom: UNZOOMED, walk: $.props.build === undefined ? undefined : 0, said: "" }),
  update: {
    Pointed: ($, { phase, x, y, pointer }) => {
      const v = viewOf($.props.board)
      const scene = v?.onScreen()
      const at = Scene.fromSpace({ ...$.model.zoom, rotate: 0 }, { x, y })
      const run = $.run(commandsOf($.props.board).pointer.make({ phase, x: at.x, y: at.y, pointer }))
      const pan = $.model.pan
      // A press on the ground of a board that zooms pans it; a reader's press ends a build (feature 58).
      if (phase === "Down" && $.props.zoom === true && scene !== undefined && pressedAt(scene, at) === undefined) {
        return run.evolve({ pan: () => ({ x, y }), walk: () => undefined })
      }
      if (pan !== undefined && scene !== undefined) {
        const zoom = zoomed($.model.zoom, scene, 1, { x: 0, y: 0 }, { x: x - pan.x, y: y - pan.y })
        return phase === "Move"
          ? $.evolve({ zoom: () => zoom, pan: () => ({ x, y }) })
          : run.evolve({ pan: () => undefined })
      }
      return phase === "Down" ? run.evolve({ walk: () => undefined }) : run
    },
    Pressed: ($, { key, shift }) =>
      $.run(commandsOf($.props.board).key.make({ key, shift })).evolve({ walk: () => undefined }),
    Zoomed: ($, { by, x, y }) => {
      const scene = viewOf($.props.board)?.onScreen()
      return scene === undefined || $.props.zoom !== true
        ? $.model
        : $.evolve({ zoom: (z) => zoomed(z, scene, by, { x, y }) })
    },
    Unzoomed: ($) => $.evolve({ zoom: () => UNZOOMED }),
    Copy: ($) => {
      const [v, copy, scheme] = [viewOf($.props.board), $.props.copy, $.props.scheme]
      if (v === undefined || copy === undefined) return $.model
      const dark = scheme === "dark" ||
        (scheme !== "light" && typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches)
      const scale = typeof devicePixelRatio === "number" && devicePixelRatio > 0 ? devicePixelRatio : 2
      const options = { scale, scheme: dark ? "dark" as const : "light" as const, look: v.drawing((_d, _m, l) => l) }
      return $.run(Command.make("BoardCopy", {}, () => copied(() => copy(v.onScreen(), options))).make({}))
    },
    Copied: ($, { said }) => $.evolve({ said: () => said }),
    Resized: ($, { width, sizes }) => $.run(commandsOf($.props.board).resize.make({ width, sizes })),
    Changed: ($, { seen }) => {
      const v = viewOf($.props.board)
      const s = v?.state()
      if (v === undefined || s === undefined) return $.evolve({ seen: () => seen })
      const part = s.drag === undefined ? s.selection[0] : undefined
      const said = sayOf(s, v.pin, part === undefined ? $.model.last : undefined)
      return $.evolve({ seen: () => seen, last: () => part, said: () => said })
    },
    Ticked: ($, { delta }) => {
      const s = viewOf($.props.board)?.state()
      const walk = ($.model.walk ?? 0) + Math.min(delta, 100)
      const done = s === undefined || walk >= walkOf(s.scene, $.props.build ?? {}).duration
      return $.evolve({ walk: () => (done ? undefined : walk) })
    }
  },
  subscriptions: ($) => {
    const changes = viewOf($.props.board)?.changes ?? Stream.empty
    return [
      Subscription.make("board", Stream.map(changes, () => LiveMessage.Changed({ seen: ++seen }))),
      $.model.walk !== undefined && HtmlSubscription.onAnimationFrame((delta) => LiveMessage.Ticked({ delta }))
    ]
  },
  view: (h, model) => {
    const { board, label, scheme, zoom, build, cards } = h.props
    const v = viewOf(board)
    if (v === undefined) return h.div
    const s = v.state()
    const walking = model.walk !== undefined && build !== undefined
    const scene = walking ? walkOf(s.scene, build).at(model.walk ?? 0) : v.onScreen()
    const pinned = s.drag === undefined ? s.selection : []
    const lit = pinned.length === 0 ? undefined : new Set(pinned.flatMap((p) => [...tied(s.scene, p)]))
    const marking: Marking = {
      fade: (part) => (lit === undefined || part === undefined || lit.has(part) ? 1 : FADED),
      grab: (part) => part !== undefined && v.moves(part),
      held: s.drag?.part
    }
    const states = new Map<string, string>(s.selection.map((part) => [part, "selected"]))
    if (s.drag !== undefined) states.set(s.drag.part, "dragging")
    const o: Options = {
      label,
      scheme,
      parts: states,
      fill: true,
      desc: false,
      live: { marking, ring: pinned, zoom: model.zoom }
    }
    const z = model.zoom
    const W = (n: number) => `${num((n / scene.width) * 100)}%`
    const H = (n: number) => `${num((n / scene.height) * 100)}%`
    const parts = cards === undefined ? [] : [...boxesOf(scene)].flatMap(([part, { box: b }]) => {
      const card = cards(part, h)
      return card === undefined ? [] : [{ part, b, card }]
    })
    const overlay = h.div.attrs({
      class: "ed-cards",
      style: `position:absolute;inset:0;pointer-events:none;transform-origin:0 0;transform:translate(${W(z.x)},${
        H(z.y)
      }) scale(${num(z.scale)})`
    }).children(
      ...parts.map(({ part, b, card }) =>
        h.div.key(part).attrs({
          class: "ed-card",
          "data-card": part,
          style: `position:absolute;left:${W(b.x)};top:${H(b.y)};width:${W(b.width)};height:${H(b.height)}`
        }).children(card)
      )
    )
    const copies = h.div.attrs({
      class: "ed-measure",
      "aria-hidden": "true",
      inert: "",
      style:
        "position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;contain:strict"
    })
      .children(
        ...parts.map(({ part, b, card }) =>
          h.div.key(part).attrs({
            "data-measure": part,
            style: `display:grid;width:${num(b.width * scene.fit.scale)}px`
          }).children(card)
        )
      )
    // Given no width and not yet measured, every form, switched by container queries, so nothing re-forms on load.
    const drawing = s.width === undefined && !walking
      ? forms(h, formsOf(v), o)
      : [
        h.div.attrs({ class: "ed-plane", style: "position:relative" }).children(
          svgOf(h, scene, o).attr("data-zoom", zoom === true ? `${num(z.scale)} ${num(z.x)} ${num(z.y)}` : undefined),
          ...(parts.length === 0 ? [] : [overlay])
        )
      ]
    return h.div.attrs({
      class: "ed-board",
      style: `position:relative;overflow-x:auto;container-type:inline-size${
        s.drag === undefined ? "" : ";user-select:none"
      }`,
      tabindex: "0",
      role: "application",
      "aria-roledescription": "diagram board",
      "aria-label": label ?? (scene.title === "" ? scene.type : scene.title)
    }).on(
      "keydown",
      ({ key, shift, ctrl, meta }) =>
        keyOf(key, shift, ctrl || meta, { zoom: zoom === true, copy: h.props.copy !== undefined }, scene),
      {
        preventDefault: true
      }
    )
      .onMount(Gestures())
      .children(
        ...drawing,
        ...(parts.length === 0 ? [] : [copies]),
        h.div.attrs({ role: "status", "aria-live": "polite", style: HIDDEN }).children(model.said),
        ...said(h, scene)
      )
  }
})

/**
 * A live board. The session rides in the view's props through `Schema.declare`, so hydration ships only a change
 * counter (under 400 B), never a scene. Server and browser each make a session from the model, so both must measure
 * with the same tables (`Text.layerBuiltin`), or their first scenes differ.
 *
 * Given no width, the server writes every form switched by container queries (as `Responsive`), and the live board
 * starts in the form for the box it measures, so nothing re-forms on load. A scene that `scrolls` keeps the text
 * floor and its box scrolls; nothing shrinks it under the floor. Only draggable marks take `touch-action: none`, so
 * a swipe on the ground scrolls the page.
 * @stability unstable
 */
export const BoardView = <M, Msg>(
  h: Html.H<Msg>,
  board: Board.Board<M>,
  options?: {
    readonly scheme?: Look.Scheme | undefined
    readonly label?: string | undefined
    /**
     * Zoom and pan, off by default: the view's own placement (`Scene.Placement`). Ctrl or Cmd with the wheel zooms
     * about the pointer, a pinch zooms, `+` and `0` zoom and reset, and dragging the ground pans, bounded to a
     * quarter of the room.
     */
    readonly zoom?: boolean | undefined
    /**
     * Plays `Motion.build` on the board's scene, each part `step` ms (default 400) in `order`, held `hold` ms
     * (default none) between parts; a reader's press or key ends it.
     */
    readonly build?: {
      readonly order?: ReadonlyArray<string> | undefined
      readonly step?: number | undefined
      readonly hold?: number | undefined
    } | undefined
    /**
     * The page's card for a part, drawn over its mark, the overlay letting every pointer event through to the board;
     * each is measured out of sight at its mark's width into `Board.resize`'s sizes.
     */
    readonly cards?: (<A>(part: string, h: Html.H<A>) => View.Content<A> | undefined) | undefined
    /**
     * Copy as an image: Ctrl or Cmd with C on the board puts its picture on the clipboard as the PNG this makes, such
     * as `Png.write` with the page's `Rasterizer` and `Text.Fonts` provided; the live region says whether it was
     * copied. Off without it, so a page that never copies loads no rasterizer.
     */
    readonly copy?:
      | ((
        scene: Scene.Scene,
        options: { readonly scale: number; readonly scheme: "light" | "dark"; readonly look: Look.Look }
      ) => Effect.Effect<Uint8Array, Png.PngError | Text.FontError>)
      | undefined
  }
): View.Content<Msg> => Live(h, { props: { board, ...options } })

// FIGURE -----------------------------------------------------------------------------------------------------------

interface Drawing {
  readonly drawings: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
  readonly scheme: Look.Scheme | undefined
  readonly reduced: boolean | undefined
}
const isDrawing = (u: unknown): u is Drawing => typeof u === "object" && u !== null && "drawings" in u

/** The form for a width: the last whose range starts at or under it. */
const formAt = (d: Drawing, width: number) => d.drawings.findLastIndex((x, i) => i === 0 || x.from <= width)

const FigureMessage = /*#__PURE__*/ UiSchema.TaggedEnum({
  Resized: { width: Schema.Finite, reduced: Schema.Boolean },
  Ticked: { delta: Schema.Finite }
})

const FigureView = /*#__PURE__*/ Html.component({
  name: "DiagramFigure",
  props: /*#__PURE__*/ Schema.Struct({ drawing: /*#__PURE__*/ Schema.declare(isDrawing, { expected: "drawing" }) }),
  model: /*#__PURE__*/ Schema.Struct({
    form: /*#__PURE__*/ Schema.optional(Schema.Number),
    from: /*#__PURE__*/ Schema.optional(Schema.Number),
    t: Schema.Finite,
    reduced: Schema.Boolean
  }),
  message: FigureMessage
}).make({
  init: () => ({ t: 0, reduced: false }),
  update: {
    Resized: ($, { width, reduced }) => {
      const form = formAt($.props.drawing, width)
      const moving = $.model.form !== undefined && form !== $.model.form
      return $.evolve({
        form: () => form,
        from: () => (moving ? $.model.form : undefined),
        t: () => 0,
        reduced: () => $.props.drawing.reduced ?? reduced
      })
    },
    Ticked: ($, { delta }) => {
      const t = $.model.t + Math.min(delta, 100)
      return $.evolve({ t: () => t, from: (from) => (t >= 200 ? undefined : from) })
    }
  },
  subscriptions: (
    $
  ) => [$.model.from !== undefined && HtmlSubscription.onAnimationFrame((delta) => FigureMessage.Ticked({ delta }))],
  view: (h, model) => {
    const { drawings, scheme } = h.props.drawing
    const to = drawings[model.form ?? -1]?.scene
    const from = drawings[model.from ?? -1]?.scene
    const shown = to === undefined
      ? undefined
      : from === undefined
      ? to
      : (model.reduced
        ? Motion.reduced(Motion.between(from, to, { duration: 200 }))
        : Motion.between(from, to, { duration: 200 })).at(model.t)
    return h.div.attrs({ class: "ed-figure", style: "container-type:inline-size" }).onMount(Measure()).children(
      ...(shown === undefined ? forms(h, drawings, { scheme }) : [svgOf(h, shown, { scheme, fill: true })])
    )
  }
})

/** The figure's box: its width, and whether the reader asks for less motion. */
const Measure = /*#__PURE__*/ Mount.makeStream(
  "FigureMeasure",
  {},
  (node: unknown) =>
    Stream.callback<typeof FigureMessage.Type>((queue) => {
      if (typeof ResizeObserver === "undefined" || !(node instanceof HTMLElement)) return Effect.void
      const reduced = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
      const observer = new ResizeObserver((entries) => {
        const width = Math.round(entries[0]?.contentRect.width ?? 0)
        if (width > 0) Queue.offerUnsafe(queue, FigureMessage.Resized({ width, reduced: reduced() }))
      })
      return Effect.acquireRelease(
        Effect.sync(() => observer.observe(node)),
        () => Effect.sync(() => observer.disconnect())
      )
    })
)

const figures = /*#__PURE__*/ new WeakMap<object, Drawing>()

/**
 * A static diagram that re-forms (and animates) when its box resizes.
 * @stability unstable
 */
export const Figure = <M, E, Msg>(
  h: Html.H<Msg>,
  diagram: Diagram.Diagram<M, E>,
  model: M,
  options?: Diagram.DrawOptions & {
    readonly scheme?: Look.Scheme | undefined
    /** Re-forms as cuts or cross-fades (R-CHAR-36). Default: the platform's reduced-motion preference. */
    readonly reduced?: boolean | undefined
  }
): View.Content<Msg> => {
  const key = typeof model === "object" && model !== null ? model : options ?? figures
  const known = figures.get(key)
  const { scheme, reduced, ...draw } = options ?? {}
  // Measured with the bundled tables, as the server measures, so the browser's first scenes are the server's.
  const all = draw.width === undefined
    ? Diagram.responsive(diagram)(model, { ...draw, min: 320, max: 1440 })
    : Effect.map(Diagram.draw(diagram)(model, draw), (d) => [{ from: 0, drawn: d }])
  const drawing = known ?? {
    drawings: Effect.runSync(Effect.provideService(all, Text.TextMetrics, Text.metricsBuiltin)).map((d) => ({
      from: d.from,
      scene: d.drawn.scene
    })),
    scheme,
    reduced
  }
  figures.set(key, drawing)
  return FigureView(h, { props: { drawing } })
}
