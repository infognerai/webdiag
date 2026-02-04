import { createHash } from "crypto";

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
  const rulesHash = createHash("sha256")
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
}
