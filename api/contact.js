export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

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
}
