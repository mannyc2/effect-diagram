/**
 * Info, part 2 of 4: the drawing, Schema-free: the title, then the library's name and version under it in `text2`.
 * It has no parts, so each look rule for it is said `unhonored`.
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import * as D from "../../internal/draw.ts"
import * as Run from "../../internal/run.ts"
import { looksNone } from "../../internal/unhonored.ts"
import type { Info } from "./model.ts"

/** The version of this library, written here so a drawing reads no file; a test holds it to package.json. */
export const VERSION = "0.1.0-beta.0"

export const describe = (_: Info): string => `An info diagram, drawn by effect-diagram ${VERSION}.`

export const drawing: Diagram.Drawing<Info> = (model, context) => {
  const [m, room] = [context.look.metrics, context.width]
  const margin = D.marginOf(m, room)
  const font = D.fontOf(m, "body")
  const b = context.measure({
    text: `effect-diagram v${VERSION}`,
    font,
    maxWidth: room === undefined ? undefined : room - 2 * margin
  })
  const mark = D.text("version", undefined, "label", b, font, [0, 0], "text2")
  return Run.done(
    D.frameScene("info", m, context.measure, room, margin, { x: 0, y: 0, width: b.width, height: b.height }, [mark], {
      title: model.title,
      description: model.description ?? describe(model),
      titleGap: 8,
      fitProblems: looksNone("info", context.look, model.look?.rules)
    })
  )
}

/** One form: two lines of words, which wrap in a narrow room. */
export const forms: ReadonlyArray<Fit.Form<Info>> = [{ name: "card", settings: () => ({}), tight: false }]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Info> = { name: "info", drawing, forms, engines: [] }
