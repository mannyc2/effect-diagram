/** Words a type's `describe` says with, as the catalog's own do. */

/**
 * A count and the word for what it counts, the one for 1 and the other for any other number, both given as ICU plural
 * messages give them, so no plural is made from its singular: `counted(1, "section", "sections")` is "1 section",
 * `counted(0, "category", "categories")` "0 categories".
 */
export const counted = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`
