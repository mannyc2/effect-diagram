/**
 * The design system holds to its contract (src/ui/Design.ts): every component in src/ui has a spec in the registry
 * and a stylesheet of its own; a stylesheet styles only its component's classes, with the foundations' values; the
 * colours keep their contrast; /design draws every value of every variant, each one differently; and nothing the
 * user banned from the docs (docs-ui-bans) is drawn.
 */
import * as Look from "effect-diagram/Look"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Html, HtmlServer } from "effect/ui/html"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { designPages, FramePage, frames } from "../src/designPage.ts"
import { appDir } from "../src/files.ts"
import { type Content, define, firsts, type H, kebab, type Spec } from "../src/ui/Design.ts"
import { specs } from "../src/ui/registry.ts"
import * as tokens from "../src/ui/tokens.ts"

const ui = join(appDir, "src/ui")
/** The modules of src/ui that are not components: the contract, the registry, the foundations, the samples. */
const support = new Set(["Design.ts", "registry.ts", "tokens.ts", "glyphs.ts", "samples.ts"])
const modules = readdirSync(ui).filter((f) => f.endsWith(".ts") && !support.has(f)).sort()
const sheets = readdirSync(ui).filter((f) => f.endsWith(".css")).sort()

const once = { budget: 0, static: true } as const
const render = (view: (h: H) => Content): Promise<string> =>
  Effect.runPromise(
    HtmlServer.renderToHtml(
      Html.component({ name: "Probe", model: Schema.Null, message: Schema.Never }).make({
        init: () => null,
        update: ($) => $.model,
        view
      }),
      {},
      once
    )
  ).then((r) => r.html)

/** A stylesheet's selectors, at-rules left out, each split at its top-level commas. */
const selectors = (css: string): ReadonlyArray<string> =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{/g)].map((m) => m[1]!.trim())
    .filter((s) => !s.startsWith("@") && !/^(from|to|\d+%)$/.test(s))
    .flatMap((s) => {
      const out: Array<string> = []
      let depth = 0
      let start = 0
      for (let i = 0; i < s.length; i++) {
        if (s[i] === "(") depth++
        if (s[i] === ")") depth--
        if (s[i] === "," && depth === 0) {
          out.push(s.slice(start, i).trim())
          start = i + 1
        }
      }
      return [...out, s.slice(start).trim()]
    })

const foundation = new Set(tokens.properties().map((p) => p.name))

describe("the design system", () => {
  it("has a spec in the registry and a stylesheet for every component in src/ui", async () => {
    expect(modules.length).toBeGreaterThan(0)
    for (const file of modules) {
      const mod: { readonly spec?: Spec } = await import(join(ui, file))
      expect(mod.spec, `${file} exports no spec`).toBeDefined()
      expect(specs, `${file}'s spec is not in the registry`).toContain(mod.spec)
      expect(`${mod.spec?.name}.ts`, `${file} names its spec otherwise`).toBe(file)
      expect(existsSync(join(ui, file.replace(/\.ts$/, ".css"))), `${file} has no stylesheet`).toBe(true)
    }
    expect(specs.length).toBe(modules.length)
    expect(sheets.filter((s) => s !== "base.css" && !modules.includes(s.replace(/\.css$/, ".ts")))).toEqual([])
  })

  it("styles only a component's own classes in its stylesheet, and no class in base.css", () => {
    for (const spec of specs) {
      const prefix = kebab(spec.name)
      expect(spec.slug).toBe(prefix)
      const css = readFileSync(join(ui, `${spec.name}.css`), "utf8")
      for (const selector of selectors(css)) {
        expect(selector.startsWith(`.${prefix}`), `${spec.name}.css: ${selector} starts with another class`).toBe(true)
        for (const [, name] of selector.matchAll(/\.(-?[a-z_][\w-]*)/g)) {
          expect(name === prefix || name!.startsWith(`${prefix}-`), `${spec.name}.css: ${selector} styles .${name}`)
            .toBe(true)
        }
      }
    }
    for (const selector of selectors(readFileSync(join(ui, "base.css"), "utf8"))) {
      expect(selector, "base.css styles a class").not.toMatch(/\.[a-z_]/)
    }
  })

  it("sets colours only through the foundations' properties", () => {
    const named = /(?<![\w-])(white|black|red|green|blue|gray|grey|silver|orange|yellow|purple|pink|brown)(?![\w-])/
    for (const sheet of sheets) {
      const css = readFileSync(join(ui, sheet), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
      const values = [...css.matchAll(/:\s*([^;{}]+)[;}]/g)].map((m) => m[1]!)
      for (const value of values) {
        expect(value, `${sheet}: ${value} writes a colour`).not.toMatch(
          /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|oklch|oklab|lab|lch|color)\(/i
        )
        expect(value, `${sheet}: ${value} names a colour`).not.toMatch(named)
      }
      const own = sheet === "base.css" ? "" : `--${kebab(sheet.replace(/\.css$/, ""))}-`
      for (const [, name] of css.matchAll(/var\((--[\w-]+)/g)) {
        expect(
          foundation.has(name!) || (own !== "" && name!.startsWith(own)),
          `${sheet}: var(${name}) is not a foundation`
        )
          .toBe(true)
      }
    }
  })

  it("keeps each text colour at 4.5:1 and each edge colour at 3:1 on every surface, in both schemes", () => {
    const short = tokens.checks().filter((c) => c.ratio < c.least)
    expect(short.map((c) => `--${c.colour} on --${c.on} (${c.scheme}): ${c.ratio.toFixed(2)}:1`)).toEqual([])
    expect(tokens.checks().length).toBeGreaterThan(40)
  })

  it("puts a drawing on the library's own canvas", () => {
    expect(tokens.colours.canvas.light).toBe(Look.standard.light.canvas)
    expect(tokens.colours.canvas.dark).toBe(Look.standard.dark?.canvas)
  })

  it("draws every value of every variant, each differently", async () => {
    for (const spec of specs) {
      const first = firsts(spec)
      for (const v of spec.variants) {
        expect(v.values.length, `${spec.name}.${v.prop} has one value`).toBeGreaterThan(1)
        const drawn = await Promise.all(
          v.values.map((value) => render((h) => spec.demo(h, { ...first, [v.prop]: value }, "probe")))
        )
        expect(new Set(drawn).size, `${spec.name}: two values of ${v.prop} draw the same`).toBe(v.values.length)
      }
    }
  })

  it("has a page for every component, and frames for those that hold a page's landmarks", () => {
    const pages = designPages({ commit: "0", day: "2026-12-06", effect: "4" })
    expect(pages.map((p) => p.path).sort()).toEqual(["/design", ...specs.map((s) => `/design/${s.slug}`)].sort())
    const framed = specs.filter((s) => s.frame !== undefined).map((s) => s.slug)
    expect(framed).toEqual(expect.arrayContaining(["navbar", "footer", "page"]))
    expect(new Set(frames().map((f) => f.spec.slug))).toEqual(new Set(framed))
  })

  it("draws nothing the docs have banned", async () => {
    const pages = designPages({ commit: "0", day: "2026-12-06", effect: "4" })
    const html = await Promise.all([
      ...pages.map((p) => Effect.runPromise(HtmlServer.renderToHtml(p.page, {}, once)).then((r) => r.html)),
      ...frames().map((f) => Effect.runPromise(HtmlServer.renderToHtml(FramePage(f), {}, once)).then((r) => r.html))
    ])
    for (const page of html) {
      // `{data} · {data}` rows: no separator dot or bullet between bits of metadata.
      expect(page).not.toMatch(/[·•]/)
    }
    for (const sheet of sheets) {
      const css = readFileSync(join(ui, sheet), "utf8")
      // Eyebrow labels: small capitals over a heading.
      expect(css, `${sheet} sets words in capitals`).not.toMatch(
        /text-transform:\s*uppercase|font-variant:\s*small-caps/
      )
    }
    for (const file of modules) expect(readFileSync(join(ui, file), "utf8"), `${file} writes a dot`).not.toMatch(/[·•]/)
  })

  it("refuses a spec that leaves out a variant's value", () => {
    interface Probe {
      readonly size?: "sm" | "md" | "lg"
    }
    const whole = define<Probe>()({
      name: "Probe",
      group: "Primitives",
      summary: "A probe.",
      variants: { size: ["sm", "md", "lg"] },
      props: { size: { about: "Its size." } },
      demo: (h) => h.span
    })
    expect(whole.variants).toEqual([{ prop: "size", values: ["sm", "md", "lg"] }])
    expect(whole.props).toEqual([{ name: "size", about: "Its size.", type: `"sm" | "md" | "lg"` }])
    // @ts-expect-error -- `lg` is left out of the variants, so /design could not draw it
    define<Probe>()({
      name: "Probe",
      group: "Primitives",
      summary: "A probe.",
      variants: { size: ["sm", "md"] },
      props: { size: { about: "Its size." } },
      demo: (h) => h.span
    })
  })
})
