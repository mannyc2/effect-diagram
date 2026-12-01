import type { View } from "@effect/ui"
import { Option, Predicate } from "effect"
import { Board, type Event } from "effect-diagram/board"

// The board's elements as Effect UI's view: what the core describes (`Board.elements`, `Board.planeElements`, and a
// mark's tree from `Paint.html`), written as Effect UI writes an element, and nothing added. What each element is and
// what each sends are the core's.

/** What a view writes an element with: any `h`, since an element is built by its tag (`h.el`), SVG's as HTML's. */
export type Helper<Msg> = View.HelperBase<Msg, unknown>

/** A child of an element as Effect UI takes one: words, a node, or a builder. */
export type Child<Msg> = View.Input<Msg, never>

/** An element as a builder that takes children. */
export type Built<Msg> = View.ContainerBuilder<Msg>

/** An element's style as CSS text, each property by the name CSS reads it by. */
const cssText = (style: Readonly<Record<string, string>>): string =>
  Object.entries(style)
    .map(([name, value]) => `${name}: ${value}`)
    .join("; ")

// NOTE: Effect UI's elements hear no `pointermove`: an element built by its tag (`h.el`) hears any event by its name,
// with no payload but a few events' own, and `mousemove`'s is none. A `mousemove` is a mouse's, so it's the core's
// `Hovered` for "mouse", heard on every move: a mouse still over a part the board stopped hovering, as a drop leaves
// one, hovers it again at its next move. The other way was `mouseenter`, which hovers it again only once the mouse
// has left and come back.
const MOVED = "mousemove"

/** What a key's payload says, as Effect UI gives a `keydown`'s (`Html.KeyPayload`): the key and its modifiers. */
type KeyPressed = Readonly<{ key: string; alt: boolean; ctrl: boolean; meta: boolean; shift: boolean }>

// `h.el`'s payloads are untyped, so a key's is checked as it comes. By a guard, not a Schema: a page that draws only
// planes, as the casebook's figures are drawn from a file of their own beside the page's script, would carry all of
// Schema for these five fields, 22 KB at gzip -9.
const keyOf = Option.liftPredicate((payload: unknown): payload is KeyPressed =>
  Predicate.hasProperty(payload, "key") && Predicate.isString(payload.key) &&
  (["alt", "ctrl", "meta", "shift"] as const).every((name) => Predicate.hasProperty(payload, name) && Predicate.isBoolean(payload[name]))
)

/**
 * An element as Effect UI's view: its tag through `h.el`, which the DOM host makes in SVG's namespace for SVG's tags,
 * its attributes as themselves, its style as CSS text, its markup as its `innerHTML`, its key, and each handler at
 * the DOM event that sends its core event, as the Message `send` makes of it, and no click where it makes none. A
 * key's handler cancels the browser's own use of a key the board takes, and leaves it every other. What the page
 * drew is put where it is. `keyed` is what the page adds to each element the description keys, by its key, such as
 * a mark's by the mark's id.
 */
export const element = <Msg, C extends Child<Msg> = never>(
  value: Board.Element<C>,
  h: Helper<Msg>,
  send?: ((event: Event) => Msg | undefined) | undefined,
  keyed?: ((key: string) => Readonly<Record<string, string>>) | undefined
): Built<Msg> => {
  let built = h.el(value.tag)
  if (value.key !== undefined) built = built.key(value.key)
  const extra = keyed === undefined || value.key === undefined ? {} : keyed(value.key)
  const style = value.style === undefined ? {} : { style: cssText(value.style) }
  built = built.attrs({ ...value.attrs, ...style, ...extra })
  if (value.html !== undefined) built = built.prop("innerHTML", value.html)
  const on = value.on
  if (on !== undefined && send !== undefined) {
    const click = on.Pressed ?? on.PressedGround
    const pressed = click === undefined ? undefined : send(click)
    if (pressed !== undefined) built = built.on("click", pressed)
    const sent = (event: Event | undefined): Msg | undefined => (event === undefined ? undefined : send(event))
    const { Key: key, Hovered: hovered } = on
    if (key !== undefined) {
      built = built.on(
        "keydown",
        (payload) =>
          Option.match(keyOf(payload), {
            onNone: () => undefined,
            onSome: ({ key: name, alt, ctrl, meta, shift }) => sent(key(name, { altKey: alt, ctrlKey: ctrl, metaKey: meta, shiftKey: shift }))
          }),
        { preventDefault: true }
      )
    }
    if (hovered !== undefined) built = built.on(MOVED, () => sent(hovered("mouse", true))).on("mouseleave", () => sent(hovered("mouse", false)))
  }
  return built.children(...value.children.map((child): Child<Msg> => (typeof child === "string" ? child : Board.isOwn(child) ? child.own : element(child, h, send, keyed))))
}
