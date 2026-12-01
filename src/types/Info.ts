/**
 * The info diagram: Mermaid's way of asking which version drew it. Its model is a title and the words a screen
 * reader gets, and its drawing says the title and the library's version.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import * as Common from "../internal/types/CommonSchema.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import type { Mark } from "../model/Mark.ts"
import * as Frame from "../internal/kit/Frame.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Type from "../draw/Type.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() =>
  Schema.Struct({
    showInfo: Schema.Boolean.annotate({ description: "Whether the text asked for the version with showInfo" }),
    ...Common.DiagramAcc
  }).annotate({ title: "Info", description: "An info diagram: a title, and the version of the library that drew it" }))()
export type Model = typeof Model.Type

/**
 * The version of this library, written here so a drawing needs no file read. A test holds it to package.json.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const VERSION = "0.1.0-beta.0"

/**
 * The library's name, which the drawing writes before its version.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const NAME = "effect-diagram"

const SIZE = 16

const titleOf = (model: Model): string => Prose.titleOf("Info", model.title, model.accTitle)

/**
 * The info diagram as a type: its name, a check that finds nothing, and the functions that title, draw and describe
 * it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "info",
  title: titleOf,
  check: () => [],
  draw: (model, options) => {
    const size = options?.size ?? SIZE
    const measure = options?.measure
    const title = Frame.title(model.title, { size, measure })
    const version = Label.layout(`${NAME} v${VERSION}`, { size, measure })
    const inner = Math.max(title?.words.width ?? 0, version.width)
    const width = Math.ceil(inner + Frame.PAD * 2)
    const height = Math.ceil((title?.height ?? 0) + version.height + Frame.PAD * 2)
    const marks: Array<Mark> = []
    marks.push(...Frame.marks(title, width))
    marks.push(Text.mark("version", "version", ["showInfo"], version, { x: width / 2, top: Frame.PAD + (title?.height ?? 0), ink: "muted" }))
    return {
      title: titleOf(model),
      width,
      height,
      marks,
      ...(model.accDescr === undefined ? {} : { description: Label.decode(model.accDescr) })
    }
  },
  describe: (model) => {
    const lines = [Prose.heading(Prose.titleOf("Info", model.title)), "", `This is an info diagram. It was drawn by ${NAME} ${VERSION}.`]
    if (model.accTitle !== undefined) lines.push("", `Accessible title: ${Label.decode(model.accTitle)}`)
    if (model.accDescr !== undefined) lines.push("", `Accessible description: ${Label.decode(model.accDescr)}`)
    return lines.join("\n")
  }
})
