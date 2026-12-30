/**
 * What the scenes are cast with. A shape says what each surface is made of, never a colour, and names the points a scene
 * may count on; a scene asks for a `Carrier`, so whatever has a `load` can carry.
 */
import * as Shape from "effect-diagram/Shape"
import * as Context from "effect/Context"
import { box, disc, line, poly } from "./forms.ts"

/** What carries: any shape that says where its load sits. */
export class Carrier extends /*#__PURE__*/ Context.Service<Carrier, Shape.Shape<"load">>()("styles/Carrier") {}

export const truck = /*#__PURE__*/ (() =>
  Shape.make({
    name: "truck",
    box: { width: 292, height: 160 },
    anchors: { load: [100, 122] },
    draw: (brush) => {
      const top = brush.part("top")
      top.body("cargo", box(6, 12, 184, 124, 7), "wall")
      top.body("roofline", box(6, 12, 184, 13, 6), "wall", "lit")
      top.body("inside", box(28, 38, 144, 84, 3), "rubber")
      top.body("stripe", box(6, 126, 184, 8), "accent")
      top.body("cab", "M190 46H232Q242 46 247 56L264 90Q281 93 284 108V136H190Z", "metal")
      top.body("window", "M202 58H229Q235 58 238 64L250 90H202Z", "glass", "lit")
      top.line("door", line([198, 98], [198, 132]), { weight: "fine", of: "wall" })
      top.line("handle", line([206, 102], [218, 102]), { of: "wall" })
      top.body("lamp", box(274, 106, 10, 13, 3), "tape", "lit")
      top.body("bumper", box(262, 130, 28, 10, 4), "rubber")
      top.body("sill", box(6, 134, 200, 7), "rubber")
      const wheel = (name: string, x: number) => {
        brush.body(`${name}-arch`, `M${x - 29} 138A29 29 0 0 1 ${x + 29} 138Z`, "rubber", "shade")
        const own = brush.part(name)
        own.body("tyre", disc(x, 137, 23), "rubber")
        own.body("rim", disc(x, 137, 11.5), "wall", "lit")
        own.line("spokes", `${line([x - 9, 137], [x + 9, 137])}${line([x, 128], [x, 146])}`, { weight: "fine" })
      }
      wheel("rear", 58)
      wheel("front", 236)
    }
  }))()

export const mule = /*#__PURE__*/ (() =>
  Shape.make({
    name: "mule",
    box: { width: 236, height: 190 },
    anchors: { load: [96, 106] },
    draw: (brush) => {
      const leg = (name: string, x: number, light: Shape.Light) => {
        const own = brush.part(name)
        const knee = x < 100 ? -3 : 2
        own.body(
          "leg",
          `M${x - 13} 100Q${x - 10} 128 ${x - 7 + knee} 146L${x - 6} 180H${x + 7}L${x + 6 + knee} 146Q${x + 13} 126 ${
            x + 14
          } 100Z`,
          "hide",
          light
        )
        own.body("hoof", poly([x - 7, 177], [x + 8, 177], [x + 11, 190], [x - 9, 190]), "rubber")
      }
      leg("far-hind", 60, "shade")
      leg("far-fore", 146, "shade")
      const tail = brush.part("tail")
      tail.line("tail", "M33 72Q14 84 17 122", { weight: "bold", of: "hide" })
      tail.body("tuft", "M13 116Q9 138 17 148Q26 136 22 116Z", "rubber")
      leg("near-hind", 48, "plain")
      leg("near-fore", 134, "plain")
      const head = brush.part("head")
      head.body("far-ear", "M178 32Q176 6 187 0Q196 14 190 36Z", "hide", "shade")
      head.body("neck", "M122 74Q148 60 168 26L196 44Q178 78 156 108Q136 112 122 98Z", "hide")
      head.body("mane", "M124 72Q146 58 166 24Q170 20 174 26Q160 60 134 78Z", "rubber")
      head.body("face", "M168 26Q184 18 198 32L224 66Q232 78 222 85Q212 90 202 82L176 60Q160 44 168 26Z", "hide")
      head.body("nose", "M212 66L225 67Q232 78 222 85Q213 89 205 84Z", "tape")
      head.body("near-ear", "M168 32Q158 8 167 -2Q181 8 183 30Z", "hide", "lit")
      head.line("eye", disc(193, 46, 1.8), { weight: "bold" })
      head.line("rein", "M206 78Q196 62 210 58M203 72Q160 92 132 82", { weight: "fine" })
      brush.body(
        "barrel",
        "M34 72Q52 58 96 64Q136 58 150 72Q162 92 150 112Q134 126 98 122Q60 128 44 114Q24 98 34 72Z",
        "hide"
      )
      brush.body("blanket", "M62 63Q96 68 132 62L138 106Q98 114 56 106Z", "accent")
      brush.line("fringe", "M57 100Q98 108 137 100", { of: "tape" })
      brush.line("girth", "M92 108V122", { weight: "bold" })
    }
  }))()

/** A small parcel, tied both ways, with a label. */
export const parcel = /*#__PURE__*/ (() =>
  Shape.make({
    name: "parcel",
    box: { width: 56, height: 44 },
    anchors: { label: [38, 31] },
    draw: (brush) => {
      brush.body("front", box(0, 8, 56, 36), "kraft")
      brush.body("top", poly([0, 8], [8, 0], [48, 0], [56, 8]), "kraft", "lit")
      brush.body("tape", box(22, 8, 10, 36), "tape")
      brush.body("tape-top", poly([22, 8], [24, 0], [32, 0], [32, 8]), "tape", "lit")
      brush.body("label", box(35, 24, 16, 13), "paper")
      brush.line("address", "M38 29H48M38 33H45", { weight: "fine" })
    }
  }))()
