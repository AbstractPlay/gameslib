export const STACK6_UID = "stack6";

const ALLOWED = new Set([STACK6_UID]);

export function stack6FromVariants(variants: string[]): boolean {
    return variants.includes(STACK6_UID);
}

export function assertValidVariants(variants: string[]): void {
    for (const v of variants) {
        if (!ALLOWED.has(v)) {
            throw new Error(`Unknown LYNGK variant: ${v}`);
        }
    }
}