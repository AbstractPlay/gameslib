import type { ColourResolvable, PolymatrixHexCell } from "@abstractplay/renderer/build/schemas/schema";

/** Axial hex polymatrix cell triple until renderer pin exports `PolymatrixHex` on schema. */
export type PolymatrixHexCellTriple = [number, number, ColourResolvable | PolymatrixHexCell];

/** Flat axial `[q, r, desc]` list for renderer `polymatrixHex` / hex staging. */
export type PolymatrixHex = [PolymatrixHexCellTriple, ...PolymatrixHexCellTriple[]];