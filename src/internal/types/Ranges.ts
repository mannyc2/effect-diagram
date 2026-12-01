/**
 * The ranges a type's Schema checks a number to, each written once: the Schema checks it, the type's check says it,
 * and a drag slides within it. A module of its own, so a type's grammar, which reads its type and no Schema, loads
 * none for them.
 */

/** The share of the radius a pie's hole takes. */
export const RING = { minimum: 0, maximum: 0.9 } as const

/** How far from the middle a slice's share is written, as a share of the radius. */
export const LABEL_AT = { minimum: 0, maximum: 1 } as const

/** Where a quadrant's point is placed each way. */
export const UNIT = { minimum: 0, maximum: 1 } as const

/** Where a Wardley map's place is, each way, as a percentage. */
export const PERCENT = { minimum: 0, maximum: 100 } as const

/** The words' size a look may set, in pixels. */
export const SIZE = { minimum: 6, maximum: 48 } as const
