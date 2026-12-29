export type ParsedWire =
    | { kind: "empty" }
    | { kind: "placement"; cell: string }
    | { kind: "slide_partial_from"; tail: string }
    | { kind: "slide"; tail: string; newHead: string };

export function parseWire(m: string): ParsedWire {
    if (m.length === 0) {
        return { kind: "empty" };
    }
    const slide = /^([a-z]+\d+)-([a-z]+\d+)$/.exec(m);
    if (slide !== null) {
        return { kind: "slide", tail: slide[1]!, newHead: slide[2]! };
    }
    const partial = /^([a-z]+\d+)-$/.exec(m);
    if (partial !== null) {
        return { kind: "slide_partial_from", tail: partial[1]! };
    }
    const place = /^[a-z]+\d+$/.exec(m);
    if (place !== null) {
        return { kind: "placement", cell: m };
    }
    throw new Error(`Invalid Serpent move notation: ${m}`);
}