/**
 * Info, part 2 of 4: the drawing, Schema-free: the title, then the library's name and version under it in `text2`.
 * It has no parts, so each look rule for it is said `unhonored`.
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import * as Run from "../../internal/run.ts"
import * as Scenes from "../../internal/scene.ts"
import { looksNone } from "../../internal/unhonored.ts"
import type * as Scene from "../../Scene.ts"
import type * as Text from "../../Text.ts"
import type { Info } from "./model.ts"

/** The version of this library, written here so a drawing reads no file; a test holds it to package.json. */
export const VERSION = "0.1.0-beta.0"

export const describe = (_: Info): string => `An info diagram, drawn by effect-diagram ${VERSION}.`

export const drawing: Diagram.Drawing<Info> = (model, context) => {
  const m = context.look.metrics
  const room = context.width
  const margin = room !== undefined && room < 480 ? m.space.margin.narrow : m.space.margin.wide / 2
  const marks: Array<Scene.Mark> = []
  let [y, width] = [0, 0]
  const rows = [["title", model.title, "title"], ["version", `effect-diagram v${VERSION}`, "body"]] as const
  for (const [id, text, step] of rows) {
    if (!text) continue
    const t = m.type[step]
    const font: Text.Font = { ...m.font, size: t.size, lineHeight: t.line / t.size, weight: t.weight }
    const b = context.measure({ text, font, maxWidth: room === undefined ? undefined : room - 2 * margin })
    const [role, fill] = id === "title" ? ["title", "text"] as const : ["label", "text2"] as const
    const at = { x: 0, y: y + b.ascent, lines: b.lines, widths: b.widths, font, anchor: "start" } as const
    marks.push({ _tag: "Text", id, role, ...at, paint: { fill } })
    ;[y, width] = [y + b.height + 8, Math.max(width, b.width)]
  }
  const empty = Scenes.empty(width + 2 * margin, y - 8 + 2 * margin)
  const base = Scenes.translate({ ...empty, marks }, { x: margin, y: margin })
  const said = { type: "info", title: model.title ?? "", description: model.description ?? describe(model) }
  const fit = { ...base.fit, problems: looksNone("info", context.look, model.look?.rules) }
  return Run.done({ ...base, ...said, fit })
}

/** One form: two lines of words, which wrap in a narrow room. */
export const forms: ReadonlyArray<Fit.Form<Info>> = [{ name: "card", settings: () => ({}), tight: false }]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Info> = { name: "info", drawing, forms, engines: [] }
