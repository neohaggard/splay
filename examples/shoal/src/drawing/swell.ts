type Swell = {
  width: number;
  /** Height from the middle of the wave to its crest. */
  amplitude: number;
  wavelength: number;
  /** How far the pattern is shifted along, from 0 to 1 of a wavelength. */
  phase?: number;
  /** How far the water reaches below the middle of the wave. */
  depth: number;
};

/**
 * One band of water with a rolling top edge. Water particles move in circles, which makes a crest sharper than its
 * trough, so the edge is a trochoid and not a sine wave. The middle of the wave sits at y = amplitude.
 */
export function swellPath({ width, amplitude, wavelength, phase = 0, depth }: Swell) {
  const radius = wavelength / (2 * Math.PI);
  const sharpness = 0.55;
  const step = Math.PI / 2;

  const pointAt = (angle: number) => ({
    x: radius * (angle - sharpness * Math.sin(angle)) - phase * wavelength,
    y: amplitude - amplitude * Math.cos(angle),
    dx: radius * (1 - sharpness * Math.cos(angle)) * (step / 3),
    dy: amplitude * Math.sin(angle) * (step / 3),
  });

  const steps = Math.ceil((width / wavelength + 2) * 4);
  let from = pointAt(0);
  let path = `M${round(from.x)} ${amplitude + depth}V${round(from.y)}`;

  for (let i = 1; i <= steps; i++) {
    const to = pointAt(i * step);
    path += `C${round(from.x + from.dx)} ${round(from.y + from.dy)} ${round(to.x - to.dx)} ${round(to.y - to.dy)} ${round(to.x)} ${round(to.y)}`;
    from = to;
  }

  return `${path}V${amplitude + depth}Z`;
}

const round = (value: number) => Math.round(value * 100) / 100;
