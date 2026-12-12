import type { Colourfuncs } from "@abstractplay/renderer/build/schemas/schema";

export const PUNCT_CENTER_ZONE_HIGHLIGHT_DEFAULT = "#d4d4d4";

/** Inner hexhex-3 central zone — light grey tint only (outer ring stays default board). */
export const PUNCT_CENTER_ZONE_FILL: Colourfuncs = {
    func: "custom",
    default: PUNCT_CENTER_ZONE_HIGHLIGHT_DEFAULT,
    palette: 4,
};