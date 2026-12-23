/** Info. The title, then the library's name and version under it. It has no parts, so it honours no rule. */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import type { Info } from "./model.ts"

/** The version of this library, written here so a drawing reads no file; a test holds it to package.json. */
export const VERSION = "3.0.0"

export const describe = (model: Info): string =>
  D.says({ title: model.title, kind: "info diagram", detail: `, drawn by effect-diagram ${VERSION}` })

export const drawing: Diagram.Drawing<Info> = (model, attempt) => {
  const s = S.sheet("info", model, attempt, { compact: true, honors: "it has no parts", collections: [] })
  const words = s.words(`effect-diagram v${VERSION}`, "body", { fill: "text2", width: s.room })
  s.text(undefined, "version", words, [0, 0])
  return s.done(describe(model), { gap: 8 })
}

export const drawable: Diagram.Drawable<Info> = {
  name: "info",
  describe,
  drawing,
  forms: [{ name: "card", settings: () => ({}), tight: false }],
  engines: []
}
