/**
 * What a picture's description says to a reader, through the entries a page imports: the elements a still board
 * writes for a screen reader, a block each, and the plain words an SVG's `<desc>` says, as the SVG reader reads them
 * back. What a test of a type's words is written with.
 */
import { Result } from "effect"
import { type Mark, Svg } from "effect-diagram"
import { Board } from "effect-diagram/board"
import { SvgReader } from "effect-diagram/formats"

/** A picture of no marks that says the text. */
const saying = (text: string): Mark.Picture => ({ title: "", width: 0, height: 0, marks: [], description: text })

/** The elements a still board writes for a screen reader of a picture that says the text, a block each. */
export const blocksOf = (text: string): ReadonlyArray<Board.Child> => {
  const figure = Board.stillElements(Board.init({ id: "said" }), { type: { draw: () => saying(text) }, state: undefined })
  const said = figure.children.find((child): child is Board.Element => typeof child !== "string" && !Board.isOwn(child) && child.attrs["class"] === "ed-said")
  return said?.children ?? []
}

/** The plain words an SVG's `<desc>` says of a picture that says the text, read back. */
export const descOf = (text: string): string => Result.getOrThrow(SvgReader.read(Svg.render(saying(text), { theme: "none" }))).description ?? ""
