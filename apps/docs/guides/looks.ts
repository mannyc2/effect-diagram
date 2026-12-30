/**
 * Looks and themes: light, dark and the reader's setting; themes from public design systems' tokens, over every
 * type; rules that pick parts by their data; and the audit of every colour pair. Every example's code runs in
 * test/code; the critical path's look is the example's own, shown as it is.
 */
import criticalPath from "../examples/look-critical-path-rule.ts"
import { json } from "../src/Example.ts"
import { code, type Guide, note, page, section, shows, text } from "./guide.ts"

export const guide: Guide = {
  group: "Drawing",
  page: () =>
    page({
      id: "looks",
      title: "Looks and themes",
      lede: "Draw in light, dark or the reader's setting, theme every type from your design system's tokens, pick " +
        "parts by their data, and check every colour pair before anything is drawn.",
      blocks: [
        section("schemes", "Light, dark or the reader's setting"),
        text(
          "schemes-what",
          "A scene carries both palettes, light and dark, as colour tokens. Writing it, pick one, " +
            "`scheme: \"light\"` or `\"dark\"`, or leave the choice to the reader with `\"auto\"`: the SVG then holds " +
            "both, and the reader's own setting (`prefers-color-scheme`) decides. A page with a switch of its own asks " +
            "for `\"attribute\"`, which goes by `data-theme=\"dark\"` on anything round the drawing. Nothing is laid out " +
            "again for either."
        ),
        shows("light-dark", "look-light-dark-system"),
        section("tokens", "A theme from design tokens"),
        text(
          "tokens-what",
          "A look is data: a palette for light and one for dark, each colour named by the job it does, such as " +
            "text, edge and accent. So a theme is a table from those jobs to a design system's tokens. Here the " +
            "U.S. government's design system, USWDS, gives each job one of its theme tokens, in light and in dark."
        ),
        shows("uswds", "look-uswds-tokens"),
        text(
          "tokens-govuk",
          "GOV.UK Frontend's functional colours make another: text black, brand blue, links in blue's shade, errors " +
            "red. GOV.UK has no dark scheme, so its look themes light alone and keeps the standard dark palette."
        ),
        shows("govuk", "look-govuk-colours"),
        note(
          "density",
          "A look's `metrics.density` (`density` in `Look.derive`) sets how close things sit. `regular` draws the " +
            "look's `metrics.space` as given; `compact` draws its grid, paddings and margins, and a graph's default " +
            "node and rank spacing, at 0.75×, and `airy` at 1.3×. Spacing a layout sets is drawn as set."
        ),
        section("every-type", "One look over every type"),
        text(
          "every-type-what",
          "Every type paints with the palette's names, so one look themes all 33. Here the USWDS look draws seven " +
            "types' own examples at a phone's width; [its sheet](/e/look-one-theme-all-types) draws all 33."
        ),
        shows("all-types", "look-one-theme-all-types", { also: 6 }),
        section("rules", "Rules that pick parts by their data"),
        text(
          "rules-what",
          "A look can hold rules too. Each picks parts by their type, their collection, their role or their data, " +
            "and sets how they look. Here one rule fades every task of Rust's release schedule, and another picks " +
            "the next release's tasks by name and keeps them whole, so the path that sets its date stands out. The " +
            "text is unchanged: the highlight lives in the look."
        ),
        shows("critical-path", "look-critical-path-rule"),
        code("critical-path-look", "json", json(criticalPath.look)),
        section("audit", "Check a look before it draws"),
        text(
          "audit-what",
          "`Look.audit` measures every pair a look promises, in light and in dark: text at 4.5:1 on each background " +
            "it may sit on, lines at 3:1. A pair under its floor is a problem at the token's path, with a fix that " +
            "sets the nearest colour that passes. This look sets its dark text a step too dark, and the audit says " +
            "so: `low-contrast` at `/dark/text`. Read this page in dark to see why."
        ),
        shows("contrast", "check-contrast-dark")
      ]
    })
}
