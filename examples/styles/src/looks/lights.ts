/** A surface said once for each way it can stand to the light. */
import type * as Scene from "effect-diagram/Scene"

export type Light = "lit" | "plain" | "shade"

/** A surface from what a style lays on it in a light. */
export const lights = (coats: (light: Light) => Scene.Coats): Scene.Surface => ({
  lit: coats("lit"),
  plain: coats("plain"),
  shade: coats("shade")
})
