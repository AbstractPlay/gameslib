export interface ParsedMorelliMove {
  from: string;
  to: string;
  converts: string[];
  enthroned: boolean;
  terminal: boolean;
}

const FULL =
  /^([a-z]+\d+)-([a-z]+\d+)(?:\s+x([a-z0-9,\s]+))?(\*)?(\/\/)?$/;

export function parseMove(m: string): ParsedMorelliMove | undefined {
  const s = m.toLowerCase().replace(/\s+/g, " ").trim();
  const match = FULL.exec(s);
  if (match === null) {
    const partial = /^([a-z]+\d+)-$/.exec(s.replace(/\s/g, ""));
    if (partial !== null) {
      return undefined;
    }
    const basic = /^([a-z]+\d+)-([a-z]+\d+)$/.exec(s.replace(/\s/g, ""));
    if (basic !== null) {
      return { from: basic[1]!, to: basic[2]!, converts: [], enthroned: false, terminal: false };
    }
    return undefined;
  }
  const converts = parseCaptureList(match[3]);
  return {
    from: match[1]!,
    to: match[2]!,
    converts,
    enthroned: match[4] === "*",
    terminal: match[5] === "//",
  };
}

function parseCaptureList(raw: string | undefined): string[] {
  if (raw === undefined || raw.length === 0) {
    return [];
  }
  const parts = raw.split(",").map((c) => c.trim()).filter((c) => c.length > 0);
  if (parts.length === 1 && !raw.includes(",") && /^[a-z]+\d+[a-z]+\d+/.test(parts[0]!)) {
    return splitGlued(parts[0]!);
  }
  return parts;
}

function splitGlued(s: string): string[] {
  const out: string[] = [];
  const re = /[a-z]+\d+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    out.push(m[0]);
  }
  return out;
}

export interface MoveEffects {
  converts: string[];
  enthroned: boolean;
  terminal: boolean;
}

export function formatMove(from: string, to: string, effects: MoveEffects): string {
  let s = `${from}-${to}`;
  if (effects.converts.length > 0) {
    s += ` x${effects.converts.join(",")}`;
  }
  if (effects.enthroned) {
    s += "*";
  }
  if (effects.terminal) {
    s += "//";
  }
  return s;
}

export function parsePlayMove(m: string): { from: string; to: string } | undefined {
  const p = parseMove(m.replace(/\s/g, ""));
  if (p === undefined) {
    const pm = /^([a-z]+\d+)-([a-z]+\d+)/.exec(m.toLowerCase().replace(/\s/g, ""));
    if (pm !== null) {
      return { from: pm[1]!, to: pm[2]! };
    }
    return undefined;
  }
  return { from: p.from, to: p.to };
}