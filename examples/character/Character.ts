/**
 * The character as a type of diagram: a model with named parts, a check, a description, and a draw through a figure's
 * five stages, its parts, its rules, its layout, its pieces and its paint. A figure of it takes rules that paint or
 * grow a part, and a style's pieces in place of the house style's.
 *
 * @since 0.1.0
 */
import { pipe } from "effect"
import { Figure, type Look, Part, Problem, Type } from "../../src/index.ts"
import * as Layout from "./Layout.ts"
import * as Rig from "./Rig.ts"
import * as Style from "./Style.ts"

const valueAt = (model: Rig.Model, key: string): unknown =>
  Rig.pathOf(key).reduce<unknown>((at, step) => (typeof at === "object" && at !== null ? (at as Record<string, unknown>)[step] : undefined), model)

/** Every number outside its row's range, and a postage that is neither a label nor a stamp. */
const check = (model: Rig.Model): ReadonlyArray<Problem.Problem> =>
  [...Rig.DESIGN, ...Rig.POSE].flatMap((row): ReadonlyArray<Problem.Problem> => {
    const value = valueAt(model, row.key)
    const path = Problem.pathOf(Rig.pathOf(row.key))
    if ("kind" in row && row.kind === "choice") {
      return typeof value === "string" && row.options.includes(value)
        ? []
        : [Problem.make({ code: "character-choice", path, what: `${row.label} is ${String(value)}`, why: `It is one of ${row.options.join(" or ")}`, fix: `Write ${row.options[0]}` })]
    }
    const { min, max } = row as Rig.Range | Rig.Posed
    if (typeof value === "number" && Number.isFinite(value) && value >= min - 1e-9 && value <= max + 1e-9) return []
    return [Problem.make({ code: "character-range", path, what: `${row.label} is ${String(value)}`, why: `It runs from ${min} to ${max}`, fix: `Write a number from ${min} to ${max}` })]
  })

const word = (value: number, words: readonly [low: string, middle: string, high: string], low: number, high: number): string =>
  value < low ? words[0] : value > high ? words[2] : words[1]

/** The character in a few sentences: what it is, how it's built, and what its face and flaps are doing. */
const describe = (model: Rig.Model): string => {
  const { body, eyes, mouth, flaps, postage } = model
  const shape = `${(body.w * 2).toFixed(2)} wide, ${(body.h * 2).toFixed(2)} high and ${(body.d * 2).toFixed(2)} deep`
  const marked = postage.kind === "label" ? "a shipping label on its side" : "a stamp at its corner"
  const open = ((eyes.left.open + eyes.right.open) / 2) * (1 - eyes.lid)
  const face = `Its eyes are ${word(open, ["shut", "half open", "open"], 0.15, 0.7)}, and its mouth is ${word(mouth.open, ["shut", "a little open", "open"], 0.1, 0.5)} and ${word(mouth.smile, ["frowning", "straight", "smiling"], -0.2, 0.2)}.`
  const raised = (["left", "right"] as const).filter((side) => flaps[side].open > 0.5)
  const flapsSay = raised.length === 0 ? "Its flaps are shut." : raised.length === 2 ? "Both its flaps are open." : `Its ${raised[0]} flap is open.`
  return `# ${model.name}\n\nA mailpiece with a face: a box ${shape}, in units of its size, with ${marked}${postage.tape > 0 ? ", taped across the top" : ""}. ${face} ${flapsSay}\n`
}

/**
 * The character's type.
 *
 * @stability unstable
 * @category types
 * @since 0.1.0
 */
export const type: Type.Type<Rig.Model, Layout.Places> = Type.make<Rig.Model, Layout.Places>({
  name: "character",
  title: (model) => model.name,
  check,
  draw: (model) => Figure.draw(Figure.make(type), model),
  describe,
  stages: {
    instances: (model) => Part.instances(Rig.Model, model),
    layout: Layout.layout,
    pieces: Style.piecesOf(Style.HOUSE)
  }
})

/**
 * The character's type and its Schema, as a figure is made from.
 *
 * @stability unstable
 * @category types
 * @since 0.1.0
 */
export const module = { Model: Rig.Model, type } as const

/**
 * A figure of the character in a style, with a look's rules and guides over it.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const figure = (style: Style.Style, look: Look.Look = {}): Figure.Figure<Rig.Model, Layout.Places> =>
  pipe(Figure.make(type, look), Figure.pieces(Style.piecesOf(style)))
