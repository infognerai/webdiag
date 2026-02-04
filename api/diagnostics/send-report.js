const rateLimitWindowMs = 10 * 60 * 1000;
const rateLimitMax = 10;
const rateBuckets = new Map();

const getClientIp = (req) => {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length > 0) {
    return forwarded.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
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
    .replace(/&quot;/g, "\"")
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

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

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
}
