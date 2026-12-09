/**
 * The design system's contract, which /design presents. Every component in src/ui is a view function of `h` beside
 * a `spec` made here: its name (whose kebab case is the class prefix its stylesheet owns), its group, a sentence
 * about it, its variants, its props and the drawings /design makes of it. test/design.test.ts holds src/ui to the
 * contract: every module there is a component with a spec in the registry, and its CSS styles only its own classes,
 * with the tokens' values.
 *
 * A variant is a prop whose values are a finite set: string literals, or a boolean. A spec lists every value of
 * every variant (the type check refuses a list that leaves one out), and /design draws each value, so no component
 * can look a way /design does not show. A finite prop that is content rather than a look, such as the type of a
 * card's drawing, is named in `data` instead, and /design draws it once.
 */
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as String from "effect/String"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"

/** An `h` with no messages: what a page renders once on the server, and what /design draws with. */
export type H = Html.H<never>
export type Content = View.Content<never>

/** One piece of a component's content, as a prop holds it: an element, words, or nothing. */
export type Slot<M> = View.Content<M> | string | false | null | undefined

/** /design's sidebar groups, in order. */
export const groups = ["Primitives", "Components", "Layout", "The design page"] as const
export type Group = (typeof groups)[number]

type Finite<T> = [T] extends [boolean] ? T : T extends string ? (string extends T ? never : T) : never

/** The props whose values are a finite set: string literals or a boolean. */
export type Finites<P> = { [K in keyof P]-?: [Finite<NonNullable<P[K]>>] extends [never] ? never : K }[keyof P]

/** The variants: the finite props, less those named as data. */
type Axes<P, D> = Exclude<Finites<P>, D>

/** A choice of one value for each variant: what /design draws a component with. */
export type Choice<P, D = never> = { readonly [K in Axes<P, D>]: NonNullable<P[K]> }

type Lists<P, D> = { readonly [K in Axes<P, D>]: ReadonlyArray<NonNullable<P[K]>> }

/** The values a spec's lists leave out, by variant: `never` when none is. */
type Left<P, D, V extends Lists<P, D>> = { [K in Axes<P, D>]: Exclude<NonNullable<P[K]>, V[K][number]> }[Axes<P, D>]

/** A prop as /design's table lists it. A variant's type is its values, so it may leave `type` out. */
export interface Prop {
  readonly type?: string
  readonly default?: string
  readonly about: string
}

type Props<P, D> = {
  readonly [K in keyof Required<P>]: K extends Axes<P, D> ? Prop : Prop & { readonly type: string }
}

/**
 * A drawing of a component that its variants alone do not show: a state, a composition, a real use. `id` is unique
 * on the page, for what needs one: a heading's id, a radio group's name.
 */
export interface Example {
  readonly title: string
  readonly about?: string
  readonly view: (h: H, id: string) => Content
}

/**
 * How /design sets a drawing: in the middle of its box (`center`), across it (`stretch`), or many to a row in small
 * boxes (`compact`, for an icon). A spec with a `frame` is drawn as a page of its own instead, for what holds a
 * page's landmarks (its `main`, its bars), which one page may hold once.
 */
export type Stage = "center" | "stretch" | "compact"

interface Input<P, D, V extends Lists<P, D>> {
  readonly name: string
  readonly group: Group
  /** One sentence: what it is for. */
  readonly summary: string
  readonly variants: V
  /** Finite props that are content rather than a look: drawn once, in the demo's choice. */
  readonly data?: ReadonlyArray<D>
  readonly props: Props<P, D>
  /**
   * The component drawn for one choice of every variant. /design draws every value of each variant in turn; `id` is
   * unique on the page, for what needs one.
   */
  readonly demo: (h: H, choice: Choice<P, D>, id: string) => Content
  readonly examples?: ReadonlyArray<Example>
  readonly stage?: Stage
  /** Drawn as a page of its own, in a frame this many pixels tall. */
  readonly frame?: number
}

/** A component's spec, as the registry holds it. */
export interface Spec {
  readonly name: string
  /** The kebab case of its name: its page, /design/<slug>, and the class prefix its CSS owns. */
  readonly slug: string
  readonly group: Group
  readonly summary: string
  readonly variants: ReadonlyArray<{ readonly prop: string; readonly values: ReadonlyArray<string | boolean> }>
  readonly props: ReadonlyArray<Prop & { readonly name: string; readonly type: string }>
  readonly demo: (h: H, choice: Readonly<Record<string, string | boolean>>, id: string) => Content
  readonly examples: ReadonlyArray<Example>
  readonly stage: Stage
  readonly frame?: number
}

/** `ExampleCard` as `example-card`. */
export const kebab = (name: string): string => String.toLowerCase(String.replace(name, /(?<=[a-z0-9])(?=[A-Z])/g, "-"))

const typeOf = (values: ReadonlyArray<string | boolean>): string =>
  Array.every(values, (v) => typeof v === "boolean")
    ? "boolean"
    : Array.join(Array.map(values, (v) => `"${globalThis.String(v)}"`), " | ")

/**
 * A spec for a component with props `P`: `define<ButtonProps>()({ ... })`. The second call infers the variants'
 * lists, so the type check can name a value they leave out (as the `missing` property it then asks for).
 */
export const define = <P>() =>
<const V extends Lists<P, D>, const D extends Finites<P> = never>(
  input: Input<P, D, V> & ([Left<P, D, V>] extends [never] ? unknown : { readonly missing: Left<P, D, V> })
): Spec => {
  // The registry holds every spec alike: the lists are string literals and booleans, the props their docs.
  // oxlint-disable-next-line typescript/consistent-type-assertions -- Lists<P, D> holds only finite props' values
  const lists = input.variants as unknown as Readonly<Record<string, ReadonlyArray<string | boolean>>>
  const variants = Array.map(Record.toEntries(lists), ([prop, values]) => ({ prop, values }))
  const docs: Readonly<Record<string, Prop>> = input.props
  return {
    name: input.name,
    slug: kebab(input.name),
    group: input.group,
    summary: input.summary,
    variants,
    props: Array.map(Record.toEntries(docs), ([name, doc]) => ({
      ...doc,
      name,
      type: doc.type ?? typeOf(lists[name] ?? [])
    })),
    // oxlint-disable-next-line typescript/consistent-type-assertions -- /design passes a value from each list above
    demo: (h, choice, id) => input.demo(h, choice as unknown as Choice<P, D>, id),
    examples: input.examples ?? [],
    stage: input.stage ?? "center",
    ...(input.frame === undefined ? {} : { frame: input.frame })
  }
}

/** The choice /design draws a component in when it shows something other than a variant: each variant's first. */
export const firsts = (spec: Spec): Readonly<Record<string, string | boolean>> =>
  Record.fromEntries(Array.map(spec.variants, (v) => [v.prop, v.values[0] ?? ""]))
