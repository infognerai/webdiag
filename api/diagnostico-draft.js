export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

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
}
