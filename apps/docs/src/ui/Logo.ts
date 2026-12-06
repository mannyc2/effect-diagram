/** The name's mark: two boxes and the line between them, as the site's icon draws them. Beside the name, always. */
import type { Html } from "effect/ui/html"
import { define } from "./Design.ts"

export const Logo = <M>(h: Html.H<M>) =>
  h.svg.attrs({ class: "logo", viewBox: "0 0 32 32", "aria-hidden": "true" }).children(
    h.rect.attrs({ x: "2", y: "9", width: "10", height: "14", rx: "2.5", class: "logo-fill" }),
    h.path.attrs({ d: "M13 16h7", class: "logo-line" }),
    h.rect.attrs({ x: "20.25", y: "10.25", width: "9.5", height: "11.5", rx: "2.25", class: "logo-line" })
  )

export const spec = define<{}>()({
  name: "Logo",
  group: "Primitives",
  summary: "The name's mark, set beside the name.",
  variants: {},
  props: {},
  stage: "compact",
  demo: (h) => Logo(h)
})
