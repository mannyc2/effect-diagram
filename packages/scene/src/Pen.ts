/**
 * A pen: marks put down in the order they are painted, each named by the part it draws and by what it is of that part,
 * inside groups opened as they are needed. The kits draw every type with one; a drawing that is no type takes one
 * itself, and `Scene.modify(Scene.empty(width, height), pen.drawn)` is its scene. That has no colours by name yet:
 * `Scene.repaint(scene, look)` gives it a look's (`surface`, `text`, `accent`), and a name with none is drawn black.
 *
 * Plain: a pen holds arrays and adds to them. Words are measured before they are drawn (`Text.Measure`).
 *
 * @stability unstable
 * @since 4.0.0
 */
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Geometry from "./Geometry.ts"
import * as Scene from "./Scene.ts"

export type At = readonly [x: number, y: number]
export type Box = readonly [x: number, y: number, width: number, height: number]

/** Points of a path, flat: its start, then three a cubic segment (`Geometry.lineTo`, `Geometry.arc`). */
type Points = ReadonlyArray<number>

/** What a mark draws: a part by its key, or with an id of its own, a link, the morph key, data row and other parts. */
export type Of = string | undefined | {
  readonly part?: string
  readonly id?: string
  readonly link?: string
  readonly key?: string
  readonly row?: number
  readonly parts?: ReadonlyArray<string>
}

/** How a mark is drawn, past its paint. */
export interface Options {
  readonly role?: Scene.Role
  readonly label?: string
  /** What it is made of, for a look's finish to paint. */
  readonly made?: Scene.Made
}
export interface RectOptions extends Options {
  /** How round its corners are: one radius, or one each from the top left clockwise. */
  readonly radius?: number | Geometry.Corners
}
export interface PathOptions extends Options {
  readonly closed?: boolean
}
/** Words as they were measured, and the font and the colour they are set in. */
export interface Words {
  readonly box: Text.Box
  readonly font: Text.Font
  readonly fill: string
}
export interface TextOptions extends Options {
  readonly anchor?: Scene.Text["anchor"]
  /** Set on a box of the canvas's colour, so it reads over a line or a mark; a number shows that much of the box. */
  readonly halo?: boolean | number
  /** Its paint besides its colour. */
  readonly paint?: Scene.Paint
  /** What they stand on; found when a look is put on, unless given. */
  readonly on?: string | Scene.Made
}
/** How a path is painted. A pen has no look to take an arrowhead from, so a head is a path of its own. */
type PathPaint = Omit<Scene.Paint, "head" | "tail">
/** What an image is drawn with besides its box: the mark's own fields. */
type Picture = Partial<Omit<Scene.Image, "_tag" | "id" | "x" | "y" | "width" | "height">> & Pick<Scene.Image, "href">

/** What was drawn: a scene's fields. */
export interface Drawn {
  readonly marks: ReadonlyArray<Scene.Mark>
  readonly groups: ReadonlyArray<Scene.Group>
  readonly defs: Scene.Defs
}

export interface Pen {
  readonly rect: (of: Of, name: string, box: Box, paint: Scene.Paint | undefined, options?: RectOptions) => void
  /** A circle, or an ellipse with an `ry` of its own. */
  readonly circle: (
    of: Of,
    name: string,
    circle: readonly [...At, rx: number, ry?: number],
    paint: Scene.Paint,
    options?: Options
  ) => void
  /** A path through points, or an outline as it is. */
  readonly path: (
    of: Of,
    name: string,
    path: Points | Scene.Outline,
    paint: PathPaint,
    options?: PathOptions
  ) => void
  /** One path of several runs. */
  readonly paths: (
    of: Of,
    name: string,
    runs: ReadonlyArray<Points>,
    paint: PathPaint,
    options?: PathOptions
  ) => void
  /** Words, `at` the top of their first line; nothing for none. */
  readonly text: (of: Of, name: string, words: Words, at: At, options?: TextOptions) => void
  readonly image: (of: Of, name: string, box: Box, picture: Picture) => void
  /**
   * A pen whose marks move, fade and are cut together. The group is drawn where its first mark is, inside this pen's
   * own, and is not there without one. An `id` given is one group's: give another its own, or none.
   */
  readonly group: (group?: Partial<Omit<Scene.Group, "parent">>) => Pen
  /** The name a paint gives a gradient or a pattern by, as its `fill` or `stroke`. */
  readonly fill: (def: Scene.FillDef) => string
  /** All that is on the sheet so far, also when a group's pen is asked. What is drawn later is not added to it. */
  readonly drawn: () => Drawn
}

/** The name of a mark that goes with another of its part's: `label#back`. */
export const under = (name: string, what: string): string => (name === "" ? what : `${name}#${what}`)

/** A mark's id (its part's key, then what it is of the part), its role, what it draws and what it says. */
const named = (of: Of, name: string, plain: Scene.Role, { label, made, role = plain }: Options = {}) => {
  const tags = Predicate.isString(of) ? { part: of } : of
  const own = tags?.id ?? tags?.part
  const id = own === undefined ? name : name === "" ? own : `${own}#${name}`
  return { ...tags, ...(label === undefined ? {} : { label }), ...(made === undefined ? {} : { made }), role, id }
}

/** What some options say, those left undefined not among them, so what is drawn equals the same drawn without. */
const given = <A extends object>(options: A): A => {
  const out = { ...options }
  for (const k in out) if (out[k] === undefined) Reflect.deleteProperty(out, k)
  return out
}

/** A group as it was asked for, and the one it is in. */
interface Opened {
  readonly group: Partial<Omit<Scene.Group, "parent">>
  readonly parent: Opened | undefined
}

/**
 * A pen on a sheet of its own. What it names itself, a group with no id and a gradient, starts with `names`: give each
 * its own where two pens draw one scene.
 */
export const make = (names = ""): Pen => {
  const marks: Array<Scene.Mark> = []
  const held = new Map<Scene.Mark, Opened>()
  const groups = new Set<Opened>()
  const fills: Array<[name: string, def: Scene.FillDef]> = []
  /** A group is there from its first mark on, after those it is in. */
  const open = (group: Opened) => {
    if (group.parent !== undefined) open(group.parent)
    groups.add(group)
  }
  /** What each group is called: its own id, else a name no other has, also none that was opened after it. */
  const called = (): ReadonlyMap<Opened | undefined, string> => {
    const taken = new Set(Array.map(Array.fromIterable(groups), ({ group }) => group.id))
    const unnamed = (n: number): string => taken.has(`${names}g${n}`) ? unnamed(n + 1) : `${names}g${n}`
    return new Map<Opened | undefined, string>(Array.map(Array.fromIterable(groups), (g, i) => {
      const id = g.group.id ?? unnamed(i)
      taken.add(id)
      return [g, id] as const
    }))
  }
  const within = (inside: Opened | undefined): Pen => {
    const put = (mark: Scene.Mark) => {
      marks.push(mark)
      if (inside === undefined) return
      open(inside)
      held.set(mark, inside)
    }
    const paths: Pen["paths"] = (of, name, runs, paint, o) =>
      path(
        of,
        name,
        Scene.cubicOutline(Array.map(runs, (points) => ({ points, closed: o?.closed ?? false }))),
        paint,
        o
      )
    const path: Pen["path"] = (of, name, shape, paint, o) =>
      "contours" in shape
        ? put({ _tag: "Path", ...named(of, name, "edge", o), outline: shape, paint })
        : paths(of, name, [shape], paint, o)
    const rect: Pen["rect"] = (of, name, [x, y, width, height], paint, o) => {
      const { radius = 0 } = o ?? {}
      const base = { ...named(of, name, "node", o), ...(paint && { paint }) }
      if (Predicate.isNumber(radius)) return put({ _tag: "Rect", ...base, x, y, width, height, radius })
      const points = Geometry.boxOutline(x, y, width, height, radius)
      put({ _tag: "Path", ...base, outline: Scene.cubicOutline([{ points, closed: true }]) })
    }
    return {
      rect,
      paths,
      path,
      circle: (of, name, [cx, cy, rx, ry = rx], paint, o) =>
        put({ _tag: "Ellipse", ...named(of, name, "node", o), cx, cy, rx, ry, paint }),
      text: (of, name, { box, fill, font }, [x, top], { anchor = "start", halo = false, on, paint, ...o } = {}) => {
        const { ascent, lines, pieces, widths } = box
        if (lines.length === 0) return
        const shown = globalThis.Number(halo)
        if (box.height > 0 && shown > 0) {
          const left = anchor === "middle" ? x - box.width / 2 : anchor === "end" ? x - box.width : x
          const back = [left - 3, top - 1, box.width + 6, box.height + 2] as const
          const ink = { fill: "canvas", ...(shown < 1 && { opacity: shown }) }
          rect(of, under(name, "back"), back, ink, { role: "label", radius: 3 })
        }
        const set = { x, y: top + ascent, lines, widths, ...(pieces && { pieces }), font, anchor }
        put({
          _tag: "Text",
          ...named(of, name, "label", o),
          ...set,
          ...(on === undefined ? {} : { on }),
          paint: { fill, ...paint }
        })
      },
      image: (of, name, [x, y, width, height], picture) =>
        put({ _tag: "Image", ...named(of, name, "node"), x, y, width, height, ...given(picture) }),
      group: (group = {}) => within({ group: given(group), parent: inside }),
      fill: (def) => {
        const name = `${names}paint-${fills.length}`
        fills.push([name, def])
        return name
      },
      drawn: () => {
        const ids = called()
        return {
          marks: Array.map(marks, (mark) => {
            const group = ids.get(held.get(mark))
            return group === undefined ? mark : { ...mark, group }
          }),
          groups: Array.map(Array.fromIterable(ids), ([g, id]) => {
            const parent = ids.get(g?.parent)
            return { ...g?.group, id, ...(parent === undefined ? {} : { parent }) }
          }),
          defs: { fills: Record.fromEntries(fills) }
        }
      }
    }
  }
  return within(undefined)
}
