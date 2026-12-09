/**
 * /design: the design system, presented as its own documentation. The overview draws the foundations from
 * ui/tokens.ts and lists every component; each component's page draws it in every value of every variant, its
 * examples, and its props. The registry (ui/registry.ts) says what there is, so a component cannot be left off.
 * Internal: no link leads here, and the pages ask not to be indexed.
 */
import * as Array from "effect/Array"
import { pipe } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import type { View } from "effect/ui"
import { type Built, builtSentence, page as shellPage } from "./shell.ts"
import { type Content, firsts, type Group, groups, type H, type Spec } from "./ui/Design.ts"
import { DocsLayout } from "./ui/DocsLayout.ts"
import { Hero } from "./ui/Hero.ts"
import { Page } from "./ui/Page.ts"
import { Preview, Previews } from "./ui/Preview.ts"
import { inGroup, specs } from "./ui/registry.ts"
import { Section } from "./ui/Section.ts"
import { SideNav } from "./ui/SideNav.ts"
import { Table } from "./ui/Table.ts"
import { Token, Tokens } from "./ui/Token.ts"
import * as tokens from "./ui/tokens.ts"

export type { Built } from "./shell.ts"

/** A drawing's choice of every variant, as code: `variant="primary" size="md"`. */
const said = (choice: Readonly<Record<string, string | boolean>>): string =>
  Array.join(
    Array.map(Record.toEntries(choice), ([k, v]) => (typeof v === "boolean" ? `${k}={${v}}` : `${k}="${v}"`)),
    " "
  )

// FRAMES -----------------------------------------------------------------------------------------------------------

/** A drawing of a component that holds a page's landmarks, as a page of its own the design page frames. */
export interface Frame {
  readonly spec: Spec
  readonly choice: Readonly<Record<string, string | boolean>>
  /** Its path under dist: `design/frames/page--wide.html`. */
  readonly file: string
}

const frameFile = (spec: Spec, choice: Readonly<Record<string, string | boolean>>): string => {
  const values = Array.map(spec.variants, (v) => globalThis.String(choice[v.prop] ?? ""))
  return `design/frames/${spec.slug}${values.length === 0 ? "" : `--${Array.join(values, "-")}`}.html`
}

/** The choices /design draws a spec in: each variant's first, then every value of each variant in turn. */
const choices = (spec: Spec): ReadonlyArray<Readonly<Record<string, string | boolean>>> => {
  const first = firsts(spec)
  return [
    first,
    ...Array.flatMap(spec.variants, (v) => Array.map(v.values, (value) => ({ ...first, [v.prop]: value })))
  ]
}

/** Every frame the design pages show, once each. */
export const frames = (): ReadonlyArray<Frame> => {
  const out = new Map<string, Frame>()
  for (const spec of specs) {
    if (spec.frame === undefined) continue
    for (const choice of choices(spec)) {
      const file = frameFile(spec, choice)
      out.set(file, { spec, choice, file })
    }
  }
  return [...out.values()]
}

/** A frame's page: the component alone, drawn with the choice. */
export const FramePage = (f: Frame) =>
  page(
    `${f.spec.name}Frame`,
    `${f.spec.name}, ${said(f.choice)}`,
    f.spec.summary,
    (h) => f.spec.demo(h, f.choice, `${f.spec.slug}-frame`)
  )

// THE PAGES --------------------------------------------------------------------------------------------------------

/** A design page: internal, so it asks search engines to pass. */
const page = (name: string, title: string, description: string, view: (h: H) => Content) =>
  shellPage(name, title, description, view, { indexed: false })

const nav = (h: H, current: string) =>
  SideNav(h, {
    label: "Design system",
    current,
    groups: [
      { title: "Foundations", links: [{ href: "/design", label: "Overview" }] },
      ...Array.map(groups, (g: Group) => ({
        title: g,
        links: Array.map(inGroup(g), (s) => ({ href: `/design/${s.slug}`, label: s.name }))
      }))
    ]
  })

const shell = (h: H, built: Built, current: string, children: View.Children<never, never>) =>
  Page(h, {
    built: builtSentence(built),
    children: [DocsLayout(h, { nav: nav(h, current), children: h.div(...children) })]
  })

/** A phone's width, at which a framed page is drawn again. */
const phone = 390

/** A drawing of a spec in a choice: in its box, or framed as a page of its own (at a phone's width, if `narrow`). */
const drawn = (
  h: H,
  spec: Spec,
  choice: Readonly<Record<string, string | boolean>>,
  id: string,
  label?: string,
  narrow = false
) =>
  Preview(h, {
    stage: spec.stage,
    ...(label === undefined ? {} : { label }),
    ...(spec.frame === undefined
      ? { children: spec.demo(h, choice, id) }
      : {
        frame: {
          src: `/${frameFile(spec, choice)}`,
          height: spec.frame,
          ...(narrow ? { width: phone } : {}),
          title: `${spec.name}, ${said(choice)}`
        }
      })
  })

const code = (h: H, text: string) => h.code(text)

/** A prop's words as its spec writes them, each name in backticks set as code. */
const words = (h: H, text: string) =>
  String.includes(text, "`")
    ? h.span.children(...Array.map(String.split(text, "`"), (part, i) => (i % 2 === 1 ? code(h, part) : part)))
    : text

const propsTable = (h: H, spec: Spec) =>
  Table(h, {
    caption: `${spec.name}'s props`,
    head: ["Prop", "Type", "Default", "What it does"],
    rows: Array.map(spec.props, (p) => ({
      key: p.name,
      cells: [code(h, p.name), code(h, p.type), p.default === undefined ? "" : code(h, p.default), words(h, p.about)]
    }))
  })

/** A component's page: its drawing, every value of each variant, its examples and its props. */
export const ComponentPage = (built: Built, spec: Spec) =>
  page(`Design${spec.name}`, `${spec.name}: design system`, spec.summary, (h) => {
    const first = firsts(spec)
    return shell(h, built, `/design/${spec.slug}`, [
      Hero(h, { title: spec.name, lede: spec.summary }),
      drawn(h, spec, first, `${spec.slug}-demo`, spec.variants.length === 0 ? undefined : said(first)),
      ...Array.map(spec.variants, (v) =>
        Section(h, {
          id: `variant-${v.prop}`,
          title: v.prop,
          lede: `Every value of ${v.prop}, the other variants at their first.`,
          children: [
            Previews(h, spec.stage).children(
              ...Array.map(v.values, (value) =>
                drawn(
                  h,
                  spec,
                  { ...first, [v.prop]: value },
                  `${spec.slug}-${v.prop}-${globalThis.String(value)}`,
                  said({
                    [v.prop]: value
                  })
                ))
            )
          ]
        })),
      ...(spec.frame === undefined ? [] : [
        Section(h, {
          id: "phone",
          title: "At a phone's width",
          lede: `The same page in a frame ${phone} px wide.`,
          children: [drawn(h, spec, first, `${spec.slug}-phone`, undefined, true)]
        })
      ]),
      ...Array.map(spec.examples, (e, i) =>
        Section(h, {
          id: `example-${i + 1}`,
          title: e.title,
          ...(e.about === undefined ? {} : { lede: e.about }),
          children: [Preview(h, { stage: spec.stage, children: e.view(h, `${spec.slug}-example-${i + 1}`) })]
        })),
      Section(h, { id: "props", title: "Props", children: [propsTable(h, spec)] })
    ])
  })

// THE OVERVIEW -----------------------------------------------------------------------------------------------------

const fontName = (font: string): string =>
  pipe(
    font,
    String.replace("var(--font-display)", "Fraunces"),
    String.replace("var(--font-ui)", "Geist"),
    String.replace("var(--font-mono)", "Geist Mono")
  )

const worst = (colour: string, scheme: "light" | "dark"): number =>
  Number.ReducerMin.combineAll(
    Array.map(Array.filter(tokens.checks(), (c) => c.colour === colour && c.scheme === scheme), (c) => c.ratio)
  )

/** The least contrast a colour must reach (`tokens.checks`), or 0 for a colour with no check. */
const leastOf = (colour: string): number =>
  Option.match(Array.findFirst(tokens.checks(), (c) => c.colour === colour), {
    onNone: () => 0,
    onSome: (c) => c.least
  })

const foundations = (h: H) => {
  const colours: Readonly<Record<string, tokens.Colour>> = tokens.colours
  const checked = [...new Set(Array.map(tokens.checks(), (c) => c.colour))]
  return [
    Section(h, {
      id: "colours",
      title: "Colours",
      lede: "Each colour in the light scheme on the left of its swatch and the dark on the right.",
      children: [
        Tokens(h, "colour").children(
          ...Array.map(Record.toEntries(colours), ([name, c]) =>
            Token(h, {
              kind: "colour",
              name: `--${name}`,
              value: `${c.light}, dark ${c.dark}`,
              use: c.use,
              light: c.light,
              dark: c.dark
            }))
        )
      ]
    }),
    Section(h, {
      id: "contrast",
      title: "Contrast",
      lede:
        "The least contrast of each colour that carries words (4.5:1) or marks a control (3:1), over every surface it sits on.",
      children: [
        Table(h, {
          caption: "The least contrast of each text and edge colour, by scheme",
          head: ["Colour", "Light", "Dark", "At least"],
          rows: Array.map(checked, (name) => ({
            key: name,
            cells: [
              code(h, `--${name}`),
              `${worst(name, "light").toFixed(2)}:1`,
              `${worst(name, "dark").toFixed(2)}:1`,
              `${leastOf(name)}:1`
            ]
          }))
        })
      ]
    }),
    Section(h, {
      id: "hues",
      title: "Hues",
      lede: "Twelve hues, one for each type's icon. Lines and words over them stay in ink.",
      children: [
        Tokens(h, "colour").children(
          ...Array.map(
            tokens.hues,
            (hue, i) =>
              Token(h, { kind: "colour", name: `--hue-${i + 1}`, value: hue, use: "A type icon's part.", light: hue })
          )
        )
      ]
    }),
    Section(h, {
      id: "type",
      title: "Type",
      lede: "Fraunces for titles and headings, Geist for everything else, and Geist Mono for code.",
      children: [
        Tokens(h, "type").children(
          ...Array.map(
            Record.toEntries(tokens.type),
            ([name, step]) =>
              Token(h, { kind: "type", name: `--type-${name}`, value: fontName(step.font), use: step.use })
          )
        )
      ]
    }),
    Section(h, {
      id: "space",
      title: "Space",
      children: [
        Tokens(h, "space").children(
          ...Array.map(
            tokens.space,
            (px, i) => Token(h, { kind: "space", name: `--space-${i + 1}`, value: `${px}px`, use: `Step ${i + 1}.` })
          )
        )
      ]
    }),
    Section(h, {
      id: "radii",
      title: "Corners",
      children: [
        Tokens(h, "radius").children(
          ...Array.map(
            Record.toEntries(tokens.radii),
            ([name, r]) => Token(h, { kind: "radius", name: `--radius-${name}`, value: `${r.px}px`, use: r.use })
          )
        )
      ]
    }),
    Section(h, {
      id: "shadows",
      title: "Shadows",
      children: [
        Tokens(h, "shadow").children(
          ...Array.map(
            Record.toEntries(tokens.shadows),
            ([name, s]) => Token(h, { kind: "shadow", name: `--shadow-${name}`, value: s.light, use: s.use })
          )
        )
      ]
    }),
    Section(h, {
      id: "motion",
      title: "Motion",
      lede: "Durations and curves. A reader who asks for less motion gets none: every duration becomes 0.",
      children: [
        Tokens(h, "motion").children(
          ...Array.map(
            Record.toEntries(tokens.durations),
            ([name, d]) => Token(h, { kind: "motion", name: `--duration-${name}`, value: `${d.ms}ms`, use: d.use })
          ),
          ...Array.map(
            Record.toEntries(tokens.easings),
            ([name, e]) => Token(h, { kind: "motion", name: `--ease-${name}`, value: e.curve, use: e.use })
          )
        )
      ]
    })
  ]
}

/** /design: the foundations, and every component by group. */
export const OverviewPage = (built: Built) =>
  page(
    "DesignOverview",
    "Design system",
    "The tokens, primitives and components the docs pages are built from.",
    (h) =>
      shell(h, built, "/design", [
        Hero(h, {
          title: "Design system",
          lede:
            "The tokens, primitives and components the docs pages are built from. Each component has a page that draws it in every value of every variant; a test fails when a component has none."
        }),
        ...foundations(h),
        Section(h, {
          id: "components",
          title: "Components",
          children: [
            Table(h, {
              caption: "Every component, by group",
              head: ["Component", "Group", "What it is for"],
              rows: Array.map(specs, (s) => ({
                key: s.slug,
                cells: [h.a.attrs({ href: `/design/${s.slug}` }).children(s.name), s.group, s.summary]
              }))
            })
          ]
        })
      ])
  )

/** Every design page: its path and file, and the page. */
export const designPages = (built: Built) => [
  { path: "/design", file: "design.html", page: OverviewPage(built) },
  ...Array.map(
    specs,
    (s) => ({ path: `/design/${s.slug}`, file: `design/${s.slug}.html`, page: ComponentPage(built, s) })
  )
]
