/**
 * The design system holds to its contract (src/ui/Design.ts): every component in src/ui has a spec in the registry
 * and a stylesheet of its own; a stylesheet styles only its component's classes, with the foundations' values; the
 * colours keep their contrast; /design draws every value of every variant, each one differently; and nothing the
 * user banned from the docs (docs-ui-bans) is drawn.
 */
import * as BunServices from "@effect/platform-bun/BunServices"
import { describe, expect, layer } from "@effect/vitest"
import * as Look from "effect-diagram/Look"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { Html, HtmlServer } from "effect/ui/html"
import { designPages, FramePage, frames } from "../src/designPage.ts"
import { appDir } from "../src/files.ts"
import { type Content, define, firsts, type H, kebab, type Spec } from "../src/ui/Design.ts"
import { specs } from "../src/ui/registry.ts"
import * as tokens from "../src/ui/tokens.ts"
import { load } from "./load.ts"

/** The modules of src/ui that are not components: the contract, the registry, the foundations, the samples. */
const support = new Set(["Design.ts", "registry.ts", "tokens.ts", "glyphs.ts", "samples.ts"])
/** src/ui, and its component modules and its stylesheets, by name, in order. */
const { modules, sheets, ui } = await load(Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const ui = path.join(appDir, "src/ui")
  const files = yield* fs.readDirectory(ui)
  return {
    ui,
    modules: Array.sort(Array.filter(files, (f) => String.endsWith(f, ".ts") && !support.has(f)), String.Order),
    sheets: Array.sort(Array.filter(files, (f) => String.endsWith(f, ".css")), String.Order)
  }
}))

/** A file of src/ui, as text. */
const readUi = Effect.fnUntraced(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  return yield* fs.readFileString(path.join(ui, file))
})

const once = { budget: 0, static: true } as const
const render = (view: (h: H) => Content): Effect.Effect<string> =>
  Effect.map(
    HtmlServer.renderToHtml(
      Html.component({ name: "Probe", model: Schema.Null, message: Schema.Never }).make({
        init: () => null,
        update: ($) => $.model,
        view
      }),
      {},
      once
    ),
    (r) => r.html
  )

/** A selector list split at its top-level commas. */
const splitList = (s: string): ReadonlyArray<string> => {
  const out: Array<string> = []
  let depth = 0
  let start = 0
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "(") depth++
    if (s[i] === ")") depth--
    if (s[i] === "," && depth === 0) {
      out.push(String.trim(String.slice(s, start, i)))
      start = i + 1
    }
  }
  return [...out, String.trim(String.slice(s, start))]
}

/** A stylesheet's selectors, at-rules left out, each split at its top-level commas. */
const selectors = (css: string): ReadonlyArray<string> => {
  const heads = Array.map(
    [...String.matchAll(String.replace(css, /\/\*[\s\S]*?\*\//g, ""), /([^{}]+)\{/g)],
    (m) => String.trim(m[1]!)
  )
  return Array.flatMap(
    Array.filter(heads, (s) => !String.startsWith(s, "@") && !/^(from|to|\d+%)$/.test(s)),
    splitList
  )
}

const foundation = new Set(Array.map(tokens.properties(), (p) => p.name))

describe("the design system", () => {
  layer(BunServices.layer)((it) => {
    it.effect("has a spec in the registry and a stylesheet for every component in src/ui", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        expect(modules.length).toBeGreaterThan(0)
        for (const file of modules) {
          const mod: { readonly spec?: Spec } = yield* Effect.promise(() => import(path.join(ui, file)))
          expect(mod.spec, `${file} exports no spec`).toBeDefined()
          expect(specs, `${file}'s spec is not in the registry`).toContain(mod.spec)
          expect(`${mod.spec?.name}.ts`, `${file} names its spec otherwise`).toBe(file)
          const sheet = path.join(ui, String.replace(file, /\.ts$/, ".css"))
          expect(yield* fs.exists(sheet), `${file} has no stylesheet`).toBe(true)
        }
        expect(specs.length).toBe(modules.length)
        expect(
          Array.filter(sheets, (s) => s !== "base.css" && !Array.contains(modules, String.replace(s, /\.css$/, ".ts")))
        ).toEqual([])
      }))

    it.effect("styles only a component's own classes in its stylesheet, and no class in base.css", () =>
      Effect.gen(function*() {
        for (const spec of specs) {
          const prefix = kebab(spec.name)
          expect(spec.slug).toBe(prefix)
          const css = yield* readUi(`${spec.name}.css`)
          for (const selector of selectors(css)) {
            expect(String.startsWith(selector, `.${prefix}`), `${spec.name}.css: ${selector} starts with another class`)
              .toBe(true)
            for (const [, name] of String.matchAll(selector, /\.(-?[a-z_][\w-]*)/g)) {
              expect(
                name === prefix || String.startsWith(name!, `${prefix}-`),
                `${spec.name}.css: ${selector} styles .${name}`
              )
                .toBe(true)
            }
          }
        }
        for (const selector of selectors(yield* readUi("base.css"))) {
          expect(selector, "base.css styles a class").not.toMatch(/\.[a-z_]/)
        }
      }))

    it.effect("sets colours only through the foundations' properties", () =>
      Effect.gen(function*() {
        const named = /(?<![\w-])(white|black|red|green|blue|gray|grey|silver|orange|yellow|purple|pink|brown)(?![\w-])/
        for (const sheet of sheets) {
          const css = String.replace(yield* readUi(sheet), /\/\*[\s\S]*?\*\//g, "")
          const values = Array.map([...String.matchAll(css, /:\s*([^;{}]+)[;}]/g)], (m) => m[1]!)
          for (const value of values) {
            expect(value, `${sheet}: ${value} writes a colour`).not.toMatch(
              /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|oklch|oklab|lab|lch|color)\(/i
            )
            expect(value, `${sheet}: ${value} names a colour`).not.toMatch(named)
          }
          const own = sheet === "base.css" ? "" : `--${kebab(String.replace(sheet, /\.css$/, ""))}-`
          for (const [, name] of String.matchAll(css, /var\((--[\w-]+)/g)) {
            expect(
              foundation.has(name!) || (own !== "" && String.startsWith(name!, own)),
              `${sheet}: var(${name}) is not a foundation`
            )
              .toBe(true)
          }
        }
      }))

    it("keeps each text colour at 4.5:1 and each edge colour at 3:1 on every surface, in both schemes", () => {
      const short = Array.filter(tokens.checks(), (c) => c.ratio < c.least)
      expect(Array.map(short, (c) => `--${c.colour} on --${c.on} (${c.scheme}): ${c.ratio.toFixed(2)}:1`)).toEqual([])
      expect(tokens.checks().length).toBeGreaterThan(40)
    })

    it("puts a drawing on the library's own canvas", () => {
      expect(tokens.colours.canvas.light).toBe(Look.standard.light.canvas)
      expect(tokens.colours.canvas.dark).toBe(Look.standard.dark?.canvas)
    })

    it.effect("draws every value of every variant, each differently", () =>
      Effect.gen(function*() {
        for (const spec of specs) {
          const first = firsts(spec)
          for (const v of spec.variants) {
            expect(v.values.length, `${spec.name}.${v.prop} has one value`).toBeGreaterThan(1)
            const drawn = yield* Effect.forEach(
              v.values,
              (value) => render((h) => spec.demo(h, { ...first, [v.prop]: value }, "probe")),
              { concurrency: 1 }
            )
            expect(new Set(drawn).size, `${spec.name}: two values of ${v.prop} draw the same`).toBe(v.values.length)
          }
        }
      }))

    it("has a page for every component, and frames for those that hold a page's landmarks", () => {
      const pages = designPages({ commit: "0", day: "2026-12-06", effect: "4" })
      expect(Array.sort(Array.map(pages, (p) => p.path), String.Order)).toEqual(
        Array.sort(["/design", ...Array.map(specs, (s) => `/design/${s.slug}`)], String.Order)
      )
      const framed = Array.map(Array.filter(specs, (s) => s.frame !== undefined), (s) => s.slug)
      expect(framed).toEqual(expect.arrayContaining(["navbar", "footer", "page"]))
      expect(new Set(Array.map(frames(), (f) => f.spec.slug))).toEqual(new Set(framed))
    })

    it.effect("draws nothing the docs have banned", () =>
      Effect.gen(function*() {
        const pages = designPages({ commit: "0", day: "2026-12-06", effect: "4" })
        const pageHtml = yield* Effect.forEach(
          pages,
          (p) => Effect.map(HtmlServer.renderToHtml(p.page, {}, once), (r) => r.html),
          { concurrency: 1 }
        )
        const frameHtml = yield* Effect.forEach(
          frames(),
          (f) => Effect.map(HtmlServer.renderToHtml(FramePage(f), {}, once), (r) => r.html),
          { concurrency: 1 }
        )
        for (const page of [...pageHtml, ...frameHtml]) {
          // `{data} · {data}` rows: no separator dot or bullet between bits of metadata.
          expect(page).not.toMatch(/[·•]/)
        }
        for (const sheet of sheets) {
          const css = yield* readUi(sheet)
          // Eyebrow labels: small capitals over a heading.
          expect(css, `${sheet} sets words in capitals`).not.toMatch(
            /text-transform:\s*uppercase|font-variant:\s*small-caps/
          )
        }
        for (const file of modules) expect(yield* readUi(file), `${file} writes a dot`).not.toMatch(/[·•]/)
      }))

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
})
