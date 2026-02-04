const path = require("path");
const fs = require("fs");
const express = require("express");
const crypto = require("crypto");
require("dotenv").config();

const app = express();
app.disable("x-powered-by");

const SCORE_RULES = {
  business_type: {
    services: 20,
    ecommerce: 18,
    academy: 18,
    agency: 16,
    local: 12,
    other: 8,
  },
  team_size: {
    solo: 5,
    "2_5": 12,
    "6_15": 20,
    "16_50": 18,
    "50_plus": 15,
  },
  frictions: {
    repetitive_tasks: 8,
    client_leads: 8,
    sales_followup: 6,
    messy_data: 6,
    internal_comms: 4,
    support: 3,
  },
  priority_level: {
    urgent: 20,
    important: 14,
    exploring: 6,
    info_only: 2,
  },
  process_management: {
    manual: 15,
    disconnected_tools: 12,
    sheets: 10,
    specific_software: 6,
    well_setup: 3,
  },
  improvement_goal: {
    save_time: 0,
    more_control: 0,
    scale_without_hiring: 0,
    reduce_errors: 0,
    sell_better: 0,
    all: 3,
  },
  penalties: {
    info_only_and_solo: -10,
  },
  bonuses: {
    corporate_email: 5,
    gmail_hotmail: -5,
  },
  thresholds: {
    hot: 70,
    warm: 40,
  },
};

const computeScore = (answers, email) => {
  let score = 0;

  score += SCORE_RULES.business_type[answers.business_type] || 0;
  score += SCORE_RULES.team_size[answers.team_size] || 0;
  score += SCORE_RULES.priority_level[answers.priority_level] || 0;
  score += SCORE_RULES.process_management[answers.process_management] || 0;
  score += SCORE_RULES.improvement_goal[answers.improvement_goal] || 0;

  const frictions = Array.isArray(answers.frictions) ? answers.frictions : [];
  frictions.forEach((friction) => {
    score += SCORE_RULES.frictions[friction] || 0;
  });

  const lowerEmail = String(email || "").toLowerCase();
  if (lowerEmail.endsWith("@gmail.com") || lowerEmail.endsWith("@hotmail.com")) {
    score += SCORE_RULES.bonuses.gmail_hotmail;
  } else if (lowerEmail.includes("@")) {
    score += SCORE_RULES.bonuses.corporate_email;
  }

  if (answers.priority_level === "info_only" && answers.team_size === "solo") {
    score += SCORE_RULES.penalties.info_only_and_solo;
  }

  const segment =
    score >= SCORE_RULES.thresholds.hot
      ? "hot"
      : score >= SCORE_RULES.thresholds.warm
        ? "warm"
        : "cold";

  return { score, segment };
};

const rateLimitWindowMs = 10 * 60 * 1000;
const rateLimitMax = 10;
const rateBuckets = new Map();

const getClientIp = (req) => {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length > 0) {
    return forwarded.split(",")[0].trim();
  }
  return req.ip || req.connection?.remoteAddress || "unknown";
};

const checkRateLimit = (req) => {
  const now = Date.now();
  const ip = getClientIp(req);
  const bucket = rateBuckets.get(ip) || [];
  const cutoff = now - rateLimitWindowMs;
  while (bucket.length && bucket[0] <= cutoff) {
    bucket.shift();
  }
  if (bucket.length >= rateLimitMax) {
    rateBuckets.set(ip, bucket);
    return false;
  }
  bucket.push(now);
  rateBuckets.set(ip, bucket);
  return true;
};

const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");

const decodeHtml = (value) =>
  String(value ?? "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");

const normalizeReportText = (value) => {
  let normalized = String(value ?? "");
  for (let i = 0; i < 2; i += 1) {
    normalized = decodeHtml(normalized);
  }
  normalized = normalized
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<\/h[1-6]>/gi, "\n\n")
    .replace(/<li>/gi, "- ")
    .replace(/<\/li>/gi, "\n")
    .replace(/<\/?(ul|ol)>/gi, "\n");
  normalized = normalized.replace(/<\/?[^>]+>/g, "");

  const matches = normalized.match(/\*\*(.)\*\*/g);
  if (matches && matches.length >= 20) {
    normalized = normalized.replace(/\*\*(.)\*\*/g, "$1");
  }
  normalized = normalized.replace(/\n{3,}/g, "\n\n").trim();
  return normalized;
};

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
  );

  const isHttps =
    req.secure || req.headers["x-forwarded-proto"] === "https";
  if (isHttps) {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains; preload"
    );
  }

  next();
});
const port = process.env.PORT || 3000;

const distPath = path.join(__dirname, "dist");
const rootPath = __dirname;
const useDist = fs.existsSync(path.join(distPath, "index.html"));
const staticRoot = useDist ? distPath : rootPath;

app.use(express.json({ limit: "200kb" }));
app.use(express.static(distPath));
app.use(express.static(rootPath));

app.post("/api/contact", async (req, res) => {
  const { name, email, details, urgency } = req.body || {};
  const trimmedName = String(name || "").trim();
  const trimmedEmail = String(email || "").trim();
  const trimmedDetails = String(details || "").trim();
  const trimmedUrgency = String(urgency || "").trim();

  if (!trimmedName || !trimmedEmail || !trimmedDetails || !trimmedUrgency) {
    return res.status(400).json({ error: "Missing fields" });
  }

  const resendApiKey = process.env.RESEND_API_KEY;
  const resendFrom = process.env.RESEND_FROM;
  const resendTo = process.env.RESEND_TO || "info@gnerai.com";

  if (!resendApiKey || !resendFrom) {
    return res.status(500).json({ error: "Email not configured" });
  }

  try {
    const adminPayload = {
      from: resendFrom,
      to: [resendTo],
      reply_to: trimmedEmail,
      subject: `Nuevo mensaje de ${trimmedName}`,
      text: `Nombre: ${trimmedName}\nEmail: ${trimmedEmail}\nUrgencia: ${trimmedUrgency}\n\nMensaje:\n${trimmedDetails}`,
      html: `
        <div style="font-family: Arial, Helvetica, sans-serif; line-height: 1.6; color: #111;">
          <h2 style="margin: 0 0 12px;">Nuevo mensaje de contacto</h2>
          <p style="margin: 0 0 8px;"><strong>Nombre:</strong> ${trimmedName}</p>
          <p style="margin: 0 0 8px;"><strong>Email:</strong> ${trimmedEmail}</p>
          <p style="margin: 0 0 8px;"><strong>Urgencia:</strong> ${trimmedUrgency}</p>
          <p style="margin: 16px 0 8px;"><strong>Mensaje:</strong></p>
          <p style="margin: 0;">${trimmedDetails.replace(/\n/g, "<br />")}</p>
        </div>
      `,
    };

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(adminPayload),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      return res.status(500).json({ error: "Send failed", details: errorBody });
    }

    const userPayload = {
      from: resendFrom,
      to: [trimmedEmail],
      subject: "Hemos recibido tu mensaje — GNERAI",
      text:
        `Hola ${trimmedName},\n\n` +
        "Hemos recibido tu mensaje y te responderemos lo antes posible.\n\n" +
        "Resumen de tu mensaje:\n" +
        `Urgencia: ${trimmedUrgency}\n` +
        `${trimmedDetails}\n\n` +
        "Gracias,\nGNERAI\n" +
        "Instagram: https://www.instagram.com/_gnerai_/",
      html: `
        <div style="font-family: 'Manrope', Arial, Helvetica, sans-serif; line-height: 1.6; color: #f3f3f3; background: #000000; padding: 32px;">
          <div style="max-width: 560px; margin: 0 auto; background: #0b0b0b; border-radius: 16px; padding: 28px; border: 1px solid rgba(255,255,255,0.12);">
            <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 16px;">
              <img src="https://gnerai.com/assets/logo.svg" alt="GNERAI" width="36" height="36" style="display:block;" />
              <span style="font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase;">GNERAI</span>
            </div>
            <h2 style="margin: 0 0 12px; color: #f3f3f3;">Gracias por tu mensaje</h2>
            <p style="margin: 0 0 12px; color: #d5d9e2;">Hola ${trimmedName}, hemos recibido tu mensaje y te responderemos lo antes posible.</p>
            <div style="margin: 16px 0; padding: 16px; border-radius: 12px; background: #1a1a1a; border: 1px solid rgba(255,255,255,0.1);">
              <p style="margin: 0 0 8px; font-weight: 600; color: #f3f3f3;">Tu mensaje:</p>
              <p style="margin: 0 0 8px; color: #d5d9e2;"><strong>Urgencia:</strong> ${trimmedUrgency}</p>
              <p style="margin: 0; color: #d5d9e2;">${trimmedDetails.replace(/\n/g, "<br />")}</p>
            </div>
            <a href="https://www.instagram.com/_gnerai_/"
               style="display: inline-block; margin-top: 8px; background: #2f80ff; color: #ffffff; text-decoration: none; padding: 12px 18px; border-radius: 999px; font-weight: 600;">
              Visitar Instagram
            </a>
            <p style="margin: 20px 0 0; color: #d5d9e2; font-size: 0.9rem;">GNERAI</p>
          </div>
        </div>
      `,
    };

    const userResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(userPayload),
    });

    if (!userResponse.ok) {
      const errorBody = await userResponse.text();
      return res.status(500).json({ error: "User send failed", details: errorBody });
    }

    return res.status(200).json({ ok: true });
  } catch (error) {
    return res.status(500).json({ error: "Send failed" });
  }
});

app.post("/api/diagnostico-draft", async (req, res) => {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseServiceKey) {
    return res.status(500).json({ error: "Supabase not configured" });
  }

  const { action, diagnostic_id: diagnosticId, data } = req.body || {};

  try {
    if (action === "create") {
      const payload = {
        status: "draft",
        started_at: new Date().toISOString(),
        meta: data?.meta || {},
      };

      const response = await fetch(`${supabaseUrl}/rest/v1/diagnosticos`, {
        method: "POST",
        headers: {
          apikey: supabaseServiceKey,
          Authorization: `Bearer ${supabaseServiceKey}`,
          "Content-Type": "application/json",
          Prefer: "return=representation",
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorBody = await response.text();
        return res.status(500).json({ error: "Draft create failed", details: errorBody });
      }

      const [row] = await response.json();
      return res.status(200).json({ ok: true, diagnostic_id: row.id });
    }

    if (action === "update") {
      if (!diagnosticId || !data || typeof data !== "object") {
        return res.status(400).json({ error: "Missing fields" });
      }

      const payload = {
        ...data,
        updated_at: new Date().toISOString(),
      };

      const response = await fetch(`${supabaseUrl}/rest/v1/diagnosticos?id=eq.${encodeURIComponent(diagnosticId)}`, {
        method: "PATCH",
        headers: {
          apikey: supabaseServiceKey,
          Authorization: `Bearer ${supabaseServiceKey}`,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorBody = await response.text();
        return res.status(500).json({ error: "Draft update failed", details: errorBody });
      }

      return res.status(200).json({ ok: true });
    }

    if (action === "get") {
      if (!diagnosticId) {
        return res.status(400).json({ error: "Missing diagnostic_id" });
      }

      const response = await fetch(
        `${supabaseUrl}/rest/v1/diagnosticos?id=eq.${encodeURIComponent(diagnosticId)}&select=meta`,
        {
          headers: {
            apikey: supabaseServiceKey,
            Authorization: `Bearer ${supabaseServiceKey}`,
            "Content-Type": "application/json",
          },
        }
      );

      if (!response.ok) {
        const errorBody = await response.text();
        return res.status(500).json({ error: "Draft fetch failed", details: errorBody });
      }

      const [row] = await response.json();
      if (!row) {
        return res.status(404).json({ error: "Diagnostic not found" });
      }

      return res.status(200).json({ ok: true, meta: row.meta || {} });
    }

    return res.status(400).json({ error: "Invalid action" });
  } catch (error) {
    return res.status(500).json({ error: "Draft request failed" });
  }
});

app.post("/api/diagnostico", async (req, res) => {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseServiceKey) {
    return res.status(500).json({ error: "Supabase not configured" });
  }

  const {
    email,
    answers,
    diagnostic_id: diagnosticId,
    session_id: sessionId,
    started_at: startedAt,
    completed_at: completedAt,
    meta,
  } = req.body || {};

  const trimmedEmail = String(email || "").trim();

  if (!trimmedEmail || !diagnosticId || !sessionId || !answers || typeof answers !== "object") {
    return res.status(400).json({ error: "Missing fields" });
  }

  const scoreVersion = process.env.SCORE_VERSION || "v1";
  const rulesRef = process.env.SCORE_RULES_REF || `gnerai-scoring-${scoreVersion}`;
  const rulesHash = crypto
    .createHash("sha256")
    .update(`${JSON.stringify(SCORE_RULES)}|${scoreVersion}`)
    .digest("hex");

  const computed = computeScore(answers, trimmedEmail);
  const safeMeta = meta && typeof meta === "object" ? meta : {};
  const mergedMeta = {
    ...safeMeta,
    score_total: computed.score,
    segment: computed.segment,
    score_version: safeMeta.score_version || scoreVersion,
    score_calculated_at: new Date().toISOString(),
    score_rules_ref: rulesRef,
    score_rules_hash: rulesHash,
  };

  const normalizedFrictions = Array.isArray(answers.frictions)
    ? answers.frictions.filter(Boolean)
    : [];

  const mappedFields = {
    business_type: answers.business_type || null,
    other_business_type: answers.other_business_type || null,
    team_size: answers.team_size || null,
    frictions: normalizedFrictions,
    process_management: answers.process_management || null,
    priority_level: answers.priority_level || null,
    improvement_goal: answers.improvement_goal || null,
  };

  const payload = {
    email: trimmedEmail,
    status: "completed",
    answers,
    session_id: sessionId,
    started_at: startedAt || null,
    completed_at: completedAt || null,
    updated_at: new Date().toISOString(),
    meta: mergedMeta,
    ...mappedFields,
  };

  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/diagnosticos?id=eq.${encodeURIComponent(diagnosticId)}`, {
      method: "PATCH",
      headers: {
        apikey: supabaseServiceKey,
        Authorization: `Bearer ${supabaseServiceKey}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      return res.status(500).json({ error: "Insert failed", details: errorBody });
    }

    return res.status(200).json({ ok: true, meta: mergedMeta });
  } catch (error) {
    return res.status(500).json({ error: "Insert failed" });
  }
});

app.post("/api/diagnostics/generate-report", async (req, res) => {
  const { diagnostic_id: diagnosticId, force } = req.body || {};

  if (!diagnosticId) {
    return res.status(400).json({ error: "Missing diagnostic_id" });
  }

  if (!checkRateLimit(req)) {
    return res.status(429).json({ error: "Rate limit exceeded" });
  }

  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidPattern.test(String(diagnosticId))) {
    return res.status(400).json({ error: "Invalid diagnostic_id" });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const openaiApiKey = process.env.OPENAI_API_KEY;
  const openaiModel = process.env.OPENAI_MODEL || "gpt-4o-mini";
  const reportVersion = process.env.REPORT_VERSION || "v1";
  const internalToken = process.env.INTERNAL_REPORT_TOKEN || process.env.REPORT_INTERNAL_TOKEN;
  const requestToken = req.headers["x-internal-token"];

  if (force) {
    if (!internalToken || requestToken !== internalToken) {
      return res.status(403).json({ error: "Force regeneration not allowed" });
    }
  }

  if (!supabaseUrl || !supabaseServiceKey) {
    return res.status(500).json({ error: "Supabase not configured" });
  }
  if (!openaiApiKey) {
    return res.status(500).json({ error: "OpenAI not configured" });
  }

  try {
    const selectFields = [
      "id",
      "status",
      "business_type",
      "other_business_type",
      "team_size",
      "frictions",
      "process_management",
      "priority_level",
      "improvement_goal",
      "email",
      "meta",
      "report_md",
      "report_version",
      "report_inputs_hash",
    ].join(",");

    const lookup = await fetch(
      `${supabaseUrl}/rest/v1/diagnosticos?id=eq.${encodeURIComponent(diagnosticId)}&select=${encodeURIComponent(selectFields)}`,
      {
        headers: {
          apikey: supabaseServiceKey,
          Authorization: `Bearer ${supabaseServiceKey}`,
          "Content-Type": "application/json",
        },
      }
    );

    if (!lookup.ok) {
      const errorBody = await lookup.text();
      return res.status(500).json({ error: "Fetch failed", details: errorBody });
    }

    const rows = await lookup.json();
    const record = rows?.[0];
    if (!record) {
      return res.status(404).json({ error: "Diagnostic not found" });
    }

    if (record.status !== "completed") {
      return res.status(400).json({ error: "Diagnostic not completed" });
    }

    if (!record.email) {
      return res.status(400).json({ error: "Email required for completed diagnostic" });
    }

    let safeMeta = record.meta && typeof record.meta === "object" ? record.meta : {};

    const inputData = {
      business_type: record.business_type ?? null,
      other_business_type: record.other_business_type ?? null,
      team_size: record.team_size ?? null,
      frictions: Array.isArray(record.frictions) ? record.frictions : [],
      process_management: record.process_management ?? null,
      priority_level: record.priority_level ?? null,
      improvement_goal: record.improvement_goal ?? null,
    };

    const humanMap = {
      business_type: {
        services: "Servicios profesionales",
        ecommerce: "Ecommerce",
        academy: "Academia / formación",
        agency: "Estudio creativo / agencia",
        local: "Restaurante / negocio local",
        other: "Otro tipo de negocio",
      },
      team_size: {
        solo: "Solo una persona",
        "2_5": "2 a 5 personas",
        "6_15": "6 a 15 personas",
        "16_50": "16 a 50 personas",
        "50_plus": "Más de 50 personas",
      },
      frictions: {
        repetitive_tasks: "Tareas repetitivas",
        client_leads: "Gestión de clientes/leads",
        sales_followup: "Seguimiento de oportunidades",
        messy_data: "Información y datos desordenados",
        internal_comms: "Comunicación interna",
        support: "Soporte o incidencias",
      },
      process_management: {
        manual: "Todo es bastante manual",
        disconnected_tools: "Varias herramientas sin conexión entre ellas",
        sheets: "Hojas de cálculo",
        specific_software: "Software específico",
        well_setup: "Sistema bastante bien montado",
      },
      priority_level: {
        urgent: "Es muy urgente",
        important: "Es importante, pero no crítico",
        exploring: "Lo estoy explorando",
        info_only: "Solo quiere informarse",
      },
      improvement_goal: {
        save_time: "Ahorrar tiempo en el día a día",
        more_control: "Tener más control y visibilidad",
        scale_without_hiring: "Escalar sin contratar más",
        reduce_errors: "Reducir errores y olvidos",
        sell_better: "Mejorar conversión y no perder oportunidades",
        all: "Todo lo anterior",
      },
    };

    const styleSeed = String(diagnosticId).slice(-6);

    const cleanText = (value) => {
      const text = typeof value === "string" ? value.trim() : "";
      return text ? text : "no se ha indicado";
    };

    const mapValue = (map, value) => (value && map[value] ? map[value] : "no se ha indicado");
    const mapArray = (map, values) => {
      if (!Array.isArray(values) || values.length === 0) return ["no se ha indicado"];
      const mapped = values.map((item) => map[item]).filter(Boolean);
      return mapped.length ? mapped : ["no se ha indicado"];
    };

    const humanData = {
      business_type: mapValue(humanMap.business_type, inputData.business_type),
      other_business_type:
        inputData.business_type === "other" ? cleanText(inputData.other_business_type) : "no se ha indicado",
      team_size: mapValue(humanMap.team_size, inputData.team_size),
      frictions: mapArray(humanMap.frictions, inputData.frictions),
      process_management: mapValue(humanMap.process_management, inputData.process_management),
      priority_level: mapValue(humanMap.priority_level, inputData.priority_level),
      improvement_goal: mapValue(humanMap.improvement_goal, inputData.improvement_goal),
    };

    const reportInputsHash = crypto
      .createHash("sha256")
      .update(`${JSON.stringify(inputData)}|${reportVersion}`)
      .digest("hex");

    const sendClientEmail = async ({ reportText }) => {
      const resendApiKey = process.env.RESEND_API_KEY;
      const resendFrom = process.env.RESEND_FROM;

      if (!resendApiKey || !resendFrom) {
        return { ok: false, skipped: true, reason: "Email not configured" };
      }

      if (!record.email) {
        return { ok: false, skipped: true, reason: "No client email" };
      }

      if (safeMeta.report_email_sent_at && !force) {
        return { ok: true, skipped: true, reason: "already sent", meta: safeMeta };
      }

      const subject = "Tu diagnóstico — GNERAI";
      const text = [
        "Gracias por completar el diagnóstico de GNERAI.",
        "Te enviamos el informe completo a este correo.",
        "Si no lo ves en la bandeja principal, revisa spam o promociones.",
        "",
        "Aquí tienes tu informe:",
        "",
        reportText || "",
      ].join("\n");

      const html = `
        <div style="font-family: 'Manrope', Arial, Helvetica, sans-serif; line-height: 1.6; color: #f5f7ff; background: #0b0f1a; padding: 32px;">
          <div style="max-width: 640px; margin: 0 auto; background: #111827; border-radius: 18px; padding: 24px; border: 1px solid #1f2937;">
            <div style="display:flex; align-items:center; gap:12px; margin-bottom: 16px;">
              <div style="width: 40px; height: 40px; border-radius: 10px; background:#2f80ff; color:#ffffff; display:flex; align-items:center; justify-content:center; font-weight:700;">G</div>
              <div>
                <div style="font-size: 12px; letter-spacing: 0.12em; text-transform: uppercase; color:#a5b4fc;">GNERAI</div>
                <div style="font-size: 20px; font-weight: 700;">Tu diagnóstico está listo</div>
              </div>
            </div>
            <p style="margin: 0 0 12px; color:#e5e7eb;">Gracias por completar el diagnóstico. Te enviamos el informe completo a este correo.</p>
            <p style="margin: 0 0 16px; color:#94a3b8; font-size: 0.95rem;">Si no lo ves en la bandeja principal, revisa spam o promociones.</p>
            <div style="background:#0b1220; border:1px solid #1f2937; border-radius: 12px; padding: 16px;">
              <pre style="white-space: pre-wrap; margin:0; color:#e5e7eb; font-size: 13px;">${escapeHtml(
                reportText || ""
              )}</pre>
            </div>
          </div>
        </div>
      `;

      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: resendFrom,
          to: [record.email],
          subject,
          text,
          html,
        }),
      });

      if (!response.ok) {
        const errorBody = await response.text();
        return { ok: false, error: errorBody };
      }

      const sentAt = new Date().toISOString();
      const nextMeta = {
        ...safeMeta,
        report_ack: true,
        report_ack_at: sentAt,
        report_email_sent_at: sentAt,
        report_email_sent_to: record.email,
        next_step: "report",
      };

      const save = await fetch(
        `${supabaseUrl}/rest/v1/diagnosticos?id=eq.${encodeURIComponent(diagnosticId)}`,
        {
          method: "PATCH",
          headers: {
            apikey: supabaseServiceKey,
            Authorization: `Bearer ${supabaseServiceKey}`,
            "Content-Type": "application/json",
            Prefer: "return=minimal",
          },
          body: JSON.stringify({ meta: nextMeta }),
        }
      );

      if (!save.ok) {
        const errorBody = await save.text();
        console.error("Client email meta update failed", errorBody);
      }

      return { ok: true, meta: nextMeta };
    };

    const sendAdminEmail = async ({ reportText, cached }) => {
      const resendApiKey = process.env.RESEND_API_KEY;
      const resendFrom = process.env.RESEND_FROM;
      const resendTo = process.env.RESEND_TO || "info@gnerai.com";

      if (!resendApiKey || !resendFrom) {
        return { ok: false, skipped: true, reason: "Email not configured" };
      }

      if (safeMeta.admin_report_sent_at && !force) {
        return { ok: true, skipped: true, reason: "already sent" };
      }

      const frictionsText = Array.isArray(humanData.frictions)
        ? humanData.frictions.join(", ")
        : humanData.frictions;
      const clientStatus = safeMeta.report_email_sent_at
        ? `sí (${safeMeta.report_email_sent_at})`
        : "no";
      const segmentLabel = safeMeta.segment || "no se ha indicado";
      const nextStepMap = {
        hot: "Validar el plan (sesión estratégica)",
        warm: "Solicitar propuesta orientativa",
        cold: "Recibir informe completo",
      };
      const nextStep = nextStepMap[segmentLabel] || "no se ha indicado";

      const summaryRows = [
        ["Email", record.email || "no se ha indicado"],
        ["Puntuación total", safeMeta.score_total ?? "no se ha indicado"],
        ["Segmento", segmentLabel],
        ["Tipo de lead", segmentLabel],
        ["Siguiente paso recomendado", nextStep],
        ["Tipo de negocio", humanData.business_type],
        ["Otro tipo de negocio", humanData.other_business_type],
        ["Equipo", humanData.team_size],
        ["Fricciones", frictionsText || "no se ha indicado"],
        ["Gestión de procesos", humanData.process_management],
        ["Prioridad", humanData.priority_level],
        ["Objetivo", humanData.improvement_goal],
        ["Diagnóstico ID", record.id],
        ["Reporte versión", reportVersion],
        ["Reporte hash", reportInputsHash],
        ["Reporte cacheado", cached ? "sí" : "no"],
        ["Email cliente enviado", clientStatus],
      ];

      const summaryText = summaryRows
        .map(([label, value]) => `${label}: ${value}`)
        .join("\n");
      const summaryHtml = summaryRows
        .map(
          ([label, value]) =>
            `<li><strong>${escapeHtml(label)}:</strong> ${escapeHtml(String(value))}</li>`
        )
        .join("");

      const subject = `Nuevo diagnóstico — ${segmentLabel} (${safeMeta.score_total ?? "sin-score"})`;
      const text = [
        "Nuevo diagnóstico generado",
        "",
        summaryText,
        "",
        "Informe (Markdown):",
        reportText || "",
      ].join("\n");

      const html = `
        <div style="font-family: 'Segoe UI', Arial, Helvetica, sans-serif; line-height: 1.6; color: #111; background:#f3f5f8; padding: 24px;">
          <div style="max-width: 720px; margin: 0 auto; background: #ffffff; border-radius: 16px; padding: 24px; border: 1px solid #e7e9ee;">
            <div style="display:flex; align-items:center; gap:12px; margin-bottom: 16px;">
              <div style="width: 36px; height: 36px; border-radius: 10px; background:#111; color:#fff; display:flex; align-items:center; justify-content:center; font-weight:700;">G</div>
              <div>
                <div style="font-size: 12px; letter-spacing: 0.12em; text-transform: uppercase; color:#6b7280;">GNERAI</div>
                <div style="font-size: 20px; font-weight: 700;">Nuevo diagnóstico generado</div>
              </div>
            </div>

            <div style="display:flex; gap:12px; flex-wrap:wrap; margin-bottom: 16px;">
              <div style="flex:1 1 180px; background:#f8fafc; border:1px solid #e7e9ee; border-radius:12px; padding:12px;">
                <div style="font-size:12px; color:#6b7280;">Puntuación total</div>
                <div style="font-size:20px; font-weight:700;">${escapeHtml(String(safeMeta.score_total ?? "no se ha indicado"))}</div>
              </div>
              <div style="flex:1 1 180px; background:#f8fafc; border:1px solid #e7e9ee; border-radius:12px; padding:12px;">
                <div style="font-size:12px; color:#6b7280;">Segmento</div>
                <div style="font-size:20px; font-weight:700; text-transform:uppercase;">${escapeHtml(segmentLabel)}</div>
              </div>
              <div style="flex:1 1 220px; background:#f8fafc; border:1px solid #e7e9ee; border-radius:12px; padding:12px;">
                <div style="font-size:12px; color:#6b7280;">Siguiente paso</div>
                <div style="font-size:16px; font-weight:600;">${escapeHtml(nextStep)}</div>
              </div>
            </div>

            <h3 style="margin: 16px 0 8px; font-size: 16px;">Resumen del lead</h3>
            <ul style="padding-left: 18px; margin: 0 0 16px;">
              ${summaryHtml}
            </ul>

            <h3 style="margin: 16px 0 8px; font-size: 16px;">Informe enviado al cliente</h3>
            <pre style="white-space: pre-wrap; background: #f6f6f6; padding: 12px; border-radius: 12px; border: 1px solid #e5e7eb; font-size: 13px;">${escapeHtml(
              reportText || ""
            )}</pre>
          </div>
        </div>
      `;

      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: resendFrom,
          to: [resendTo],
          subject,
          text,
          html,
        }),
      });

      if (!response.ok) {
        const errorBody = await response.text();
        return { ok: false, error: errorBody };
      }

      const nextMeta = {
        ...safeMeta,
        admin_report_sent_at: new Date().toISOString(),
        admin_report_sent_to: resendTo,
      };

      const save = await fetch(
        `${supabaseUrl}/rest/v1/diagnosticos?id=eq.${encodeURIComponent(diagnosticId)}`,
        {
          method: "PATCH",
          headers: {
            apikey: supabaseServiceKey,
            Authorization: `Bearer ${supabaseServiceKey}`,
            "Content-Type": "application/json",
            Prefer: "return=minimal",
          },
          body: JSON.stringify({ meta: nextMeta }),
        }
      );

      if (!save.ok) {
        const errorBody = await save.text();
        console.error("Admin email meta update failed", errorBody);
      }

      return { ok: true };
    };

    if (
      record.report_md &&
      String(record.report_md).trim().length > 0 &&
      record.report_version === reportVersion &&
      record.report_inputs_hash === reportInputsHash &&
      !force
    ) {
      const cachedReport = normalizeReportText(record.report_md);
      if (cachedReport && cachedReport !== record.report_md) {
        await fetch(
          `${supabaseUrl}/rest/v1/diagnosticos?id=eq.${encodeURIComponent(diagnosticId)}`,
          {
            method: "PATCH",
            headers: {
              apikey: supabaseServiceKey,
              Authorization: `Bearer ${supabaseServiceKey}`,
              "Content-Type": "application/json",
              Prefer: "return=minimal",
            },
            body: JSON.stringify({ report_md: cachedReport }),
          }
        );
      }
      try {
        const clientResult = await sendClientEmail({ reportText: cachedReport });
        if (clientResult && clientResult.meta) {
          safeMeta = clientResult.meta;
        } else if (clientResult && clientResult.ok === false && !clientResult.skipped) {
          console.error("Client email failed", clientResult.error);
        }
      } catch (error) {
        console.error("Client email failed", error);
      }
      try {
        const adminResult = await sendAdminEmail({ reportText: cachedReport, cached: true });
        if (adminResult && adminResult.ok === false && !adminResult.skipped) {
          console.error("Admin email failed", adminResult.error);
        }
      } catch (error) {
        console.error("Admin email failed", error);
      }
      return res.status(200).json({ report_md: cachedReport, cached: true, meta: safeMeta });
    }

    const prompt = [
      "inputData (JSON):",
      JSON.stringify(inputData),
      "",
      "humanMap (JSON):",
      JSON.stringify(humanMap),
      "",
      "humanData (JSON, ya mapeado):",
      JSON.stringify(humanData),
      "",
      `styleSeed: ${styleSeed}`,
    ].join("\n");

    const instructions = [
      "Eres un consultor de operaciones. Redacta un informe en Markdown.",
      "Usa EXCLUSIVAMENTE los datos proporcionados en inputData/humanData.",
      "No inventes números ni hechos. Si falta info, escribe exactamente: \"no se ha indicado\".",
      "No uses HTML ni etiquetas. Responde solo en Markdown.",
      "Hazlo más trabajado y explicativo: 4-6 frases por sección (excepto recomendaciones).",
      "En recomendaciones: 3 acciones en lista numerada, 1-2 frases cada una, no técnicas.",
      "No menciones precios, ventas, llamadas ni promesas.",
      "No uses códigos; usa los textos humanos.",
      "Mantén EXACTAMENTE esta estructura y títulos (en este orden):",
      "## Resumen ejecutivo",
      "## Perfil del negocio",
      "## Fricciones detectadas",
      "## Impacto operativo probable",
      "## Oportunidades de optimización",
      "## Recomendaciones inmediatas (3 acciones, no técnicas)",
      "## Nota de alcance",
      "Puedes variar la redacción y sinónimos usando styleSeed para que el informe no sea repetitivo, pero el contenido debe ser fiel.",
      "No menciones que eres un modelo. Responde solo con el Markdown final.",
    ].join("\n");

    const aiResponse = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openaiApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: openaiModel,
        instructions,
        input: prompt,
        temperature: 0.6,
      }),
    });

    if (!aiResponse.ok) {
      const errorBody = await aiResponse.text();
      return res.status(500).json({ error: "OpenAI failed", details: errorBody });
    }

    const aiData = await aiResponse.json();
    const outputText =
      aiData.output_text ||
      (Array.isArray(aiData.output)
        ? aiData.output
            .flatMap((item) => item.content || [])
            .filter((content) => content.type === "output_text")
            .map((content) => content.text)
            .join("\n")
        : "");

    if (!outputText) {
      return res.status(500).json({ error: "Empty OpenAI response" });
    }
    const cleanOutput = normalizeReportText(outputText);

    const save = await fetch(`${supabaseUrl}/rest/v1/diagnosticos?id=eq.${encodeURIComponent(diagnosticId)}`, {
      method: "PATCH",
      headers: {
        apikey: supabaseServiceKey,
        Authorization: `Bearer ${supabaseServiceKey}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        report_md: cleanOutput,
        report_generated_at: new Date().toISOString(),
        report_version: reportVersion,
        report_inputs_hash: reportInputsHash,
      }),
    });

    if (!save.ok) {
      const errorBody = await save.text();
      return res.status(500).json({ error: "Save failed", details: errorBody });
    }

    try {
      const clientResult = await sendClientEmail({ reportText: cleanOutput });
      if (clientResult && clientResult.meta) {
        safeMeta = clientResult.meta;
      } else if (clientResult && clientResult.ok === false && !clientResult.skipped) {
        console.error("Client email failed", clientResult.error);
      }
    } catch (error) {
      console.error("Client email failed", error);
    }

    try {
      const adminResult = await sendAdminEmail({ reportText: cleanOutput, cached: false });
      if (adminResult && adminResult.ok === false && !adminResult.skipped) {
        console.error("Admin email failed", adminResult.error);
      }
    } catch (error) {
      console.error("Admin email failed", error);
    }

    return res.status(200).json({ report_md: cleanOutput, cached: false, meta: safeMeta });
  } catch (error) {
    return res.status(500).json({ error: "Report failed" });
  }
});

app.post("/api/diagnostics/send-report", async (req, res) => {
  const { diagnostic_id: diagnosticId } = req.body || {};

  if (!diagnosticId) {
    return res.status(400).json({ error: "Missing diagnostic_id" });
  }

  if (!checkRateLimit(req)) {
    return res.status(429).json({ error: "Rate limit exceeded" });
  }

  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidPattern.test(String(diagnosticId))) {
    return res.status(400).json({ error: "Invalid diagnostic_id" });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const resendApiKey = process.env.RESEND_API_KEY;
  const resendFrom = process.env.RESEND_FROM;

  if (!supabaseUrl || !supabaseServiceKey) {
    return res.status(500).json({ error: "Supabase not configured" });
  }
  if (!resendApiKey || !resendFrom) {
    return res.status(500).json({ error: "Email not configured" });
  }

  try {
    const selectFields = [
      "id",
      "status",
      "email",
      "report_md",
      "report_version",
      "report_inputs_hash",
      "meta",
    ].join(",");

    const lookup = await fetch(
      `${supabaseUrl}/rest/v1/diagnosticos?id=eq.${encodeURIComponent(diagnosticId)}&select=${encodeURIComponent(selectFields)}`,
      {
        headers: {
          apikey: supabaseServiceKey,
          Authorization: `Bearer ${supabaseServiceKey}`,
          "Content-Type": "application/json",
        },
      }
    );

    if (!lookup.ok) {
      const errorBody = await lookup.text();
      return res.status(500).json({ error: "Fetch failed", details: errorBody });
    }

    const rows = await lookup.json();
    const record = rows?.[0];
    if (!record) {
      return res.status(404).json({ error: "Diagnostic not found" });
    }

    if (record.status !== "completed") {
      return res.status(400).json({ error: "Diagnostic not completed" });
    }

    if (!record.email) {
      return res.status(400).json({ error: "Email required for completed diagnostic" });
    }

    if (!record.report_md || String(record.report_md).trim().length === 0) {
      return res.status(400).json({ error: "Report not generated" });
    }

    const reportText = normalizeReportText(record.report_md);
    if (reportText && reportText !== record.report_md) {
      try {
        await fetch(`${supabaseUrl}/rest/v1/diagnosticos?id=eq.${encodeURIComponent(diagnosticId)}`, {
          method: "PATCH",
          headers: {
            apikey: supabaseServiceKey,
            Authorization: `Bearer ${supabaseServiceKey}`,
            "Content-Type": "application/json",
            Prefer: "return=minimal",
          },
          body: JSON.stringify({ report_md: reportText }),
        });
      } catch (error) {
        console.error("Report sanitize update failed", error);
      }
    }

    const safeMeta = record.meta && typeof record.meta === "object" ? record.meta : {};
    if (safeMeta.report_email_sent_at) {
      return res.status(200).json({ ok: true, already_sent: true, meta: safeMeta });
    }

    const subject = "Tu diagnóstico — GNERAI";
    const text = [
      "Gracias por completar el diagnóstico de GNERAI.",
      "Te enviamos el informe completo a este correo.",
      "Si no lo ves en la bandeja principal, revisa spam o promociones.",
      "",
      "Aquí tienes tu informe:",
      "",
      reportText,
    ].join("\n");

    const html = `
      <div style="font-family: 'Manrope', Arial, Helvetica, sans-serif; line-height: 1.6; color: #f5f7ff; background: #0b0f1a; padding: 32px;">
        <div style="max-width: 640px; margin: 0 auto; background: #111827; border-radius: 18px; padding: 24px; border: 1px solid #1f2937;">
          <div style="display:flex; align-items:center; gap:12px; margin-bottom: 16px;">
            <div style="width: 40px; height: 40px; border-radius: 10px; background:#2f80ff; color:#ffffff; display:flex; align-items:center; justify-content:center; font-weight:700;">G</div>
            <div>
              <div style="font-size: 12px; letter-spacing: 0.12em; text-transform: uppercase; color:#a5b4fc;">GNERAI</div>
              <div style="font-size: 20px; font-weight: 700;">Tu diagnóstico está listo</div>
            </div>
          </div>
          <p style="margin: 0 0 12px; color:#e5e7eb;">Gracias por completar el diagnóstico. Te enviamos el informe completo a este correo.</p>
          <p style="margin: 0 0 16px; color:#94a3b8; font-size: 0.95rem;">Si no lo ves en la bandeja principal, revisa spam o promociones.</p>
          <div style="background:#0b1220; border:1px solid #1f2937; border-radius: 12px; padding: 16px;">
            <pre style="white-space: pre-wrap; margin:0; color:#e5e7eb; font-size: 13px;">${escapeHtml(
              reportText
            )}</pre>
          </div>
        </div>
      </div>
    `;

    const send = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: resendFrom,
        to: [record.email],
        subject,
        text,
        html,
      }),
    });

    if (!send.ok) {
      const errorBody = await send.text();
      return res.status(500).json({ error: "Send failed", details: errorBody });
    }

    const sentAt = new Date().toISOString();
    const nextMeta = {
      ...safeMeta,
      report_ack: true,
      report_ack_at: sentAt,
      report_email_sent_at: sentAt,
      report_email_sent_to: record.email,
      next_step: "report",
    };

    const save = await fetch(
      `${supabaseUrl}/rest/v1/diagnosticos?id=eq.${encodeURIComponent(diagnosticId)}`,
      {
        method: "PATCH",
        headers: {
          apikey: supabaseServiceKey,
          Authorization: `Bearer ${supabaseServiceKey}`,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify({ meta: nextMeta }),
      }
    );

    if (!save.ok) {
      const errorBody = await save.text();
      console.error("Report email meta update failed", errorBody);
    }

    return res.status(200).json({ ok: true, meta: nextMeta });
  } catch (error) {
    return res.status(500).json({ error: "Report send failed" });
  }
});

app.get("*", (req, res) => {
  const filePathDist = path.join(distPath, req.path);
  if (fs.existsSync(filePathDist) && fs.statSync(filePathDist).isFile()) {
    return res.sendFile(filePathDist);
  }
  const filePathRoot = path.join(rootPath, req.path);
  if (fs.existsSync(filePathRoot) && fs.statSync(filePathRoot).isFile()) {
    return res.sendFile(filePathRoot);
  }
  const fallbackRoot = path.join(rootPath, "index.html");
  const fallbackDist = path.join(distPath, "index.html");
  if (fs.existsSync(fallbackRoot)) {
    return res.sendFile(fallbackRoot);
  }
  return res.sendFile(fallbackDist);
});

app.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});
