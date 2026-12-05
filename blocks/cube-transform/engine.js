/*
 * 3B Dönüşüm Laboratuvarı — bağımlılıksız JavaScript / Canvas 2D sürümü.
 * Homojen 4×4 matrisler satır-major düzende tutulur; p bir sütun vektörüdür.
 * Her dönüşüm soldan çarpılır: M_yeni = D × M_eski.
 */
import {
  identity,
  multiply,
  translate,
  scale,
  rotate,
  mirror,
  shear,
  transformPoint,
  formatNumber,
} from "./math.js";
import { rasterizeTriangles, parseHexColor, normalize3 } from "./shading.js";

/** Initializes a single AEM block instance; its DOM and state are fully isolated. */
export function initCubeTransform(
  block,
  prefix,
  initialProjection = "orthographic",
  initialShading = "phong",
) {
  const $ = (selector) =>
    block.querySelector(
      selector.startsWith("#") ? `#${prefix}-${selector.slice(1)}` : selector,
    );
  const I = identity;
  const mul = multiply;
  const trans = translate;
  const point = transformPoint;
  const fmt = formatNumber;
  const host = $("#canvas-container");
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-label", "Etkileşimli 3 boyutlu küp");
  canvas.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none";
  host.prepend(canvas);
  const ctx = canvas.getContext("2d");
  // Shading tamponu CSS piksel ölçeğinde ayrı çizilir, sonra HiDPI canvas'a taşınır.
  const shadeCanvas = document.createElement("canvas");
  const shadeCtx = shadeCanvas.getContext("2d");
  const status = $("#canvas-status");

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const minus = (a, b) => a.map((v, i) => v - b[i]);
  const plus = (a, b) => a.map((v, i) => v + b[i]);
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const normalize = (a) => {
    const l = Math.hypot(...a) || 1;
    return a.map((v) => v / l);
  };

  const vertices = [
    [-0.8, -0.8, -0.8],
    [0.8, -0.8, -0.8],
    [0.8, 0.8, -0.8],
    [-0.8, 0.8, -0.8],
    [-0.8, -0.8, 0.8],
    [0.8, -0.8, 0.8],
    [0.8, 0.8, 0.8],
    [-0.8, 0.8, 0.8],
  ];
  const faces = [
    { ids: [5, 1, 2, 6], color: "#21d69b" },
    { ids: [0, 4, 7, 3], color: "#0d7760" },
    { ids: [7, 6, 2, 3], color: "#3b85ff" },
    { ids: [0, 1, 5, 4], color: "#1e4cbd" },
    { ids: [4, 5, 6, 7], color: "#ff4e58" },
    { ids: [1, 0, 3, 2], color: "#a62242" },
  ];
  const cubeEdges = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 0],
    [4, 5],
    [5, 6],
    [6, 7],
    [7, 4],
    [0, 4],
    [1, 5],
    [2, 6],
    [3, 7],
  ];
  const shearLabels = {
    x: "X′ = X + k₁Y + k₂Z",
    y: "Y′ = Y + k₁X + k₂Z",
    z: "Z′ = Z + k₁X + k₂Y",
  };
  let matrix = I();
  const history = [];
  let wire = false,
    axesOn = true,
    ortho = initialProjection === "orthographic";
  // Kamera +Z tarafından bakar: ilk ekranda yalnızca kırmızı ön yüz görünür.
  let yaw = 0,
    pitch = 0,
    radius = 8,
    orthoZoom = 1;
  const shadingModes = new Set(["flat", "gouraud", "phong"]);
  let shadingMode = shadingModes.has(initialShading) ? initialShading : "phong";
  const initialMode = shadingMode;
  let shadingWarningShown = false;
  let lightIntensity = 1;
  let shininess = 48;
  let target = [0, 0, 0];
  let width = 1,
    height = 1;

  function camera() {
    const pos = plus(target, [
      radius * Math.cos(pitch) * Math.sin(yaw),
      radius * Math.sin(pitch),
      radius * Math.cos(pitch) * Math.cos(yaw),
    ]);
    const forward = normalize(minus(target, pos));
    const right = normalize(cross(forward, [0, 1, 0]));
    const up = normalize(cross(right, forward));
    return { pos, forward, right, up };
  }
  function project(p, c) {
    // Ortografik projeksiyonda f sabittir: Z ötelemesi kamera zoom'u değildir.
    // Perspektifte fiziksel izdüşüm gereği Z mesafesi görünen boyutu değiştirir.
    const v = minus(p, c.pos);
    const d = dot(v, c.forward);
    const f = ortho
      ? (height / 6.5) * orthoZoom
      : height / (2 * Math.tan((44 * Math.PI) / 360)) / Math.max(d, 0.06);
    return {
      x: width / 2 + dot(v, c.right) * f,
      y: height / 2 - dot(v, c.up) * f,
      d,
    };
  }
  function lineSegment(a, b, color, thickness = 1) {
    ctx.strokeStyle = color;
    ctx.lineWidth = thickness;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  function determinantSign(m) {
    const det =
      m[0] * (m[5] * m[10] - m[6] * m[9]) -
      m[1] * (m[4] * m[10] - m[6] * m[8]) +
      m[2] * (m[4] * m[9] - m[5] * m[8]);
    return det < 0 ? -1 : 1;
  }
  function drawAxes(c) {
    ctx.save();
    ctx.setLineDash([]);
    for (let n = -4; n <= 4; n++) {
      lineSegment(
        project([-4, -1.8, n], c),
        project([4, -1.8, n], c),
        "rgba(124,150,182,.14)",
      );
      lineSegment(
        project([n, -1.8, -4], c),
        project([n, -1.8, 4], c),
        "rgba(124,150,182,.14)",
      );
    }
    for (const [start, end, color] of [
      [[0, 0, 0], [2.7, 0, 0], "#ff566a"],
      [[0, 0, 0], [0, 2.7, 0], "#29d394"],
      // +Z kameraya yakın, -Z uzaktır. Mavi çizgi bu sırayla çizilir.
      [[0, 0, 2.7], [0, 0, -2.7], "#5189ff"],
    ]) {
      lineSegment(project(start, c), project(end, c), color, 2);
    }
    ctx.restore();
  }

  // Tam önden bakıldığında gerçek Z ekseni bir noktaya izdüşer.
  // Bu sabit ekran göstergesi derinlik yönünü açıklamak içindir;
  // dönüşüm matrislerine veya 3B sahne koordinatlarına müdahale etmez.
  function drawDepthGuide() {
    if (!axesOn) return;
    const boxWidth = Math.min(172, Math.max(118, width - 24));
    const x = Math.max(8, width - boxWidth - 14);
    const y = Math.max(8, height - 80);
    ctx.save();
    ctx.fillStyle = "rgba(8, 19, 38, 0.82)";
    ctx.fillRect(x, y, boxWidth, 68);
    ctx.strokeStyle = "rgba(81, 137, 255, 0.45)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, boxWidth - 1, 67);
    ctx.fillStyle = "#b7d0ff";
    ctx.font = "600 11px Arial, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("Z: yakın → uzak", x + 10, y + 15);
    // Ortografik görünümde Z ötelemesi nesneyi büyütmez/küçültmez.
    // Ön bakışta izdüşüm yer değiştirmeyeceği için gerçek model Z'sini göster.
    const objectZ = point(matrix, [0, 0, 0])[2];
    ctx.fillStyle = "#e4efff";
    ctx.font = "10px Arial, sans-serif";
    ctx.fillText(`Konum z = ${fmt(objectZ)}`, x + 10, y + 29);
    const start = { x: x + 30, y: y + 43 };
    const end = { x: x + boxWidth - 28, y: y + 34 };
    lineSegment(start, end, "#5189ff", 2.5);
    // Yakın +Z solda, uzak -Z sağda. İşaret -4..4 model birimi için sınırlanır.
    const t = Math.min(1, Math.max(0, (4 - objectZ) / 8));
    const markerX = start.x + (end.x - start.x) * t;
    const markerY = start.y + (end.y - start.y) * t;
    ctx.beginPath();
    ctx.arc(markerX, markerY, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "#5189ff";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    for (const delta of [-0.5, 0.5]) {
      ctx.beginPath();
      ctx.moveTo(end.x, end.y);
      ctx.lineTo(
        end.x - 10 * Math.cos(angle + delta),
        end.y - 10 * Math.sin(angle + delta),
      );
      ctx.strokeStyle = "#5189ff";
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    ctx.fillText("+Z", x + 10, y + 59);
    ctx.textAlign = "right";
    ctx.fillText("−Z", x + boxWidth - 10, y + 59);
    ctx.restore();
  }

  function render() {
    ctx.clearRect(0, 0, width, height);
    const c = camera();
    if (axesOn) drawAxes(c);
    const points = vertices.map((p) => point(matrix, p));
    const projections = points.map((p) => project(p, c));
    if (wire) {
      ctx.lineWidth = 1.8;
      for (const [i, j] of cubeEdges) {
        lineSegment(
          projections[i],
          projections[j],
          "rgba(164,195,255,.84)",
          1.8,
        );
      }
      for (const p of projections) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.3, 0, Math.PI * 2);
        ctx.fillStyle = "#d6e4ff";
        ctx.fill();
      }
      drawDepthGuide();
      return;
    }
    const winding = determinantSign(matrix);
    const painted = faces
      .map((f) => {
        const [p0, p1, p2] = f.ids.map((i) => points[i]);
        const normal = cross(minus(p1, p0), minus(p2, p0));
        const center = f.ids
          .reduce((sum, i) => plus(sum, points[i]), [0, 0, 0])
          .map((v) => v / 4);
        const visible = dot(normal, minus(c.pos, center)) * winding > 0;
        const depth = f.ids.reduce((s, i) => s + projections[i].d, 0) / 4;
        return { ...f, visible, depth };
      })
      .filter((f) => f.visible)
      .sort((a, b) => b.depth - a.depth);
    // Her kare önce görünür yüzlerin güvenli düz-renk çizimi yapılır.
    // Shading modülü bir hata üretse bile küp kaybolmaz.
    ctx.lineJoin = "round";
    for (const f of painted) {
      ctx.beginPath();
      f.ids.forEach((i, j) => {
        const p = projections[i];
        if (j === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
      ctx.fillStyle = f.color;
      ctx.fill();
    }

    try {
      // Görünür yüzlerin köşe normalleri ortalanır: Gouraud ve Phong aynı
      // normal verisini kullanır, yalnızca aydınlatmanın hesaplandığı nokta değişir.
      const vertexNormals = vertices.map(() => [0, 0, 0]);
      const faceNormals = faces.map((f) => {
        const [p0, p1, p2] = f.ids.map((i) => points[i]);
        const n = normalize3(
          cross(minus(p1, p0), minus(p2, p0)).map((v) => v * winding),
        );
        for (const id of f.ids) vertexNormals[id] = plus(vertexNormals[id], n);
        return n;
      });
      const smoothNormals = vertexNormals.map((n) => normalize3(n));
      const sx = shadeCanvas.width / width;
      const sy = shadeCanvas.height / height;
      const triangles = [];
      for (const f of painted) {
        // painted ...f nesnesi özgün ids dizisine referans tutar.
        const normalIdx = faces.findIndex((original) => original.ids === f.ids);
        const faceNormal = faceNormals[normalIdx];
        for (const ids of [
          [f.ids[0], f.ids[1], f.ids[2]],
          [f.ids[0], f.ids[2], f.ids[3]],
        ]) {
          triangles.push({
            screen: ids.map((i) => ({
              x: projections[i].x * sx,
              y: projections[i].y * sy,
              d: projections[i].d,
            })),
            points: ids.map((i) => points[i]),
            normals: ids.map((i) => smoothNormals[i]),
            faceNormal,
            rgb: parseHexColor(f.color),
          });
        }
      }
      const pixelData = rasterizeTriangles({
        width: shadeCanvas.width,
        height: shadeCanvas.height,
        triangles,
        mode: shadingMode,
        cameraPosition: c.pos,
        viewDirection: ortho ? c.forward.map((v) => -v) : null,
        perspective: !ortho,
        lightIntensity,
        shininess,
      });
      const image = shadeCtx.createImageData(
        shadeCanvas.width,
        shadeCanvas.height,
      );
      image.data.set(pixelData);
      shadeCtx.putImageData(image, 0, 0);
      ctx.drawImage(shadeCanvas, 0, 0, width, height);
    } catch (error) {
      // Canvas 2D yine de küpün düz renkli yüzeylerini göstermeye devam eder.
      if (!shadingWarningShown) {
        console.warn(
          "[cube-transform] Shading başarısız; Flat çizim korundu:",
          error,
        );
        shadingWarningShown = true;
      }
    }
    // Kenarlar hafif vurgulu kalır; 3B küpün keskin geometrisi korunur.
    ctx.lineJoin = "round";
    for (const f of painted) {
      ctx.beginPath();
      f.ids.forEach((i, j) => {
        const p = projections[i];
        if (j === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
      ctx.strokeStyle = "rgba(235,244,255,.20)";
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
    drawDepthGuide();
  }
  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(1, host.clientWidth);
    height = Math.max(1, host.clientHeight);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    // Yazılım rasterizer'ının maliyetini sınırlamak için çözünürlüğü kapat.
    const shadingResolution = Math.min(1, 900 / width, 550 / height);
    shadeCanvas.width = Math.max(1, Math.round(width * shadingResolution));
    shadeCanvas.height = Math.max(1, Math.round(height * shadingResolution));
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    render();
  }
  const resizeObserver =
    typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
  if (resizeObserver) resizeObserver.observe(host);
  else window.addEventListener("resize", resize);
  function message(text) {
    status.textContent = text;
  }
  function getNums(...ids) {
    return ids.map((id) => {
      const el = $("#" + id);
      const raw = el.value.trim(),
        n = Number(raw);
      if (!raw || !Number.isFinite(n) || Math.abs(n) > 100000) {
        el.focus();
        throw Error("Geçerli bir sayı girin (−100000 ile 100000 arası).");
      }
      return n;
    });
  }
  function checked(name) {
    return $(`input[name="${prefix}-${name}"]:checked`).value;
  }
  async function act(callback) {
    try {
      await callback();
    } catch (error) {
      message("Hata: " + error.message);
    }
  }
  function table() {
    const tb = $("#matrix-table tbody");
    tb.replaceChildren();
    for (let r = 0; r < 4; r++) {
      const tr = document.createElement("tr");
      for (let c = 0; c < 4; c++) {
        const td = document.createElement("td");
        td.textContent = fmt(matrix[r * 4 + c]);
        tr.append(td);
      }
      tb.append(tr);
    }
  }
  function historyUi() {
    const ol = $("#history-list");
    ol.replaceChildren();
    if (history.length === 0) {
      const li = document.createElement("li");
      li.className = "empty-history";
      li.textContent = "Henüz dönüşüm uygulanmadı.";
      ol.append(li);
    }
    for (
      let i = history.length - 1;
      i >= Math.max(0, history.length - 5);
      i--
    ) {
      const li = document.createElement("li");
      li.textContent = history[i].label;
      const count = document.createElement("span");
      count.textContent = "#" + (i + 1);
      li.append(count);
      ol.append(li);
    }
    $("#undo-btn").disabled = history.length === 0;
  }
  function apply(t, label) {
    history.push({ before: [...matrix], label });
    matrix = mul(t, matrix);
    table();
    historyUi();
    render();
    message("Uygulandı: " + label);
  }
  $("#translate-btn").addEventListener("click", () =>
    act(() => {
      const [x, y, z] = getNums("tx", "ty", "tz");
      apply(trans(x, y, z), `Öteleme (${fmt(x)}, ${fmt(y)}, ${fmt(z)})`);
    }),
  );
  $("#rotate-btn").addEventListener("click", () =>
    act(() => {
      const [x, y, z] = getNums("rx", "ry", "rz");
      const p = $("#arbitrary").checked ? getNums("px", "py", "pz") : [0, 0, 0];
      // + açı: eksenin pozitif ucundan orijine bakıldığında saat yönü.
      // math.js standart sağ-el matrislerini korur; yalnızca UI girişinin işareti çevrilir.
      apply(
        rotate(-x, -y, -z, p),
        `Saat yönünde döndürme (${x}°, ${y}°, ${z}°)`,
      );
    }),
  );
  $("#arbitrary").addEventListener("change", (e) => {
    $("#pivot-controls").classList.toggle("is-disabled", !e.target.checked);
    for (const id of ["px", "py", "pz"])
      $("#" + id).disabled = !e.target.checked;
  });
  $("#pivot-controls").classList.add("is-disabled");
  $("#keep-ratio").addEventListener("change", (e) => {
    if (e.target.checked) {
      $("#sy").value = $("#sx").value;
      $("#sz").value = $("#sx").value;
    }
  });
  for (const id of ["sx", "sy", "sz"])
    $("#" + id).addEventListener("input", (e) => {
      if (!$("#keep-ratio").checked) return;
      for (const other of ["sx", "sy", "sz"])
        if (other !== id) $("#" + other).value = e.target.value;
    });
  $("#scale-btn").addEventListener("click", () =>
    act(() => {
      const [x, y, z] = getNums("sx", "sy", "sz");
      apply(scale(x, y, z), `Ölçekleme (${fmt(x)}, ${fmt(y)}, ${fmt(z)})`);
    }),
  );
  $("#mirror-btn").addEventListener("click", () => {
    const axis = checked("mirror-axis");
    apply(mirror(axis), `${axis.toUpperCase()} eksenine göre aynalama`);
  });
  block.querySelectorAll(`input[name="${prefix}-shear-axis"]`).forEach((r) =>
    r.addEventListener("change", () => {
      $("#shear-explanation").textContent = shearLabels[checked("shear-axis")];
    }),
  );
  $("#shear-btn").addEventListener("click", () =>
    act(() => {
      const [a, b] = getNums("sh1", "sh2");
      const axis = checked("shear-axis");
      apply(
        shear(axis, a, b),
        `${axis.toUpperCase()} kaydırma (k₁=${fmt(a)}, k₂=${fmt(b)})`,
      );
    }),
  );
  const shadingInfo = {
    flat: "Flat: Her yüz için tek aydınlatma rengi (mevcut düz yüzey).",
    gouraud: "Gouraud: Aydınlatma köşelerde hesaplanır, renk yüzeye yayılır.",
    phong:
      "Phong: Normal vektörleri enterpole edilir, ışık her pikselde hesaplanır.",
  };
  function updateShadingUi() {
    for (const mode of ["flat", "gouraud", "phong"]) {
      const btn = $(`#shading-${mode}-btn`);
      btn.setAttribute("aria-pressed", String(shadingMode === mode));
      btn.classList.toggle("is-active", shadingMode === mode);
    }
    $("#shading-description").textContent = shadingInfo[shadingMode];
    $("#light-intensity-value").textContent = lightIntensity.toFixed(1);
    $("#shininess-value").textContent = String(shininess);
    $("#shininess").disabled = shadingMode === "flat";
  }
  for (const mode of ["flat", "gouraud", "phong"]) {
    $(`#shading-${mode}-btn`).addEventListener("click", () => {
      shadingMode = mode;
      updateShadingUi();
      render();
      message(
        `Gölgelendirme: ${mode === "flat" ? "Flat" : mode === "phong" ? "Phong" : "Gouraud"}`,
      );
    });
  }
  $("#light-intensity").addEventListener("input", (event) => {
    lightIntensity = Number(event.target.value);
    updateShadingUi();
    render();
  });
  $("#shininess").addEventListener("input", (event) => {
    shininess = Number(event.target.value);
    updateShadingUi();
    render();
  });
  function updateOptions() {
    updateShadingUi();
    $("#wireframe-label").textContent = wire ? "Tel kafes" : "Katı yüzey";
    $("#projection-label").textContent = ortho ? "Ortografik" : "Perspektif";
    $("#axes-label").textContent = axesOn ? "Açık" : "Kapalı";
    $("#wireframe-btn").setAttribute("aria-pressed", String(wire));
    $("#projection-btn").setAttribute("aria-pressed", String(ortho));
    $("#axes-btn").setAttribute("aria-pressed", String(axesOn));
    render();
  }
  $("#wireframe-btn").addEventListener("click", () => {
    wire = !wire;
    updateOptions();
    message(wire ? "Tel kafes görünümü etkin." : "Katı yüzey görünümü etkin.");
  });
  $("#projection-btn").addEventListener("click", () => {
    ortho = !ortho;
    updateOptions();
    message(
      ortho ? "Ortografik projeksiyon etkin." : "Perspektif projeksiyon etkin.",
    );
  });
  $("#axes-btn").addEventListener("click", () => {
    axesOn = !axesOn;
    updateOptions();
    message(
      axesOn
        ? "Koordinat eksenleri gösteriliyor."
        : "Koordinat eksenleri gizlendi.",
    );
  });
  function resetCamera() {
    yaw = 0;
    pitch = 0;
    radius = 8;
    orthoZoom = 1;
    target = [0, 0, 0];
    render();
  }
  $("#camera-reset-btn").addEventListener("click", () => {
    resetCamera();
    message("Kamera başlangıç konumunda.");
  });
  $("#undo-btn").addEventListener("click", () => {
    const item = history.pop();
    if (!item) return;
    matrix = item.before;
    table();
    historyUi();
    render();
    message("Geri alındı: " + item.label);
  });
  $("#reset-btn").addEventListener("click", () => {
    matrix = I();
    history.length = 0;
    wire = false;
    axesOn = true;
    ortho = initialProjection === "orthographic";
    shadingMode = initialMode;
    lightIntensity = 1;
    shininess = 48;
    $("#light-intensity").value = "1";
    $("#shininess").value = "48";
    for (const id of ["tx", "ty", "tz", "rx", "ry", "rz", "px", "py", "pz"])
      $("#" + id).value = 0;
    for (const id of ["sx", "sy", "sz"]) $("#" + id).value = 1;
    $("#sh1").value = 0.5;
    $("#sh2").value = 0;
    $("#keep-ratio").checked = false;
    $("#arbitrary").checked = false;
    $("#arbitrary").dispatchEvent(new Event("change"));
    $('input[name="' + prefix + '-mirror-axis"][value="x"]').checked = true;
    $('input[name="' + prefix + '-shear-axis"][value="x"]').checked = true;
    $("#shear-explanation").textContent = shearLabels.x;
    resetCamera();
    table();
    historyUi();
    updateOptions();
    message("Tüm dönüşümler ve görünüm sıfırlandı.");
  });
  $("#copy-matrix-btn").addEventListener("click", () =>
    act(async () => {
      const output = Array.from({ length: 4 }, (_, r) =>
        matrix
          .slice(r * 4, r * 4 + 4)
          .map((n) => fmt(n).padStart(9))
          .join(" "),
      ).join("\n");
      if (navigator.clipboard && window.isSecureContext)
        await navigator.clipboard.writeText(output);
      else {
        const t = document.createElement("textarea");
        t.value = output;
        document.body.append(t);
        t.select();
        const ok = document.execCommand("copy");
        t.remove();
        if (!ok) throw Error("Tarayıcı pano erişimini engelledi.");
      }
      message("4 × 4 matris panoya kopyalandı.");
    }),
  );
  $("#snapshot-btn").addEventListener("click", () => {
    render();
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = "3b-donusum-gorunumu.png";
    a.click();
    message("PNG görüntüsü kaydedildi.");
  });
  const onKeyDown = (e) => {
    if (!block.contains(document.activeElement)) return;
    if (document.activeElement?.matches("input,textarea,[contenteditable]"))
      return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      $("#undo-btn").click();
    }
  };
  window.addEventListener("keydown", onKeyDown);
  // Fare/touch hareketi: sol tuş = kamerayı döndür, Shift + sürükle = kaydır.
  let dragging = false,
    lastX = 0,
    lastY = 0,
    panMode = false;
  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    dragging = true;
    panMode = e.shiftKey || e.button === 1;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = "grabbing";
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX,
      dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    if (panMode) {
      const c = camera();
      const factor = (ortho ? 6.5 / orthoZoom : radius) * 0.002;
      target = plus(
        target,
        plus(
          c.right.map((v) => -v * dx * factor),
          c.up.map((v) => v * dy * factor),
        ),
      );
    } else {
      yaw -= dx * 0.007;
      pitch = Math.max(-1.43, Math.min(1.43, pitch + dy * 0.007));
    }
    render();
  });
  const stopDrag = () => {
    dragging = false;
    canvas.style.cursor = "grab";
  };
  canvas.addEventListener("pointerup", stopDrag);
  canvas.addEventListener("pointercancel", stopDrag);
  canvas.style.cursor = "grab";
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const factor = Math.exp(e.deltaY * 0.001);
      if (ortho) orthoZoom = Math.max(0.3, Math.min(8, orthoZoom / factor));
      else radius = Math.max(2.3, Math.min(40, radius * factor));
      render();
    },
    { passive: false },
  );

  resize();
  table();
  historyUi();
  updateOptions();
  // AEM re-decoration / DOM removal cleanup, and explicit disposal for tests.
  return () => {
    resizeObserver?.disconnect();
    if (!resizeObserver) window.removeEventListener("resize", resize);
    window.removeEventListener("keydown", onKeyDown);
  };
}
