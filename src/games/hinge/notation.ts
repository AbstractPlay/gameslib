export type ParsedWire =
    | { kind: "empty" }
    | { kind: "placement"; cell: string }
    | { kind: "swipe_partial_from"; from: string }
    | { kind: "swipe_partial"; from: string; to: string }
    | { kind: "swipe"; from: string; to: string; xCell: string };

export function parseWire(m: string): ParsedWire {
    if (m.length === 0) {
        return { kind: "empty" };
    }
    const swipeFull = /^([a-z]+\d+)-([a-z]+\d+)\(x([a-z]+\d+)\)$/.exec(m);
    if (swipeFull !== null) {
        return {
            kind: "swipe",
            from: swipeFull[1]!,
            to: swipeFull[2]!,
            xCell: swipeFull[3]!,
        };
    }
    const swipeBare = /^([a-z]+\d+)-([a-z]+\d+)$/.exec(m);
    if (swipeBare !== null) {
        return { kind: "swipe_partial", from: swipeBare[1]!, to: swipeBare[2]! };
    }
    const fromOnly = /^([a-z]+\d+)-$/.exec(m);
    if (fromOnly !== null) {
        return { kind: "swipe_partial_from", from: fromOnly[1]! };
    }
  const place = /^[a-z]+\d+$/.exec(m);
    if (place !== null) {
        return { kind: "placement", cell: m };
    }
    throw new Error(`Invalid Hinge move notation: ${m}`);
}

export function canonicalCommittedSwipe(from: string, to: string, flipRep: string): string {
    return `${from}-${to}(x${flipRep})`;
}