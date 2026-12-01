/**
 * Airmail, a style added as a third party adds one: a file of its own that gives a `Style`, listed in
 * `styles/index.ts`. It is the envelope an airmail letter went in, white paper edged in red and blue, drawn by the
 * same pieces as the six over the same marks, so it blends with each of them and the whole cast draws in it.
 *
 * @since 0.1.0
 */
import type * as Style from "../Style.ts"

/**
 * Airmail: a white box with a red side and a blue top, navy lines, and a pale blue airmail label.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const Airmail: Style.Style = {
  name: "airmail",
  label: "Airmail",
  about: "An airmail envelope: white paper edged in red and blue, addressed in navy.",
  ground: "#e9eff8",
  line: "#1b2c66",
  width: 2.2,
  front: "#fdfdfb",
  side: "#d33a2f",
  top: "#2d5bb0",
  eye: "#ffffff",
  ink: "#1b2c66",
  glint: "#ffffff",
  mouth: "#d33a2f",
  hand: "#ffffff",
  paper: "#dbe6f7",
  tape: "rgba(45, 91, 176, 0.35)",
  stamp: "#d33a2f",
  shadow: "#1b2c66"
}
