/**
 * 3B Dönüşüm Laboratuvarı — CPU rasterizer (Canvas 2D, WebGL bağımlılığı yok).
 * Gouraud: ışığı köşelerde hesapla ve RGB'yi üçgende enterpole et.
 * Phong: yüzey normalini/konumunu pikselde enterpole edip ışığı pikselde hesapla.
 * Flat: yüz başına tek bir renk/aydınlatma hesabı.
 */

export function parseHexColor(hex) {
  const value = hex.replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(value)) throw new Error("Geçersiz hex rengi");
  return [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16));
}

const clamp = (v, low = 0, high = 255) => Math.max(low, Math.min(high, v));
export function normalize3(v) {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

const LIGHT_POSITION = [2.0, 3.25, 5.0];

/** Blinn–Phong illumination: ambient + diffuse + specular. */
export function lightingAt({
  position,
  normal,
  cameraPosition,
  viewDirection,
  rgb,
  lightIntensity = 1,
  shininess = 48,
}) {
  const n = normalize3(normal);
  const lx = LIGHT_POSITION[0] - position[0];
  const ly = LIGHT_POSITION[1] - position[1];
  const lz = LIGHT_POSITION[2] - position[2];
  const d = Math.hypot(lx, ly, lz) || 1;
  const l0 = lx / d;
  const l1 = ly / d;
  const l2 = lz / d;
  const diffuse = Math.max(0, n[0] * l0 + n[1] * l1 + n[2] * l2);
  const attenuation = 1 / (1 + 0.012 * d * d);
  const v = viewDirection
    ? normalize3(viewDirection)
    : normalize3([
        cameraPosition[0] - position[0],
        cameraPosition[1] - position[1],
        cameraPosition[2] - position[2],
      ]);
  const h = normalize3([l0 + v[0], l1 + v[1], l2 + v[2]]);
  const specular =
    diffuse > 0
      ? Math.pow(
          Math.max(0, n[0] * h[0] + n[1] * h[1] + n[2] * h[2]),
          shininess,
        )
      : 0;
  const ambient = 0.23;
  const brightness = ambient + lightIntensity * attenuation * diffuse * 1.06;
  const highlight = lightIntensity * attenuation * specular * 190;
  return rgb.map((base) => clamp(base * brightness + highlight));
}

/**
 * Rasterize visible convex quadrilateral faces as 2 triangles each. Depth test
 * uses positive camera-space distance; nearest pixel wins. In perspective mode
 * attributes and depth are perspective-correct using 1/d interpolation.
 * @param {object} options
 * @returns {Uint8ClampedArray} RGBA buffer, transparent outside geometry.
 */
export function rasterizeTriangles({
  width,
  height,
  triangles,
  mode = "phong",
  cameraPosition,
  viewDirection = null,
  perspective = false,
  lightIntensity = 1,
  shininess = 48,
}) {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const pixels = new Uint8ClampedArray(w * h * 4);
  const zBuffer = new Float32Array(w * h).fill(Infinity);

  for (const tri of triangles) {
    const [a, b, c] = tri.screen;
    if (
      tri.screen.some(
        (v) => !Number.isFinite(v.x) || !Number.isFinite(v.y) || v.d <= 0.01,
      )
    )
      continue;
    const denominator = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
    if (Math.abs(denominator) < 1e-8) continue;
    const xMin = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
    const xMax = Math.min(w - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
    const yMin = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
    const yMax = Math.min(h - 1, Math.ceil(Math.max(a.y, b.y, c.y)));

    const colors =
      mode === "gouraud"
        ? tri.points.map((position, i) =>
            lightingAt({
              position,
              normal: tri.normals[i],
              cameraPosition,
              viewDirection,
              rgb: tri.rgb,
              lightIntensity,
              shininess,
            }),
          )
        : null;
    const center = tri.points[0].map(
      (_, i) => (tri.points[0][i] + tri.points[1][i] + tri.points[2][i]) / 3,
    );
    const flatColor =
      mode === "flat"
        ? lightingAt({
            position: tri.faceCenter || center,
            normal: tri.faceNormal,
            cameraPosition,
            viewDirection,
            rgb: tri.rgb,
            lightIntensity,
            shininess,
          })
        : null;

    for (let y = yMin; y <= yMax; y += 1) {
      for (let x = xMin; x <= xMax; x += 1) {
        const px = x + 0.5;
        const py = y + 0.5;
        let w0 =
          ((b.y - c.y) * (px - c.x) + (c.x - b.x) * (py - c.y)) / denominator;
        let w1 =
          ((c.y - a.y) * (px - c.x) + (a.x - c.x) * (py - c.y)) / denominator;
        let w2 = 1 - w0 - w1;
        if (w0 < -0.000001 || w1 < -0.000001 || w2 < -0.000001) continue;

        let depth;
        if (perspective) {
          const reciprocal = w0 / a.d + w1 / b.d + w2 / c.d;
          if (reciprocal <= 0) continue;
          depth = 1 / reciprocal;
          w0 = (w0 / a.d) * depth;
          w1 = (w1 / b.d) * depth;
          w2 = (w2 / c.d) * depth;
        } else {
          depth = w0 * a.d + w1 * b.d + w2 * c.d;
        }
        const idx = y * w + x;
        if (depth >= zBuffer[idx]) continue;
        zBuffer[idx] = depth;
        let color;
        if (mode === "flat") {
          color = flatColor;
        } else if (mode === "gouraud") {
          color = [0, 1, 2].map(
            (component) =>
              w0 * colors[0][component] +
              w1 * colors[1][component] +
              w2 * colors[2][component],
          );
        } else {
          const position = [0, 1, 2].map(
            (component) =>
              w0 * tri.points[0][component] +
              w1 * tri.points[1][component] +
              w2 * tri.points[2][component],
          );
          const normal = normalize3(
            [0, 1, 2].map(
              (component) =>
                w0 * tri.normals[0][component] +
                w1 * tri.normals[1][component] +
                w2 * tri.normals[2][component],
            ),
          );
          color = lightingAt({
            position,
            normal,
            cameraPosition,
            viewDirection,
            rgb: tri.rgb,
            lightIntensity,
            shininess,
          });
        }
        const offset = idx * 4;
        pixels[offset] = color[0];
        pixels[offset + 1] = color[1];
        pixels[offset + 2] = color[2];
        pixels[offset + 3] = 255;
      }
    }
  }
  return pixels;
}
