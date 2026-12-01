/**
 * Which verb a page's moment calls for, as a table: a big button is pressed, a small link poked, a field typed into, a
 * scroll pulled, a load waited out, a drag carried, a page that said yes or no reacted to. It takes plain data shaped
 * as the page's side gives it (a layout of places, the contacts a score asks for, what the page sent back, the
 * passages from one page to the next) and imports nothing, neither this library nor the browser's, so either side can
 * run it.
 *
 * @since 0.1.0
 */

/**
 * A verb, by name, as `Verbs.Verb` names it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Verb = "arrive" | "travel" | "wait" | "read" | "poke" | "press" | "type" | "grab" | "pull" | "push" | "carry" | "reach" | "react" | "leave"

/**
 * A box, in CSS pixels.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Box = Readonly<{ x: number; y: number; width: number; height: number }>

/**
 * A point, in CSS pixels.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Point = Readonly<{ x: number; y: number }>

/**
 * A place of a page: its id, its accessible role and name, its tag, its box in the viewport and in the document, and
 * its words' lines where it has any.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Place = Readonly<{ id: string; role: string; name: string; tag: string; box: Box; page: Box; words?: ReadonlyArray<Readonly<{ text: string; box: Box }>> | undefined }>

/**
 * A page laid out: the document's size, the viewport's, how far it is scrolled, the device's scale, and its places.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Layout = Readonly<{
  document: Readonly<{ width: number; height: number }>
  viewport: Readonly<{ width: number; height: number }>
  scroll: Point
  scale: number
  places: ReadonlyArray<Place>
}>

/**
 * A contact a score asks the page for, in milliseconds: at a point or a place.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Contact = Readonly<{ t: number; kind: "press" | "double" | "hover" | "type" | "go"; at: Point | Readonly<{ place: string }>; label: string }>

/**
 * What the page did with a contact: whether it went through, and why not.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Sent = Readonly<{ t: number; label: string; ok: boolean; reason?: string | undefined; point: Point; box?: Box | undefined; document: Readonly<{ width: number; height: number }> }>

/**
 * A page left, and the next arrived once it has loaded.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Passage = Readonly<{ t: number; left: string; arrived?: Readonly<{ document: Readonly<{ width: number; height: number }>; url: string; loadedAfter: number; layout: Layout }> | undefined }>

/**
 * A moment of a page to act on: a contact on a layout; what the page sent back; a passage; a scroll of the document
 * by pixels, down when positive; a drag of a place to a point or another place; or some text to read on a place.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Moment =
  | Readonly<{ _tag: "Contact"; contact: Contact; layout: Layout }>
  | Readonly<{ _tag: "Sent"; sent: Sent; layout?: Layout | undefined }>
  | Readonly<{ _tag: "Passage"; passage: Passage }>
  | Readonly<{ _tag: "Scroll"; by: number }>
  | Readonly<{ _tag: "Drag"; from: string; to: Point | Readonly<{ place: string }>; layout: Layout }>
  | Readonly<{ _tag: "Read"; place: string; layout: Layout }>

/**
 * A choice: the verb, the place it acts on if any, and the rule that chose it, by its name in `RULES`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Choice = Readonly<{ verb: Verb; place?: string | undefined; rule: string }>

/**
 * The rules, in the order they are tried, as data: a name, what it asks of a moment, and the verb it gives.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const RULES: ReadonlyArray<Readonly<{ name: string; when: string; verb: Verb }>> = [
  { name: "hover", when: "a hover", verb: "read" },
  { name: "go", when: "a go, to another page", verb: "leave" },
  { name: "slider", when: "a press on a slider or a scrollbar", verb: "grab" },
  { name: "field", when: "a contact of kind type, or any contact on an input, a textarea, or a textbox, searchbox, combobox or spinbutton", verb: "type" },
  { name: "big", when: "a press or double press on a button, tab or link at least 96 by 32 px", verb: "press" },
  { name: "small", when: "a press or double press on anything smaller, or a point that is on no place", verb: "poke" },
  { name: "loading", when: "a passage not yet arrived", verb: "wait" },
  { name: "arrived", when: "a passage arrived", verb: "arrive" },
  { name: "scroll", when: "a scroll", verb: "pull" },
  { name: "drag", when: "a drag", verb: "carry" },
  { name: "read", when: "text to read", verb: "read" },
  { name: "yes", when: "the page sent ok", verb: "react" },
  { name: "no", when: "the page sent not ok", verb: "react" }
]

/** How big a button must be, in CSS pixels, to be pressed rather than poked. */
const BIG = { width: 96, height: 32 }

const FIELDS = new Set(["textbox", "searchbox", "combobox", "spinbutton"])
const FIELD_TAGS = new Set(["input", "textarea", "select"])

const inside = (box: Box, point: Point): boolean => point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height

/** The place a contact is on: the one it names, or the smallest whose box holds its point. */
const placeOf = (layout: Layout, at: Contact["at"]): Place | undefined => {
  if ("place" in at) return layout.places.find((place) => place.id === at.place)
  const holding = layout.places.filter((place) => inside(place.box, at))
  return holding.reduce<Place | undefined>((small, place) => (small === undefined || place.box.width * place.box.height < small.box.width * small.box.height ? place : small), undefined)
}

const isField = (place: Place): boolean => FIELDS.has(place.role) || FIELD_TAGS.has(place.tag.toLowerCase())

const chooseContact = (contact: Contact, layout: Layout): Choice => {
  const place = placeOf(layout, contact.at)
  const id = place?.id
  if (contact.kind === "hover") return { verb: "read", place: id, rule: "hover" }
  if (contact.kind === "go") return { verb: "leave", place: id, rule: "go" }
  if (contact.kind !== "type" && place !== undefined && (place.role === "slider" || place.role === "scrollbar")) return { verb: "grab", place: id, rule: "slider" }
  if (contact.kind === "type" || (place !== undefined && isField(place))) return { verb: "type", place: id, rule: "field" }
  if (place !== undefined && place.box.width >= BIG.width && place.box.height >= BIG.height) return { verb: "press", place: id, rule: "big" }
  return { verb: "poke", place: id, rule: "small" }
}

/**
 * The verb for a moment of a page, and the rule that chose it.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const choose = (moment: Moment): Choice => {
  switch (moment._tag) {
    case "Contact":
      return chooseContact(moment.contact, moment.layout)
    case "Sent":
      return moment.sent.ok ? { verb: "react", rule: "yes" } : { verb: "react", rule: "no", place: moment.layout === undefined ? undefined : placeOf(moment.layout, moment.sent.point)?.id }
    case "Passage":
      return moment.passage.arrived === undefined ? { verb: "wait", rule: "loading" } : { verb: "arrive", rule: "arrived" }
    case "Scroll":
      return { verb: "pull", rule: "scroll" }
    case "Drag":
      return { verb: "carry", place: moment.from, rule: "drag" }
    case "Read":
      return { verb: "read", place: moment.place, rule: "read" }
  }
}
