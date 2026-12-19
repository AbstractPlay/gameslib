import type { playerid } from "../../src/games/morelli/types.js";

/** Fixed 7×7 outer setup for deterministic tests (diametric pairs). */
export const SETUP_7_ENCODED =
  "a1,a7,b1,b7,c1,c7,d1,d7,e1,e7,f1,f7,g1,g7;a4,b4,c4,d4,e4,f4,g4";

export function boardEntries(
  pairs: Array<[string, playerid]>,
): Map<string, playerid> {
  return new Map(pairs);
}