/** `a·(1 − t) + b·t`: exact at both ends, so `lerp(a, b, 1) === b` for every finite pair. */
export const lerp = (a: number, b: number, t: number): number => a * (1 - t) + b * t
