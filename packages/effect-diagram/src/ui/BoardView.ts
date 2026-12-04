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
 * `attribute`), not with classes in a `style` element: happy-dom fails to hydrate one inside an `svg` (s1 F7; Chrome
 * 158 hydrates it). A live session rides in the props through `Schema.declare`, never serialized, and the Model is
 * a change counter, the view's zoom and how far a build has played: hydration ships no scene. One element takes one
 * mount, so one mount on the board's box takes the pointer, the wheel, a pinch and the box's size.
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
import { Html, HtmlSubscription } from "effect/ui/html"
import type * as Board from "../Board.ts"
import * as Diagram from "../Diagram.ts"
import { pressedAt, viewOf } from "../internal/board.ts"
import type { Viewed } from "../internal/board.ts"
import { hash } from "../internal/hash.ts"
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

/** A table row's cells: split at the pipes no backslash escapes, the outer pipes dropped. */
const cellsOf = (line: string): ReadonlyArray<string> =>
  line.replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"))

/** A delimiter row's alignment per column, when the line is one for `n` columns. */
const alignsOf = (line: string | undefined, n: number) => {
  const cells = line?.includes("-") === true ? cellsOf(line) : []
  return cells.length === n && cells.every((c) => /^:?-+:?$/.test(c))
    ? cells.map((c) => (c.endsWith(":") ? (c[0] === ":" ? "center" : "right") : c[0] === ":" ? "left" : undefined))
    : undefined
}

const BLOCK = /^(#{1,6}([ \t]|$)|[-*+][ \t]|\d{1,9}[.)][ \t])/
/** A list item: its indent, its bullet or number and delimiter, the spaces after, its text. */
const ITEM = /^( *)(?:([-*+])|(\d{1,9})([.)]))( {1,4}|[ \t]+)(.*)$/

/**
 * Markdown's blocks as its view writes them, the words as they are: paragraphs, headings from h3, lists (nested by
 * indent, each item's lines those indented to its text or lazily continuing it) and tables.
 */
const blocks = <Msg>(h: Html.H<Msg>, raw: ReadonlyArray<string>): Array<View.Content<Msg>> => {
  const lines = raw.map((l) => l.trim())
  const indent = (j: number) => raw[j]?.search(/\S/) ?? -1
  const out: Array<View.Content<Msg>> = []
  let text: Array<string> = []
  const p = () => {
    if (text.length > 0) out.push(h.p.children(text.join("\n")))
    text = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ""
    const heading = /^(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?$/.exec(line)
    const item = ITEM.exec(raw[i] ?? "")
    const head = line.includes("|") ? cellsOf(line) : []
    const aligns = head.length === 0 ? undefined : alignsOf(lines[i + 1], head.length)
    if (line === "") p()
    else if (heading !== null) {
      p()
      out.push(h.el(`h${Math.min(6, (heading[1] ?? "").length + 2)}`).children(heading[2] ?? ""))
    } else if (item !== null && (text.length === 0 || item[3] === undefined || Number(item[3]) === 1)) {
      p()
      const items: Array<Array<string>> = []
      let col = 0
      // The next item: one with the same mark, not inside the last item's text.
      const sibling = (j: number) => {
        const it = ITEM.exec(raw[j] ?? "")
        return it !== null && (it[2] ?? it[4]) === (item[2] ?? item[4]) && (items.length === 0 || indent(j) < col)
          ? it
          : undefined
      }
      for (; i < lines.length; i++) {
        const it = sibling(i)
        if (it !== undefined) {
          col = it[0].length - (it[6] ?? "").length
          items.push([it[6] ?? ""])
        } else if (lines[i] === "") {
          // A blank line ends the list, unless more of the item or its next item follows.
          const next = lines.findIndex((l, j) => j > i && l !== "")
          if (next < 0 || (sibling(next) === undefined && indent(next) < col)) break
          items.at(-1)?.push("")
        } else if (indent(i) >= col) items.at(-1)?.push((raw[i] ?? "").slice(col))
        else if (lines[i - 1] !== "" && !BLOCK.test(lines[i] ?? "")) items.at(-1)?.push(lines[i] ?? "")
        else break
      }
      i--
      const lis = items.map((lines) => h.li.children(...blocks(h, lines)))
      out.push(
        item[3] === undefined ? h.ul.children(...lis) : h.ol.attr("start", String(Number(item[3]))).children(...lis)
      )
    } else if (aligns !== undefined) {
      p()
      const row = (cells: ReadonlyArray<string>, th: boolean) =>
        h.tr.children(...cells.map((c, j) => (th ? h.th : h.td).style({ textAlign: aligns[j] }).children(c)))
      const body = []
      for (i += 2; i < lines.length && lines[i] !== "" && !BLOCK.test(lines[i] ?? ""); i++) {
        body.push(row(cellsOf(lines[i] ?? ""), false))
      }
      out.push(h.table.children(h.thead.children(row(head, true)), h.tbody.children(...body)))
      i--
    } else text.push(line)
  }
  p()
  return out
}

/**
 * The description as HTML for a screen reader (feature 52), as Markdown writes it (`blocks`): no parser, so a page
 * with a drawing carries none. Hidden from sight.
 */
const said = <Msg>(h: Html.H<Msg>, scene: Scene.Scene) =>
  scene.description === ""
    ? []
    : [h.div.attrs({ class: "ed-said", style: HIDDEN }).children(...blocks(h, scene.description.split("\n")))]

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
  // Named for the drawing's breakpoints: a drawing beside it on the page with others takes none of its rules.
  const scope = hash(sorted.map((d) => d.from).join())
  const name = (i: number) => `ed-r${i}-${scope}`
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
/** A zoom in words, for the live region. */
const zoomSaid = (z: Zoom) => `Zoomed to ${Math.round(z.scale * 100)}%.`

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

/**
 * A part of the live board a page passes under its name only when it uses it (`zoom`, `build`, `cards` and `copy`
 * make them), so a board that never zooms, builds, shows cards or copies loads none of their code.
 * @stability unstable
 */
export interface BoardFeature<Name extends string> {
  readonly _tag: Name
}

/** What a feature adds to the live board: its value carries its code, which only the view reads. */
interface Code {
  readonly zoomed?: typeof zoomed
  readonly gestures?: typeof Gestures
  readonly walk?: (scene: Scene.Scene) => Motion.Timeline
  readonly cards?: <Msg>(h: Html.H<Msg>, scene: Scene.Scene, z: Zoom) => ReadonlyArray<View.Content<Msg>>
  readonly copy?: (v: Viewed, scheme: Look.Scheme | undefined) => Effect.Effect<LiveMessage>
}
const featureOf = <Name extends string>(_tag: Name, code: Code): BoardFeature<Name> => ({ _tag, ...code })
const isFeature = <Name extends string>(u: unknown): u is BoardFeature<Name> & Code =>
  typeof u === "object" && u !== null && "_tag" in u

const Keys = ["Space", "Enter", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"] as const
const Key = /*#__PURE__*/ Schema.Literals(Keys)
const Phase = /*#__PURE__*/ Schema.Literals(["Down", "Move", "Up", "Cancel"])
const Size = /*#__PURE__*/ Schema.Struct({
  width: /*#__PURE__*/ Schema.optional(Schema.Finite),
  height: /*#__PURE__*/ Schema.optional(Schema.Finite)
})
const Sizes = /*#__PURE__*/ Schema.Record(Schema.String, Size)

const LiveProps = /*#__PURE__*/ Schema.Struct({
  board: /*#__PURE__*/ Schema.declare(isSession, { expected: "Board" }),
  scheme: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Literals(["light", "dark", "attribute", "auto"])),
  label: /*#__PURE__*/ Schema.optional(Schema.String),
  zoom: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.declare(isFeature<"Zoom">, { expected: "zoom" })),
  build: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.declare(isFeature<"Build">, { expected: "build" })),
  cards: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.declare(isFeature<"Cards">, { expected: "cards" })),
  copy: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.declare(isFeature<"Copy">, { expected: "copy" }))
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
  Focused: {},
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
const SAID = { held: "Arrow keys choose a place, Space drops, Escape cancels.", picked: "Space picks it up." }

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
      return Effect.succeed(LiveMessage.Copied({ said: "Couldn't copy the picture: this page has no clipboard." }))
    }
    let [made, failed] = [(_: Blob) => {}, (_: unknown) => {}]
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
        onSuccess: () => LiveMessage.Copied({ said: "Picture copied." }),
        onFailure: (e) => LiveMessage.Copied({ said: `Couldn't copy the picture: ${reasonOf(e)}` })
      })
    )
  })

/** The part's words for the live region: its label; else a line's, from one end's words to the other's; else its id. */
const labelOf = (scene: Scene.Scene, part: string): string => {
  const [all, idOf] = [boxesOf(scene), (key: string) => key.slice(key.indexOf("/") + 1)]
  const name = (key: string) => ((all.get(key)?.label ?? key) === key ? idOf(key) : all.get(key)?.label ?? key)
  const end = (id: string) => name([...all.keys()].find((k) => idOf(k) === id && !k.includes("->")) ?? id)
  const [from = "", to] = idOf(part).replace(/#\d+$/, "").split("->")
  return name(part) !== idOf(part) || to === undefined ? name(part) : `the line from ${end(from)} to ${end(to)}`
}

/** What changed, in words: the place a drop lands, the part held, the part pinned or selected, or the pin let go. */
const sayOf = (s: Board.State<unknown>, pin: boolean, gone: string | undefined): string => {
  if (s.drag !== undefined) {
    return s.drag.frame.choice?.label ?? `Holding ${labelOf(s.scene, s.drag.part)}. ${SAID.held}`
  }
  const [part, cap] = [s.selection[0], (t: string) => t.replace(/^the line /, "The line ")]
  if (part !== undefined) return cap(`${labelOf(s.scene, part)}${pin ? ", pinned." : ` selected. ${SAID.picked}`}`)
  return pin && gone !== undefined ? cap(`${labelOf(s.scene, gone)}, unpinned.`) : ""
}

/** The parts a pin keeps lit: the part, the lines that touch it and their other ends, the parts that hold it. */
/** Each part's role and box (all its marks), in reading order, once per scene. */
const boxes = /*#__PURE__*/ new WeakMap<
  Scene.Scene,
  Map<string, { readonly role: Scene.Role; readonly label: string; readonly box: Scene.Box }>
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

/**
 * The pointer on the board's box in drawing units, captured for a press; the box's width and the measured copies of
 * the page's cards; with a zoom, Control or Command with the wheel, and two fingers. One mount, since an element takes
 * one. Never runs on the server; `TestHost` records it and `TestBoard` answers.
 */
const gestures = (pinch?: typeof pinchOf) =>
  Mount.makeStream("BoardGestures", {}, (node: unknown) =>
    Stream.callback<LiveMessage>((queue) => {
      if (typeof HTMLElement === "undefined" || !(node instanceof HTMLElement)) return Effect.void
      return Effect.acquireRelease(
        Effect.sync(() => listen(node, (m) => Queue.offerUnsafe(queue, m), pinch)),
        (stop) => Effect.sync(stop)
      )
    }))
const Gestures = /*#__PURE__*/ gestures()

const listen = (node: HTMLElement, send: (m: LiveMessage) => void, pinch: typeof pinchOf | undefined) => {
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
  const two = pinch?.(at, send)
  const down = (e: PointerEvent) => {
    if (e.button !== 0 || two?.take(e) === true) return
    node.setPointerCapture?.(e.pointerId)
    point(e, "Down")
  }
  const move = (e: PointerEvent) => two?.take(e) === true || point(e, "Move")
  const end = (e: PointerEvent) => two?.take(e) === true || point(e, e.type === "pointerup" ? "Up" : "Cancel")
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
  const listening = new AbortController()
  const { signal } = listening
  signal.addEventListener("abort", () => observer.disconnect())
  const on = [["pointerdown", down], ["pointermove", move], ["pointerup", end], ["pointercancel", end]] as const
  for (const [name, f] of on) node.addEventListener(name, f, { signal })
  if (two !== undefined) node.addEventListener("wheel", two.wheel, { passive: false, signal })
  return () => listening.abort()
}

/** A zoom's gestures: Control or Command with the wheel; a second finger cancels the first's press, and the two pinch. */
const pinchOf = (at: (cx: number, cy: number) => Scene.Point, send: (m: LiveMessage) => void) => {
  const points = new Map<number, { x: number; y: number }>()
  let pinch: number | undefined
  const spread = () => {
    const [a, b] = [...points.values()]
    return a && b ? { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : undefined
  }
  /** Whether a pinch takes the pointer's event. */
  const take = (e: PointerEvent): boolean => {
    const was = pinch !== undefined
    if (e.type === "pointerup" || e.type === "pointercancel") {
      points.delete(e.pointerId)
      if (points.size < 2) pinch = undefined
      return was
    }
    if (e.type === "pointerdown" || points.has(e.pointerId)) points.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (e.type === "pointerdown" && points.size === 2) {
      for (const id of points.keys()) {
        if (id !== e.pointerId) send(LiveMessage.Pointed({ phase: "Cancel", x: 0, y: 0, pointer: id }))
      }
      pinch = spread()?.d
      return true
    }
    const s = e.type === "pointermove" && pinch !== undefined ? spread() : undefined
    if (s === undefined || pinch === undefined) return false
    send(LiveMessage.Zoomed({ by: s.d / pinch, ...at(s.x, s.y) }))
    pinch = s.d
    return true
  }
  const wheel = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    send(LiveMessage.Zoomed({ by: Math.exp(-e.deltaY / 200), ...at(e.clientX, e.clientY) }))
  }
  return { take, wheel }
}

const Zooming = /*#__PURE__*/ gestures(pinchOf)

const keyOf = (key: string, shift: boolean, zoom: boolean, scene: Scene.Scene): LiveMessage | undefined => {
  const k = key === " " ? "Space" : key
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
    said: Schema.String,
    /** The part a drag held at the last change, and the words of what a drop would land on (none: it goes back). */
    held: /*#__PURE__*/ Schema.optional(Schema.String),
    lands: /*#__PURE__*/ Schema.optional(Schema.String)
  }),
  message: LiveMessage
}).make({
  init: ($) => ({ seen: 0, zoom: UNZOOMED, walk: $.props.build === undefined ? undefined : 0, said: "" }),
  update: {
    Pointed: ($, { phase, x, y, pointer }) => {
      const [scene, by] = [viewOf($.props.board)?.onScreen(), $.props.zoom?.zoomed]
      const at = Scene.fromSpace({ ...$.model.zoom, rotate: 0 }, { x, y })
      const run = $.run(commandsOf($.props.board).pointer.make({ phase, x: at.x, y: at.y, pointer }))
      const pan = $.model.pan
      // A press on the ground of a board that zooms pans it; a reader's press ends a build (feature 58).
      if (phase === "Down" && by !== undefined && scene !== undefined && pressedAt(scene, at) === undefined) {
        return run.evolve({ pan: () => ({ x, y }), walk: () => undefined })
      }
      if (pan !== undefined && scene !== undefined && by !== undefined) {
        const next = by($.model.zoom, scene, 1, { x: 0, y: 0 }, { x: x - pan.x, y: y - pan.y })
        return phase === "Move"
          ? $.evolve({ zoom: () => next, pan: () => ({ x, y }) })
          : run.evolve({ pan: () => undefined })
      }
      // A pointer cancelled puts a held part back, as Escape does.
      if (phase === "Cancel") return run.evolve({ lands: () => undefined })
      return phase === "Down" ? run.evolve({ walk: () => undefined }) : run
    },
    Pressed: ($, { key, shift }) =>
      $.run(commandsOf($.props.board).key.make({ key, shift }))
        .evolve({ walk: () => undefined, lands: (l) => (key === "Escape" ? undefined : l) }),
    Zoomed: ($, { by, x, y }) => {
      const [scene, zoomBy] = [viewOf($.props.board)?.onScreen(), $.props.zoom?.zoomed]
      const z = scene === undefined || zoomBy === undefined ? undefined : zoomBy($.model.zoom, scene, by, { x, y })
      return z === undefined ? $.model : $.evolve({ zoom: () => z, said: () => zoomSaid(z) })
    },
    Unzoomed: ($) => $.evolve({ zoom: () => UNZOOMED, said: () => zoomSaid(UNZOOMED) }),
    // Focus from the keyboard (Tab) says how the keys walk the board, since Tab itself moves on.
    Focused: ($) => $.evolve({ said: () => `Arrow keys choose a part. ${SAID.picked}` }),
    Copy: ($) => {
      const [v, write] = [viewOf($.props.board), $.props.copy?.copy]
      return v === undefined || write === undefined
        ? $.model
        : $.run(Command.make("BoardCopy", {}, () => write(v, $.props.scheme)).make({}))
    },
    Copied: ($, { said }) => $.evolve({ said: () => said }),
    Resized: ($, { width, sizes }) => $.run(commandsOf($.props.board).resize.make({ width, sizes })),
    Changed: ($, { seen }) => {
      const v = viewOf($.props.board)
      const s = v?.state()
      if (v === undefined || s === undefined) return $.evolve({ seen: () => seen })
      const [{ held, last }, drag] = [$.model, s.drag]
      const [part, choice] = [drag === undefined ? s.selection[0] : undefined, drag?.frame.choice]
      // A drag just ended says where its part went, which stands while that part stays selected.
      const said = drag === undefined && held !== undefined
        ? `${labelOf(s.scene, held)} ${$.model.lands === undefined ? "put back" : "dropped"}.`
        : part !== undefined && part === last
        ? $.model.said
        : sayOf(s, v.pin, part === undefined ? last : undefined)
      const [hold, lands] = [drag?.part, choice === undefined || choice.key === "stay" ? undefined : choice.label]
      return $.evolve({ seen: () => seen, last: () => part, said: () => said, held: () => hold, lands: () => lands })
    },
    Ticked: ($, { delta }) => {
      const s = viewOf($.props.board)?.state()
      const walk = ($.model.walk ?? 0) + Math.min(delta, 100)
      const t = s === undefined ? undefined : $.props.build?.walk?.(s.scene)
      return $.evolve({ walk: () => (t === undefined || walk >= t.duration ? undefined : walk) })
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
    const { board, label, scheme } = h.props
    const v = viewOf(board)
    if (v === undefined) return h.div
    const [s, zooms] = [v.state(), h.props.zoom]
    const walk = model.walk === undefined ? undefined : h.props.build?.walk?.(s.scene)
    const scene = walk === undefined ? v.onScreen() : walk.at(model.walk ?? 0)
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
    const [over, copies] = h.props.cards?.cards?.(h, scene, z) ?? []
    // Given no width and not yet measured, every form, switched by container queries, so nothing re-forms on load.
    const drawing = s.width === undefined && walk === undefined
      ? forms(h, formsOf(v), o)
      : [
        h.div.attrs({ class: "ed-plane", style: "position:relative" }).children(
          svgOf(h, scene, o).attr(
            "data-zoom",
            zooms === undefined ? undefined : `${num(z.scale)} ${num(z.x)} ${num(z.y)}`
          ),
          ...(over === undefined ? [] : [over])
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
    }).on("keydown", ({ key, shift, ctrl, meta }) =>
      ctrl || meta
        ? (h.props.copy !== undefined && key.toLowerCase() === "c" ? LiveMessage.Copy() : undefined)
        : keyOf(key, shift, zooms !== undefined, scene), { preventDefault: true })
      .on("focus", ({ focusVisible }) => (focusVisible ? LiveMessage.Focused() : undefined))
      .onMount((zooms?.gestures ?? Gestures)())
      .children(
        ...drawing,
        ...(copies === undefined ? [] : [copies]),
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
 * a swipe on the ground scrolls the page. Zoom, a build, cards and copy are features a page passes by name, each made
 * by this module's export of that name, so a page loads only those it uses.
 * @stability unstable
 */
export const BoardView = <M, Msg>(
  h: Html.H<Msg>,
  board: Board.Board<M>,
  options?: {
    readonly scheme?: Look.Scheme | undefined
    readonly label?: string | undefined
    /** Zoom and pan, off by default: `zoom`. */
    readonly zoom?: BoardFeature<"Zoom"> | undefined
    /** A build played on the board's scene: `build(...)`. */
    readonly build?: BoardFeature<"Build"> | undefined
    /** The page's cards over the parts: `cards(...)`. */
    readonly cards?: BoardFeature<"Cards"> | undefined
    /** Copy as an image: `copy(...)`. */
    readonly copy?: BoardFeature<"Copy"> | undefined
  }
): View.Content<Msg> => Live(h, { props: { board, ...options } })

/**
 * Zoom and pan for `BoardView`'s `zoom`: the view's own placement (`Scene.Placement`). Ctrl or Cmd with the wheel zooms
 * about the pointer, a pinch zooms, `+` and `0` zoom and reset, and dragging the ground pans, bounded to a quarter of
 * the room. A board without it leaves those keys, the wheel and the ground to the page and the session.
 * @stability unstable
 */
export const zoom: BoardFeature<"Zoom"> = /*#__PURE__*/ featureOf("Zoom", { zoomed, gestures: Zooming })

/** The build's timeline on a scene, holds between its parts, laid out once per scene. */
const walks = /*#__PURE__*/ new WeakMap<Scene.Scene, Motion.Timeline>()

/**
 * A build for `BoardView`'s `build`: plays `Motion.build` on the board's scene, each part `step` ms (default 400) in
 * `order`, held `hold` ms (default none) between parts; a reader's press or key ends it.
 * @stability unstable
 */
export const build = (options?: {
  readonly order?: ReadonlyArray<string> | undefined
  readonly step?: number | undefined
  readonly hold?: number | undefined
}): BoardFeature<"Build"> =>
  featureOf("Build", {
    walk: (scene) => {
      const hold = options?.hold ?? 0
      const held = (s: Motion.Step, i: number): ReadonlyArray<Motion.Step> =>
        i < 2 || hold <= 0 ? [s] : [{ _tag: "Hold", duration: hold }, s]
      const t = walks.get(scene) ?? Motion.timeline(Motion.build(scene, options).steps.flatMap(held))
      walks.set(scene, t)
      return t
    }
  })

/**
 * The page's cards for `BoardView`'s `cards`: `card` for a part, drawn over its mark, the overlay letting every
 * pointer event through to the board; each is measured out of sight at its mark's width into `Board.resize`'s sizes.
 * @stability unstable
 */
export const cards = (card: <A>(part: string, h: Html.H<A>) => View.Content<A> | undefined): BoardFeature<"Cards"> =>
  featureOf("Cards", {
    cards: (h, scene, z) => {
      const W = (n: number) => `${num((n / scene.width) * 100)}%`
      const H = (n: number) => `${num((n / scene.height) * 100)}%`
      const parts = [...boxesOf(scene)].flatMap(([part, { box: b }]) => {
        const shown = card(part, h)
        return shown === undefined ? [] : [{ part, b, shown }]
      })
      const overlay = h.div.attrs({
        class: "ed-cards",
        style: `position:absolute;inset:0;pointer-events:none;transform-origin:0 0;transform:translate(${W(z.x)},${
          H(z.y)
        }) scale(${num(z.scale)})`
      }).children(...parts.map(({ part, b, shown }) =>
        h.div.key(part).attrs({
          class: "ed-card",
          "data-card": part,
          style: `position:absolute;left:${W(b.x)};top:${H(b.y)};width:${W(b.width)};height:${H(b.height)}`
        }).children(shown)
      ))
      const copies = h.div.attrs({
        class: "ed-measure",
        "aria-hidden": "true",
        inert: "",
        style:
          "position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;contain:strict"
      }).children(
        ...parts.map(({ part, b, shown }) =>
          h.div.key(part).attrs({
            "data-measure": part,
            style: `display:grid;width:${num(b.width * scene.fit.scale)}px`
          })
            .children(shown)
        )
      )
      return parts.length === 0 ? [] : [overlay, copies]
    }
  })

/**
 * Copy as an image for `BoardView`'s `copy`: Ctrl or Cmd with C on the board puts its picture on the clipboard as the
 * PNG `png` makes, such as `Png.write` with the page's `Rasterizer` and `Text.Fonts` provided; the live region says
 * whether it was copied. A page that never copies loads no rasterizer.
 * @stability unstable
 */
export const copy = (
  png: (
    scene: Scene.Scene,
    options: { readonly scale: number; readonly scheme: "light" | "dark"; readonly look: Look.Look }
  ) => Effect.Effect<Uint8Array, Png.PngError | Text.FontError>
): BoardFeature<"Copy"> =>
  featureOf("Copy", {
    copy: (v, scheme) => {
      const dark = scheme === "dark" ||
        (scheme !== "light" && globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches)
      const [scale, look] = [globalThis.devicePixelRatio || 2, v.drawing((_d, _m, l) => l)]
      return copied(() => png(v.onScreen(), { scale, scheme: dark ? "dark" : "light", look }))
    }
  })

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
