// The 24 axis-aligned rotations are stored as one byte. The byte minus one is
// 6 * (axis of the X column) + (axis of the Y column), where axes run
// +X +Y +Z -X -Y -Z. The Z column is their cross product.
const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]];

/** Returns the row-major 3x3 matrix for a rotation id, or null when the id is not one of the 24. */
export function basicRotation(id) {
  const n = id - 1;
  const x = AXES[Math.floor(n / 6)];
  const y = AXES[n % 6];
  if (n < 0 || !x || !y || x[0] * y[0] + x[1] * y[1] + x[2] * y[2] !== 0) return null;
  const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]].map((v) => v + 0);
}
