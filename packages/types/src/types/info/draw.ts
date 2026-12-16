/**
 * Info, part 2 of 4: the drawing, Schema-free: the title, then the library's name and version under it in `text2`.
 * It has no parts, so the draw says each look rule for it `unhonored`.
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as D from "@effect-diagram/core/kit/Draw"
import * as Kernel from "@effect-diagram/doc/Kernel"
import type { Info } from "./model.ts"

/** The version of this library, written here so a drawing reads no file; a test holds it to package.json. */
export const VERSION = "0.1.0-beta.2"

export const describe = (model: Info): string =>
  D.says({ title: model.title, kind: "info diagram", detail: `, drawn by effect-diagram ${VERSION}` })

export const drawing: Diagram.Drawing<Info> = (model, context) => {
  const m = context.look.metrics
  const room = context.width
  const margin = D.marginOf(m, room)
  const font = D.fontOf(m, "body")
  const b = context.measure({
    text: `effect-diagram v${VERSION}`,
    font,
    maxWidth: room === undefined ? undefined : room - 2 * margin
  })
  const mark = D.text("version", undefined, "label", b, font, [0, 0], "text2")
  return Kernel.done(
    D.frameScene("info", m, context.measure, room, margin, { x: 0, y: 0, width: b.width, height: b.height }, [mark], {
      title: model.title,
      description: model.description ?? describe(model),
      titleGap: 8
    })
  )
}

/** One form: two lines of words, which wrap in a narrow room. */
export const forms: ReadonlyArray<Fit.Form<Info>> = [{ name: "card", settings: () => ({}), tight: false }]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Info> = { name: "info", describe, drawing, forms, engines: [] }
