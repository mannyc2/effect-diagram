/**
 * One foundation on /design: a specimen drawn with the custom property itself (a colour in both schemes, a line of
 * type, a length, a corner, a shadow, a motion), its name, its value and what it is for. The specimen reads the
 * property, so it shows what the stylesheet holds, not a copy.
 */
import * as String from "effect/String"
import type { Html } from "effect/ui/html"
import { define } from "./Design.ts"

export const kinds = ["colour", "type", "space", "radius", "shadow", "motion"] as const
export type Kind = (typeof kinds)[number]

export interface TokenProps {
  readonly kind: Kind
  /** The custom property: `--paper`. */
  readonly name: string
  /** Its value, as the reader should see it. */
  readonly value: string
  /** What it is for, in a sentence. */
  readonly use: string
  /** A colour's value in each scheme, so the specimen shows both whichever the reader's is. */
  readonly light?: string
  readonly dark?: string
}

/** The custom properties a specimen reads, set on the token. */
const paint = ({ dark, kind, light, name }: TokenProps): string => {
  switch (kind) {
    case "colour":
      return `--token-light:${light ?? `var(${name})`};--token-dark:${dark ?? light ?? `var(${name})`}`
    case "type":
      return `--token-var:var(${name});--token-tracking:var(${String.replace(name, "--type-", "--tracking-")})`
    case "motion":
      return String.startsWith(name, "--ease-")
        ? `--token-duration:var(--duration-3);--token-ease:var(${name})`
        : `--token-duration:var(${name});--token-ease:var(--ease-out)`
    default:
      return `--token-var:var(${name})`
  }
}

export const Token = <M>(h: Html.H<M>, props: TokenProps) =>
  h.div.attrs({ class: "token", "data-kind": props.kind, style: paint(props) }).children(
    h.div.attrs({ class: "token-specimen" }).children(
      props.kind === "type"
        ? "Diagrams from text"
        : props.kind === "space"
        ? h.span.attrs({ class: "token-bar" })
        : props.kind === "motion"
        ? h.span.attrs({ class: "token-dot" })
        : null
    ),
    h.div.attrs({ class: "token-text" }).children(
      h.code.attrs({ class: "token-name" }).children(props.name),
      h.span.attrs({ class: "token-value" }).children(props.value),
      h.span.attrs({ class: "token-use" }).children(props.use)
    )
  )

/** Tokens of a kind, as a grid. */
export const Tokens = <M>(h: Html.H<M>, kind: Kind) => h.div.attrs({ class: "token-grid", "data-kind": kind })

const samples: Readonly<Record<Kind, TokenProps>> = {
  colour: {
    kind: "colour",
    name: "--ink",
    value: "#1d1b16, dark #f1ece0",
    use: "Words and lines.",
    light: "#1d1b16",
    dark: "#f1ece0"
  },
  type: {
    kind: "type",
    name: "--type-heading",
    value: "400 clamp(25px, 2.8vw, 32px)/1.14",
    use: "A section's heading."
  },
  space: { kind: "space", name: "--space-7", value: "32px", use: "Between the parts of a card." },
  radius: { kind: "radius", name: "--radius-xl", value: "22px", use: "Cards and plates." },
  shadow: { kind: "shadow", name: "--shadow-2", value: "Two layers", use: "A hovered card, a popover." },
  motion: { kind: "motion", name: "--duration-2", value: "200ms", use: "A card lifting, a segment sliding." }
}

export const spec = define<TokenProps>()({
  name: "Token",
  group: "The design page",
  summary: "One foundation, drawn with its custom property: a specimen, its name, value and use.",
  variants: { kind: kinds },
  props: {
    kind: { about: "What the property is, which sets how the specimen draws it." },
    name: { type: "string", about: "The custom property, which the specimen reads." },
    value: { type: "string", about: "Its value, as the reader should see it." },
    use: { type: "string", about: "What it is for, in a sentence." },
    light: { type: "string", about: "A colour's light value, so the specimen shows both schemes." },
    dark: { type: "string", about: "A colour's dark value." }
  },
  demo: (h, { kind }) => h.div.attrs({ class: "token-demo" }).children(Token(h, samples[kind]))
})
