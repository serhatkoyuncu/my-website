import { template } from "./template.js";
import { initCubeTransform } from "./engine.js";

let instanceCounter = 0;

const getConfig = (block) => {
  const config = new Map();
  [...block.children].forEach((row) => {
    const cols = [...row.children];
    if (cols.length < 2) return;
    const key = cols[0].textContent.trim().toLowerCase();
    const value = cols[1].textContent.trim();
    if (key) config.set(key, value);
  });
  return config;
};

/**
 * AEM Edge Delivery Services block entry point.
 * Kullanıcının template.js dosyası değiştirilmeden kullanılır.
 * Başlangıç her zaman ortografik; Shading: Flat / Gouraud / Phong.
 */
export default function decorate(block) {
  if (block.dataset.cubeInitialized === "true") return;

  const config = getConfig(block);
  const prefix = `aem-cube-${++instanceCounter}`;
  const html = template
    .replace(
      /\b(id|for|aria-labelledby)="([^"]+)"/g,
      (_, attr, value) =>
        `${attr}="${value
          .split(" ")
          .map((id) => `${prefix}-${id}`)
          .join(" ")}"`,
    )
    .replace(
      /\bname="(mirror-axis|shear-axis)"/g,
      (_, name) => `name="${prefix}-${name}"`,
    );

  block.innerHTML = html;
  block.setAttribute(
    "aria-label",
    config.get("başlık") || "3B Dönüşüm Laboratuvarı",
  );

  // template.js dosyasında olmayan elemanlara erişmek başlangıcı durdurmamalı.
  const setOptionalText = (selector, text) => {
    const el = block.querySelector(selector);
    if (el && text) el.textContent = text;
  };
  setOptionalText(".brand-text strong", config.get("başlık"));
  setOptionalText(".panel-intro p", config.get("açıklama"));
  setOptionalText(".course-tag", config.get("rozet"));

  // Google Docs'ta "Perspective" yazsa da başlangıç ortografiktir.
  // Kullanıcı görünüm düğmesiyle perspektife geçebilir.
  const initialProjection = "orthographic";
  const requestedShading = (
    config.get("gölgelendirme") ||
    config.get("shading") ||
    "phong"
  )
    .trim()
    .toLowerCase();
  const initialShading = ["flat", "gouraud", "phong"].includes(requestedShading)
    ? requestedShading
    : "phong";

  try {
    const dispose = initCubeTransform(
      block,
      prefix,
      initialProjection,
      initialShading,
    );
    block.disposeCubeTransform = dispose;
    block.dataset.cubeInitialized = "true";
  } catch (error) {
    // Hata gizlenmez: AEM Console içinde sebebi görülebilir.
    const status = block.querySelector(`#${prefix}-canvas-status`);
    if (status)
      status.textContent = "3B görünüm yüklenemedi. Konsolu kontrol edin.";
    console.error("[cube-transform] Başlatma hatası:", error);
  }
}
