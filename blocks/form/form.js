import { addInViewAnimationToSingleElement } from "./helpers.js";

// EmailJS Dashboard > Email Services, Email Templates ve Account sayfalarından alın.
// PUBLIC_KEY tarayıcı için tasarlanmış bir anahtardır; SMTP şifresi veya özel API anahtarı değildir.
const EMAILJS = {
  serviceId: "service_6l3h0ds",
  templateId: "template_4tvqbo7",
  // templateId: "template_04bze0b",
  publicKey: "UG63NWdNgX7TReRoA",
};

function createSelect(fd) {
  const select = document.createElement("select");
  select.id = fd.Field;
  select.name = fd.Field;
  if (fd.Placeholder) {
    const ph = document.createElement("option");
    ph.textContent = fd.Placeholder;
    ph.value = "";
    ph.selected = true;
    ph.disabled = true;
    select.append(ph);
  }
  (fd.Options || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .forEach((o) => {
      const option = document.createElement("option");
      option.textContent = o;
      option.value = o;
      select.append(option);
    });
  if (fd.Mandatory === "x") select.required = true;
  return select;
}

function constructPayload(form) {
  const payload = {};
  [...form.elements].forEach((el) => {
    if (!el.id || el.disabled) return;
    if ((el.type === "checkbox" || el.type === "radio") && !el.checked) return;
    payload[el.id] = el.value;
  });
  return payload;
}

async function saveFormIfConfigured(form, payload) {
  // Yalnızca Google Docs'taki Submit satırının Placeholder sütununda
  // gerçek bir kayıt API adresi belirtilmişse POST gönder.
  const endpoint = form.dataset.action;
  if (!endpoint) return;
  const response = await fetch(endpoint, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: payload }),
  });
  if (!response.ok)
    throw new Error(`Form kayıt servisi HTTP ${response.status} döndürdü.`);
}

async function sendContactEmail(payload) {
  if (Object.values(EMAILJS).some((value) => value.startsWith("YOUR_"))) {
    throw new Error(
      "EmailJS serviceId, templateId ve publicKey henüz tanımlanmamış.",
    );
  }
  // Google Docs/Sheets JSON alanları: firstName, email, subject, tellUsSomething.
  // tellUsSomething kaynağında Mandatory boş; bu nedenle isteğe bağlıdır.
  const firstName = (payload.firstName || "").trim();
  const email = (payload.email || "").trim();
  const subject = (payload.subject || "").trim();
  const message = (payload.tellUsSomething || "").trim();
  if (!firstName || !email || !subject) {
    throw new Error("İsim, e-posta ve konu alanlarını doldurun.");
  }

  const response = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      service_id: EMAILJS.serviceId,
      template_id: EMAILJS.templateId,
      user_id: EMAILJS.publicKey,
      template_params: {
        from_name: firstName,
        first_name: firstName,
        from_email: email,
        reply_to: email,
        subject,
        message, // Boş olabilir: JSON'da Mandatory belirtilmemiş.
        timestamp: payload.timestamp || new Date().toISOString(),
      },
    }),
  });
  const result = await response.text();
  if (!response.ok) {
    throw new Error(`EmailJS HTTP ${response.status}: ${result.slice(0, 200)}`);
  }
  return result;
}

function createButton(fd) {
  const button = document.createElement("button");
  button.type = fd.Type === "submit" ? "submit" : "button";
  button.textContent = fd.Label || "Gönder";
  button.classList.add("button");
  if (fd.Type === "submit") {
    if (fd.Placeholder) button.dataset.submitAction = fd.Placeholder.trim();
    if (fd.Extra) button.dataset.redirectTo = fd.Extra.trim();
  }
  return button;
}

function createHeading(fd, el) {
  const heading = document.createElement(el);
  heading.textContent = fd.Label;
  return heading;
}

// Google Sheets'teki "text-field" HTML input türü değildir. "Format: email"
// hatalı olarak firstName ve subject için de yazılmış olduğundan bu üç alanın
// tipini gerçek Field anahtarına göre belirliyoruz.
function getInputType(fd) {
  const field = (fd.Field || "").trim().toLowerCase();
  if (field === "email") return "email";
  const declared = (fd.Type || "text").trim().toLowerCase();
  if (declared === "text-field") return "text";
  const supported = new Set([
    "text",
    "email",
    "tel",
    "url",
    "number",
    "date",
    "time",
    "password",
    "hidden",
    "checkbox",
    "radio",
  ]);
  return supported.has(declared) ? declared : "text";
}

function createInput(fd) {
  const input = document.createElement("input");
  input.type = getInputType(fd);
  input.id = fd.Field;
  input.name = fd.Field;
  if (fd.Placeholder) input.placeholder = fd.Placeholder;
  if (fd.Mandatory === "x") input.required = true;
  if (fd.Field === "firstName") input.autocomplete = "given-name";
  if (fd.Field === "email") input.autocomplete = "email";
  return input;
}

function createTextArea(fd) {
  const input = document.createElement("textarea");
  input.id = fd.Field;
  input.name = fd.Field;
  input.rows = 6;
  if (fd.Placeholder) input.placeholder = fd.Placeholder;
  if (fd.Mandatory === "x") input.required = true;
  return input;
}

function createLabel(fd) {
  const label = document.createElement("label");
  label.htmlFor = fd.Field;
  label.textContent = fd.Label;
  if (fd.Mandatory === "x") label.classList.add("required");
  return label;
}

function applyRules(form, rules) {
  const payload = constructPayload(form);
  rules.forEach(({ selector, rule }) => {
    const target = form.querySelector(selector);
    if (!target || rule.type !== "visible" || rule.condition?.operator !== "eq")
      return;
    const visible = payload[rule.condition.key] === rule.condition.value;
    target.classList.toggle("hidden", !visible);
    target.querySelectorAll("input,select,textarea").forEach((field) => {
      if (!visible) {
        if (field.dataset.originalRequired === undefined) {
          field.dataset.originalRequired = String(field.required);
        }
        field.required = false;
      } else if (field.dataset.originalRequired !== undefined) {
        field.required = field.dataset.originalRequired === "true";
      }
    });
  });
}

function fill(form) {
  const { action } = form.dataset;
  if (action === "/tools/bot/register-form") {
    const loc = new URL(window.location.href);
    const owner = form.querySelector("#owner");
    const installationId = form.querySelector("#installationId");
    if (owner) owner.value = loc.searchParams.get("owner") || "";
    if (installationId) installationId.value = loc.searchParams.get("id") || "";
  }
}

function addSubmitListener(form) {
  const status = document.createElement("p");
  status.className = "form-submit-status";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  form.append(status);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;

    const submit = form.querySelector('button[type="submit"]');
    if (!submit || submit.disabled) return;
    const payload = constructPayload(form);
    // required="required" tek başına yalnızca boş değeri yakalar. Sadece
    // boşluklardan oluşan isim/konu girişini de reddediyoruz.
    for (const fieldName of ["firstName", "subject"]) {
      const element = form.elements.namedItem(fieldName);
      if (element && !String(element.value).trim()) {
        element.setCustomValidity("Bu alanı doldurun.");
        element.reportValidity();
        element.addEventListener("input", () => element.setCustomValidity(""), {
          once: true,
        });
        return;
      }
    }
    payload.timestamp = new Date().toISOString();

    submit.disabled = true;
    status.textContent = "Mesaj gönderiliyor…";
    try {
      await sendContactEmail(payload);
      status.textContent = "Mesajınız e-posta olarak gönderildi.";
      let saved = true;
      try {
        await saveFormIfConfigured(form, payload);
      } catch (error) {
        saved = false;
        console.error("İsteğe bağlı form kaydı başarısız:", error);
        status.textContent =
          "E-posta gönderildi, ancak form kaydı başarısız oldu.";
      }
      if (saved) {
        const redirectTo = submit.dataset.redirectTo;
        if (redirectTo) {
          const destination = new URL(redirectTo, window.location.origin);
          // Google Docs'tan gelen dış URL'lere yönlendirmeyi sınırla.
          if (destination.origin === window.location.origin) {
            window.location.assign(destination.href);
          } else {
            status.textContent =
              "Mesaj gönderildi. Yönlendirme adresi site dışı olduğu için atlandı.";
          }
        } else {
          form.reset();
        }
      }
    } catch (error) {
      console.error("E-posta gönderilemedi:", error);
      status.textContent = `Mesaj gönderilemedi: ${error.message}`;
    } finally {
      submit.disabled = false;
    }
  });
}

export async function createForm(formURL) {
  const url = new URL(formURL, window.location.origin);
  const response = await fetch(url.pathname);
  if (!response.ok)
    throw new Error(`Form JSON yüklenemedi: HTTP ${response.status}`);
  const json = await response.json();
  if (!Array.isArray(json.data))
    throw new Error("Form JSON içinde data dizisi yok.");

  const form = document.createElement("form");
  const rules = [];
  const sourcePath = url.pathname.replace(/\.json$/, "");
  form.dataset.source = sourcePath;
  // Bot formu için önceki davranış korunur; form kaydı için varsayılan
  // action /form.json yolundan türetilmez, Submit.Placeholder beklenir.
  if (sourcePath === "/tools/bot/register-form")
    form.dataset.action = sourcePath;

  json.data.forEach((fd, index) => {
    const type = fd.Type || "text";
    const fieldWrapper = document.createElement("div");
    const style = fd.Style ? ` form-${fd.Style}` : "";
    fieldWrapper.className = `form-${type}-wrapper${style}`;
    fieldWrapper.classList.add("field-wrapper", `grid-item-${index + 1}`);
    switch (type) {
      case "select":
        fieldWrapper.append(createLabel(fd), createSelect(fd));
        break;
      case "heading":
        fieldWrapper.append(createHeading(fd, "h3"));
        break;
      case "legal":
        fieldWrapper.append(createHeading(fd, "p"));
        break;
      case "checkbox":
        fieldWrapper.append(createInput(fd), createLabel(fd));
        break;
      case "text-area":
        fieldWrapper.append(createLabel(fd), createTextArea(fd));
        break;
      case "submit": {
        const button = createButton(fd);
        if (button.dataset.submitAction)
          form.dataset.action = button.dataset.submitAction;
        fieldWrapper.append(button);
        break;
      }
      default:
        fieldWrapper.append(createLabel(fd), createInput(fd));
    }

    if (fd.Rules) {
      try {
        rules.push({
          selector: `.grid-item-${index + 1}`,
          rule: JSON.parse(fd.Rules),
        });
      } catch (error) {
        console.warn("Geçersiz form kuralı:", fd.Rules, error);
      }
    }
    form.append(fieldWrapper);
  });

  form.addEventListener("change", () => applyRules(form, rules));
  applyRules(form, rules);
  fill(form);
  addSubmitListener(form);
  return form;
}

export default async function decorate(block) {
  const form = block.querySelector('a[href$=".json"]');
  addInViewAnimationToSingleElement(block, "fade-up");
  if (form) {
    try {
      form.replaceWith(await createForm(form.href));
    } catch (error) {
      console.error("İletişim formu oluşturulamadı:", error);
      const warning = document.createElement("p");
      warning.textContent =
        "Form şu anda yüklenemiyor. Lütfen daha sonra tekrar deneyin.";
      form.replaceWith(warning);
    }
  }
}
