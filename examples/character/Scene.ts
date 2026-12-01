/**
 * A move's frame drawn into the caller's scene: the box placed at its place and shaken with the picture, the props
 * that come out of its flaps, the accents in the box's style (a burst, packing peanuts for dust, speed lines, a word,
 * a postmark ring, a tick or a cross, a box lit up), the emote over it and the afterimages it leaves. Every mark has a
 * fixed count of segments, so two frames blend; an accent that is not alive is not drawn.
 *
 * @since 0.1.0
 */
import { type Mark, Picture } from "../../src/index.ts"
import { Act, Engine } from "../../src/score/act/index.ts"
import * as Draw from "./Draw.ts"
import * as Emote from "./Emote.ts"
import * as Layout from "./Layout.ts"
import * as P from "./Perform.ts"
import * as Props from "./Props.ts"
import * as Shapes from "./Shapes.ts"
import * as Style from "./Style.ts"
import * as Styles from "./styles/index.ts"

type Segments = ReadonlyArray<Mark.Segment>

/**
 * How a scene is drawn: the style, by name or as one, and the scene's size.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Options = Readonly<{ style: Style.Style | string; size: Readonly<{ width: number; height: number }>; id?: string | undefined }>

/**
 * A style by its name, or the style given: the house style where none has the name.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const styleOf = (style: Style.Style | string): Style.Style => (typeof style === "string" ? Styles.ALL.find((each) => each.name === style) ?? Style.HOUSE : style)

/** A mark moved by a map of its points and scaled by a factor, its lines and effects with it. */
const placed = (mark: Mark.Mark, f: (p: Mark.Point) => Mark.Point, scale: number, id: string): Mark.Mark => {
  const shape = mark.shape
  const moved = ((): Mark.Shape => {
    switch (shape.type) {
      case "path":
        return { type: "path", segments: Shapes.mapped(shape.segments, f) }
      case "ellipse": {
        const c = f({ x: shape.cx, y: shape.cy })
        return { type: "ellipse", cx: c.x, cy: c.y, rx: shape.rx * scale, ry: shape.ry * scale }
      }
      case "box":
      case "text": {
        const c = f({ x: shape.x, y: shape.y })
        return { ...shape, x: c.x, y: c.y, width: shape.width * scale, height: shape.height * scale }
      }
    }
  })()
  const { press: _press, title: _title, ...rest } = mark
  return {
    ...rest,
    id,
    shape: moved,
    ...(mark.strokeWidth === undefined ? {} : { strokeWidth: mark.strokeWidth * scale }),
    ...(mark.glow === undefined ? {} : { glow: { ...mark.glow, blur: mark.glow.blur * scale } }),
    ...(mark.blur === undefined ? {} : { blur: mark.blur * scale })
  }
}

/** The box's own marks in the scene: no ground or shadow, each point carried by the frame's place and shake. */
const boxMarks = (frame: P.Frame, style: Style.Style, id: string, opacity = 1): ReadonlyArray<Mark.Mark> => {
  const picture = Draw.draw({ model: frame.model, style: style.name })
  // The anchor once a frame, not once a point: finding it lays the box out, and a frame has hundreds of points.
  const anchor = P.anchorOf(frame.model)
  const f = (p: Mark.Point): Mark.Point => {
    const q = Engine.toScene(anchor, frame.place, p)
    return { x: q.x + frame.shake.x, y: q.y + frame.shake.y }
  }
  return picture.marks
    .filter((mark) => mark.role !== "ground" && mark.role !== "shadow" && mark.role !== "grip")
    .map((mark) => {
      const out = placed(mark, f, frame.place.scale, `${id}.${mark.id}`)
      return opacity >= 1 ? out : { ...out, opacity: (out.opacity ?? 1) * opacity }
    })
}

/** A shadow under the box on its floor, as wide as it is. */
const shadow = (frame: P.Frame, style: Style.Style, id: string): ReadonlyArray<Mark.Mark> => {
  if (frame.floor === undefined) return []
  const footing = Layout.footingOf(frame.model)
  const left = P.toScene(frame.place, frame.model, { x: footing.left, y: 0 }).x
  const right = P.toScene(frame.place, frame.model, { x: footing.right, y: 0 }).x
  const rx = (right - left) / 2
  const bottom = P.toScene(frame.place, frame.model, footing.lowest).y
  const up = Math.max(0, frame.floor - bottom)
  const near = 1 / (1 + up / Math.max(1, rx * 2))
  return [{ id: `${id}.shadow`, role: "shadow", of: [], shape: { type: "ellipse", cx: (left + right) / 2 + frame.shake.x, cy: frame.floor + frame.shake.y, rx: rx * (0.7 + 0.34 * near), ry: (rx * 0.12 + 2) * (0.7 + 0.3 * near) }, fill: style.shadow, opacity: 0.16 * near }]
}

// ---------------------------------------------------------------------------------------------- accents

const star = (at: Mark.Point, outer: number, inner: number, points: number, turn: number): Segments => {
  const out: Array<Mark.Segment> = []
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner
    const a = turn + (Math.PI * i) / points
    out.push([i === 0 ? "M" : "L", at.x + Math.cos(a) * r, at.y + Math.sin(a) * r] as Mark.Segment)
  }
  return [...out, ["Z"]]
}

/** A packing peanut: an S-curved bean, as a closed path of fixed segments. */
const peanut = (at: Mark.Point, size: number, angle: number): Segments => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)]
  const p = (x: number, y: number): Mark.Point => ({ x: at.x + (x * c - y * s) * size, y: at.y + (x * s + y * c) * size })
  const pts = [p(-1, -0.35), p(-0.2, -0.55), p(0.3, -0.15), p(1, -0.35), p(1.05, 0.25), p(0.3, 0.45), p(-0.2, 0.15), p(-1, 0.35)]
  const [a = at, ...rest] = pts
  return [["M", a.x, a.y], ...rest.map((q): Mark.Segment => ["L", q.x, q.y]), ["Z"]]
}

const fade = (p: number, from = 0.6): number => (p < from ? 1 : Math.max(0, 1 - (p - from) / (1 - from)))
const pop = (p: number): number => Math.min(1, p * 6) * (1 + 0.25 * Math.max(0, 1 - p * 4))

const textMark = (id: string, text: string, at: Mark.Point, size: number, fill: string, weight: number, align: "start" | "middle", opacity = 1, turn = 0): Mark.Mark => {
  const words = Picture.words(text, { size, weight })
  const x = align === "middle" ? at.x - words.width / 2 : at.x
  const y = at.y - words.height / 2
  return {
    id,
    role: "accent",
    of: [],
    shape: { type: "text", x, y, width: words.width, height: words.height },
    fill,
    words,
    ...(opacity >= 1 ? {} : { opacity }),
    ...(turn === 0 ? {} : { turn: { angle: turn, x: at.x, y: at.y } })
  }
}

/** An accent's marks in the scene, in a style. */
const accentMarks = (accent: P.Accent, style: Style.Style, id: string): ReadonlyArray<Mark.Mark> => {
  const p = accent.life <= 0 ? 1 : Math.min(1, accent.age / accent.life)
  const line = { stroke: style.line, strokeWidth: Math.max(1.5, accent.size * 0.035) }
  switch (accent.kind) {
    case "burst": {
      // Whole on the frame it hits, then thinning as it grows a little and fades.
      const r = accent.size * (0.8 + 0.25 * p)
      return [{ id, role: "accent", of: [], shape: { type: "path", segments: star(accent.at, r, r * (0.42 + 0.3 * p), 9, 0.3) }, fill: style.paper, ...line, opacity: fade(p, 0.2) }]
    }
    case "dust": {
      // Five peanuts thrown up and out, falling back, turning, each its own way: away from `angle` where it has one.
      return Array.from({ length: 5 }, (_, i): Mark.Mark => {
        const spread = accent.angle === undefined ? -Math.PI / 2 + (i - 2) * 0.55 : accent.angle + (accent.angle === 0 ? -1 : 1) * (0.25 + i * 0.18) * -1
        const speed = accent.size * (1.4 + 0.25 * (i % 3))
        const t = accent.age
        const x = accent.at.x + Math.cos(spread) * speed * t
        const y = accent.at.y - 4 + Math.sin(spread) * speed * t + 0.5 * accent.size * 9 * t * t
        return { id: `${id}.${i}`, role: "accent", of: [], shape: { type: "path", segments: peanut({ x, y }, accent.size * 0.13, i * 1.3 + t * 7) }, fill: style.paper, ...line, strokeWidth: Math.max(1, accent.size * 0.02), opacity: fade(p, 0.5) }
      })
    }
    case "speed": {
      const angle = accent.angle ?? Math.PI
      const [c, s] = [Math.cos(angle), Math.sin(angle)]
      return [-1, 0, 1].map((k): Mark.Mark => {
        const off = k * accent.size * 0.22
        const from = { x: accent.at.x - s * off, y: accent.at.y + c * off }
        const length = accent.size * (0.6 + 0.3 * (k === 0 ? 1 : 0)) * (0.4 + 0.6 * p)
        const to = { x: from.x + c * length, y: from.y + s * length }
        return { id: `${id}.${k + 1}`, role: "accent", of: [], shape: { type: "path", segments: Shapes.capsule(from, to, Math.max(1.2, accent.size * 0.025)) }, fill: style.line, opacity: 0.7 * fade(p, 0.3) }
      })
    }
    case "word": {
      const size = accent.size * pop(p)
      const text = accent.text ?? "!"
      const turn = -8 + 16 * ((text.length * 7) % 5) / 5
      return [
        textMark(`${id}.under`, text, { x: accent.at.x + size * 0.06, y: accent.at.y + size * 0.06 }, size, style.line, 900, "middle", fade(p), turn),
        textMark(`${id}.over`, text, accent.at, size, style.stamp, 900, "middle", fade(p), turn)
      ]
    }
    case "postmark": {
      const r = accent.size * 0.5 * (1 + 0.3 * Math.max(0, 1 - accent.age * 6))
      const ink = { fill: "none", stroke: style.ink, strokeWidth: Math.max(1.5, accent.size * 0.05) }
      const opacity = 0.8 * Math.min(1, accent.age * 12)
      const wave = (y: number): Segments => {
        const x0 = accent.at.x + r * 0.9
        const step = r * 0.45
        return [["M", x0, y], ["C", x0 + step * 0.5, y - r * 0.12, x0 + step, y + r * 0.12, x0 + step * 1.5, y], ["C", x0 + step * 2, y - r * 0.12, x0 + step * 2.5, y + r * 0.12, x0 + step * 3, y]]
      }
      return [
        { id: `${id}.ring`, role: "accent", of: [], shape: { type: "path", segments: Shapes.ellipse(accent.at, r, r) }, ...ink, opacity },
        { id: `${id}.inner`, role: "accent", of: [], shape: { type: "path", segments: Shapes.ellipse(accent.at, r * 0.66, r * 0.66) }, ...ink, strokeWidth: ink.strokeWidth * 0.6, opacity },
        { id: `${id}.waves`, role: "accent", of: [], shape: { type: "path", segments: [...wave(accent.at.y - r * 0.35), ...wave(accent.at.y), ...wave(accent.at.y + r * 0.35)] }, ...ink, opacity }
      ]
    }
    case "ink": {
      const text = accent.text ?? "check"
      const s = accent.size * 0.5 * Math.min(1, 0.6 + accent.age * 4)
      const opacity = Math.min(1, accent.age * 10)
      const ink = { fill: "none", stroke: style.stamp, strokeWidth: Math.max(2, accent.size * 0.12) }
      if (text === "check") return [{ id, role: "accent", of: [], shape: { type: "path", segments: [["M", accent.at.x - s, accent.at.y], ["L", accent.at.x - s * 0.25, accent.at.y + s * 0.7], ["L", accent.at.x + s, accent.at.y - s * 0.8]] }, ...ink, opacity }]
      if (text === "cross") return [{ id, role: "accent", of: [], shape: { type: "path", segments: [["M", accent.at.x - s, accent.at.y - s], ["L", accent.at.x + s, accent.at.y + s], ["M", accent.at.x + s, accent.at.y - s], ["L", accent.at.x - s, accent.at.y + s]] }, ...ink, opacity }]
      return [textMark(id, text, accent.at, accent.size, style.ink, 500, "start")]
    }
    case "select": {
      const box = accent.box ?? { x: accent.at.x - accent.size / 2, y: accent.at.y - accent.size / 4, width: accent.size, height: accent.size / 2 }
      const blink = p < 0.3 ? (Math.floor(p * 20) % 2 === 0 ? 1 : 0.3) : 1
      return [{ id, role: "accent", of: [], shape: { type: "box", ...box, radius: 3 }, fill: style.stamp, stroke: style.stamp, strokeWidth: 2, opacity: 0.28 * blink }]
    }
  }
}

/**
 * Each kind of accent as a style draws it, for the act kit's `Act.draw`: the one drawing here every style shares, in
 * the style's tones.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const drawersOf = (style: Style.Style): Act.Drawers => {
  const drawn = (accent: Act.Accent, id: string): ReadonlyArray<Mark.Mark> => accentMarks(accent, style, id)
  return { burst: drawn, dust: drawn, speed: drawn, word: drawn, postmark: drawn, ink: drawn, select: drawn }
}

// ---------------------------------------------------------------------------------------------- a frame

/**
 * The word in the ids of the marks that draw each part of the box that touches, as a contact's check finds them: the
 * body's outline for its bottom, top, corners and faces, the flaps, the tape's strip, the beam's line and a prop.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const PARTS: Readonly<Record<P.Touch, string>> = { bottom: "body", top: "body", corner: "body", face: "body", flaps: "flap", tape: "tape.strip", beam: "beam.line", prop: "prop" }

/**
 * A frame's marks in the scene, in their order: the accents on the page, the afterimages given, the box's shadow, the
 * props rising out of its flaps, the box, the props it has set down, the words it shouts, and the emote over it. Ids start with `id`, `parcel` by default.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const frameMarks = (frame: P.Frame, options: Options, ghosts: ReadonlyArray<P.Frame> = []): ReadonlyArray<Mark.Mark> => {
  const style = styleOf(options.style)
  const id = options.id ?? "parcel"
  const ghostMarks = ghosts.flatMap((ghost, at) => boxMarks(ghost, style, `${id}.ghost.${at}`, 0.22 / (at + 1)).filter((mark) => mark.role === "face" || mark.role === "flap"))
  // A prop rising out of the flaps is behind the box's front, so the box hides what is still inside; one set down is in front.
  const propsOf = (set: boolean) =>
    frame.held.flatMap((held, at) => {
      if ((held.at !== undefined) !== set) return []
      const placing = P.heldPlacing(frame, held)
      return Props.draw(held.prop, style, { ...placing, at: { x: placing.at.x + frame.shake.x, y: placing.at.y + frame.shake.y } }, `${id}.prop.${at}`)
    })
  // Words are over the box; the rest are on the page or behind it.
  const drawers = drawersOf(style)
  const front = Act.draw(frame.accents, drawers, `${id}.accent`, (accent) => accent.kind === "word")
  const behind = Act.draw(frame.accents, drawers, `${id}.accent`, (accent) => accent.kind !== "word")
  const emote = (() => {
    if (frame.emote === undefined) return []
    const anchor = P.anchorOf(frame.model)
    const place = { x: frame.place.x - anchor.x * frame.place.scale + frame.shake.x, y: frame.place.y - anchor.y * frame.place.scale + frame.shake.y, scale: frame.place.scale }
    const spot = Emote.spotIn(Emote.spotOf(frame.model), place)
    return Emote.drawAt(frame.emote.kind, style, frame.emote.p, spot, { frame: options.size, dur: frame.emote.dur }).marks.map((mark) => ({ ...mark, id: `${id}.${mark.id}` }))
  })()
  return [...behind, ...ghostMarks, ...shadow(frame, style, id), ...propsOf(false), ...boxMarks(frame, style, id), ...propsOf(true), ...front, ...emote]
}

/**
 * A move at a time drawn alone in a scene the size given, over the style's ground, with its afterimages where the
 * frame leaves them.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const draw = (move: P.Move, t: number, options: Options, under: ReadonlyArray<Mark.Mark> = []): Mark.Picture => {
  const style = styleOf(options.style)
  const frame = move.at(t)
  const ghosts = frame.trail > 0 ? [move.at(t - 0.035), move.at(t - 0.07)] : []
  return {
    width: options.size.width,
    height: options.size.height,
    marks: [{ id: "scene.ground", role: "ground", of: [], shape: { type: "box", x: 0, y: 0, width: options.size.width, height: options.size.height }, fill: style.ground }, ...under, ...frameMarks(frame, options, ghosts)]
  }
}
