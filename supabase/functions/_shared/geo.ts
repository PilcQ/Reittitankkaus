import type { Position } from "./types.ts";

const M_PER_DEG = 111_320;

/** Paikallinen metritaso. Riittää muutaman sadan metrin tarkkuuksiin. */
function toXY([lon, lat]: Position, lat0: number): [number, number] {
  return [lon * M_PER_DEG * Math.cos((lat0 * Math.PI) / 180), lat * M_PER_DEG];
}

export function distanceM(a: Position, b: Position): number {
  const lat0 = (a[1] + b[1]) / 2;
  const [ax, ay] = toXY(a, lat0);
  const [bx, by] = toXY(b, lat0);
  return Math.hypot(ax - bx, ay - by);
}

function distanceToSegmentM(p: Position, a: Position, b: Position): number {
  const lat0 = p[1];
  const [px, py] = toXY(p, lat0);
  const [ax, ay] = toXY(a, lat0);
  const [bx, by] = toXY(b, lat0);
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Douglas–Peucker. Yksinkertaistettu viiva on enintään toleranceM metrin päässä alkuperäisestä. */
export function simplifyLine(line: Position[], toleranceM: number): Position[] {
  if (line.length <= 2) return line;
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const stack: [number, number][] = [[0, line.length - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop()!;
    let maxDistance = toleranceM;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const d = distanceToSegmentM(line[i], line[first], line[last]);
      if (d > maxDistance) {
        maxDistance = d;
        index = i;
      }
    }
    if (index !== -1) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return line.filter((_, i) => keep[i] === 1);
}

/** Jakaa viivan peräkkäisiin osiin, joiden pituus on enintään maxLengthM. */
export function splitLine(line: Position[], maxLengthM: number): Position[][] {
  const parts: Position[][] = [];
  let current: Position[] = [line[0]];
  let length = 0;
  for (let i = 1; i < line.length; i++) {
    let from = line[i - 1];
    const to = line[i];
    let rest = distanceM(from, to);
    while (length + rest > maxLengthM) {
      const t = (maxLengthM - length) / rest;
      const cut: Position = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
      current.push(cut);
      parts.push(current);
      current = [cut];
      length = 0;
      from = cut;
      rest = distanceM(from, to);
    }
    if (rest > 0) {
      current.push(to);
      length += rest;
    }
  }
  if (current.length > 1) parts.push(current);
  return parts;
}

/** Pisteen lyhin etäisyys viivaan metreinä. */
export function distanceToLineM(point: Position, line: Position[]): number {
  let min = Infinity;
  for (let i = 1; i < line.length; i++) {
    min = Math.min(min, distanceToSegmentM(point, line[i - 1], line[i]));
  }
  return min;
}
