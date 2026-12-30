const crypto = require("crypto");
const axios = require("axios");
const { QueryTypes } = require("sequelize");
const { dbname } = require("./dbconfig");

const SEVEN_DAYS_SEC = 7 * 24 * 60 * 60;
const MAX_ATTEMPTS = 5;

const META_STAGES = {
  LEAD: "LEAD",
  CONTACTED: "CONTACTED",
  QUALIFIED: "QUALIFIED",
  DEMO_BOOKED: "DEMO_BOOKED",
  WON: "CONVERTED",
  DISQUALIFIED: "BAD",
};

const POSITIVE_FUNNEL = [
  META_STAGES.LEAD,
  META_STAGES.CONTACTED,
  META_STAGES.QUALIFIED,
  META_STAGES.DEMO_BOOKED,
  META_STAGES.WON,
];

const NUMERIC_STATUS_TO_META_STAGE = {
  0: META_STAGES.LEAD,
  2: META_STAGES.CONTACTED,
  7: META_STAGES.CONTACTED,
  3: META_STAGES.QUALIFIED,
  10: META_STAGES.DEMO_BOOKED,
  4: META_STAGES.DEMO_BOOKED,
  1: META_STAGES.WON,
  5: META_STAGES.WON,
  6: META_STAGES.DISQUALIFIED,
  8: META_STAGES.DISQUALIFIED,
};

const LABEL_TO_META_STAGE = {
  new: META_STAGES.LEAD,
  lead: META_STAGES.LEAD,
  contacted: META_STAGES.CONTACTED,
  busy: META_STAGES.CONTACTED,
  "no answer": META_STAGES.CONTACTED,
  "not picked": META_STAGES.CONTACTED,
  "call back": META_STAGES.CONTACTED,
  interested: META_STAGES.QUALIFIED,
  qualified: META_STAGES.QUALIFIED,
  shortlisted: META_STAGES.DEMO_BOOKED,
  "demo scheduled": META_STAGES.DEMO_BOOKED,
  "demo booked": META_STAGES.DEMO_BOOKED,
  "demo done": META_STAGES.DEMO_BOOKED,
  demobooked: META_STAGES.DEMO_BOOKED,
  demo_booked: META_STAGES.DEMO_BOOKED,
  "quotation sent": META_STAGES.WON,
  proposal: META_STAGES.WON,
  negotiation: META_STAGES.WON,
  won: META_STAGES.WON,
  converted: META_STAGES.WON,
  lost: META_STAGES.DISQUALIFIED,
  junk: META_STAGES.DISQUALIFIED,
  "not a dealer": META_STAGES.DISQUALIFIED,
  "wrong number": META_STAGES.DISQUALIFIED,
  disqualified: META_STAGES.DISQUALIFIED,
  bad: META_STAGES.DISQUALIFIED,
};

let isCapiRetryRunning = false;

/**
 * Parse Meta webhook JSON without losing precision on 12+ digit numeric IDs.
 */
function parseMetaJson(raw) {
  if (typeof raw !== "string") {
    return raw && typeof raw === "object" ? raw : {};
  }
  const safe = raw.replace(
    /"(leadgen_id|page_id|form_id|ad_id|adgroup_id|id)"\s*:\s*(\d{12,})/g,
    '"$1":"$2"'
  );
  return JSON.parse(safe);
}

/**
 * Verify Meta webhook X-Hub-Signature-256 header using META_APP_SECRET.
 */
function verifyMetaSignature(rawBody, signatureHeader) {
  const secret = process.env.META_APP_SECRET;
  if (!secret) {
    return { valid: false, reason: "META_APP_SECRET is not configured" };
  }
  if (!rawBody || !signatureHeader) {
    return { valid: false, reason: "Missing raw body or x-hub-signature-256 header" };
  }
  const expected =
    "sha256=" +
    crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");

  const sigBuf = Buffer.from(String(signatureHeader), "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) {
    return { valid: false, reason: "Signature length mismatch" };
  }
  const matched = crypto.timingSafeEqual(sigBuf, expBuf);
  return matched ? { valid: true } : { valid: false, reason: "Signature mismatch" };
}

/**
 * Strip optional CSV prefix (e.g. "l:123456...") from Meta Lead ID.
 */
function cleanMetaLeadId(rawId) {
  if (rawId === null || rawId === undefined) return null;
  const cleaned = String(rawId).trim().replace(/^l:/i, "");
  return cleaned || null;
}

/**
 * Map CRM numeric or string status to one of Meta's 6 fixed CRM stages.
 */
function mapStatusToMetaStage(statusVal) {
  if (statusVal === null || statusVal === undefined || statusVal === "") {
    return null;
  }
  const num = Number(statusVal);
  if (!Number.isNaN(num) && Object.prototype.hasOwnProperty.call(NUMERIC_STATUS_TO_META_STAGE, num)) {
    return NUMERIC_STATUS_TO_META_STAGE[num];
  }
  const key = String(statusVal).trim().toLowerCase();
  return LABEL_TO_META_STAGE[key] || null;
}

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function normalizePhoneForMeta(phone) {
  if (!phone) return "";
  let digits = String(phone).replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length === 10) {
    digits = "91" + digits;
  }
  return digits;
}

/**
 * Send a single CRM stage event to Meta Conversions API.
 */
async function sendStage({ metaLeadId, stage, eventTimeUnix, phone, email }) {
  const pixelId = process.env.META_PIXEL_ID;
  const token = process.env.META_CAPI_TOKEN;
  const graphVersion = process.env.META_GRAPH_VERSION || "v22.0";
  const testCode = process.env.META_TEST_EVENT_CODE;

  if (!pixelId || !token) {
    const err = new Error("META_PIXEL_ID or META_CAPI_TOKEN is missing");
    err.httpStatus = 400;
    throw err;
  }

  const userData = {};
  const normPhone = normalizePhoneForMeta(phone);
  if (normPhone) {
    userData.ph = [sha256Hex(normPhone)];
  }
  if (email && String(email).trim()) {
    userData.em = [sha256Hex(String(email).trim().toLowerCase())];
  }

  const cleanLeadId = cleanMetaLeadId(metaLeadId);
  const hasNumericLeadId = Boolean(cleanLeadId && /^\d+$/.test(cleanLeadId));
  if (!hasNumericLeadId && Object.keys(userData).length === 0) {
    const err = new Error("No lead_id, phone, or email available for Meta CAPI match");
    err.httpStatus = 400;
    throw err;
  }

  const payloadObj = {
    data: [
      {
        event_name: stage,
        event_time: Number(eventTimeUnix),
        action_source: "system_generated",
        user_data: userData,
        custom_data: {
          event_source: "crm",
          lead_event_source: "AUTO-VYN ERP CRM",
        },
      },
    ],
    ...(testCode ? { test_event_code: testCode } : {}),
  };

  let bodyJson = JSON.stringify(payloadObj);
  // Insert raw digits without quotes so 15-17 digit lead_id stays an exact JSON number
  if (hasNumericLeadId) {
    const comma = Object.keys(userData).length > 0 ? "," : "";
    bodyJson = bodyJson.replace(
      '"user_data":{',
      `"user_data":{"lead_id":${cleanLeadId}${comma}`
    );
  }

  const url = `https://graph.facebook.com/${graphVersion}/${pixelId}/events?access_token=${encodeURIComponent(token)}`;

  try {
    const res = await axios.post(url, bodyJson, {
      headers: { "Content-Type": "application/json" },
      timeout: 8000,
    });
    return {
      events_received: res.data?.events_received || 0,
      fbtrace_id: res.data?.fbtrace_id || null,
    };
  } catch (axiosErr) {
    const status = axiosErr?.response?.status || 500;
    const msg =
      axiosErr?.response?.data?.error?.message ||
      axiosErr?.message ||
      `HTTP ${status}`;
    const err = new Error(msg);
    err.httpStatus = status;
    throw err;
  }
}

function isDuplicateKeyError(err) {
  const code = err?.original?.number || err?.parent?.number;
  return code === 2601 || code === 2627 || /UX_meta_capi_events_lead_event|duplicate key/i.test(err?.message || "");
}

async function insertAndDispatchSingleStage(
  sequelize,
  { leadUtd, metaLeadId, stageName, eventTimeUnix, phone, email }
) {
  let insertedEvent = null;
  try {
    const rows = await sequelize.query(
      `IF NOT EXISTS (
         SELECT 1 FROM dbo.meta_capi_events WITH (UPDLOCK, HOLDLOCK)
         WHERE lead_id = :leadId AND event_name = :eventName
       )
       BEGIN
         INSERT INTO dbo.meta_capi_events (lead_id, event_name, event_time, status, attempts, CREATED_AT)
         OUTPUT INSERTED.UTD
         VALUES (:leadId, :eventName, :eventTime, NULL, 0, GETDATE());
       END`,
      {
        replacements: {
          leadId: Number(leadUtd),
          eventName: stageName,
          eventTime: eventTimeUnix,
        },
        type: QueryTypes.SELECT,
      }
    );
    insertedEvent = rows && rows[0] ? rows[0] : null;
  } catch (insErr) {
    if (isDuplicateKeyError(insErr)) {
      return { skipped: true, reason: "Stage already recorded for this lead" };
    }
    console.error(`[META-CAPI] Outbox insert error (lead=${leadUtd}, stage=${stageName}):`, insErr.message);
    return { skipped: false, error: insErr.message };
  }

  if (!insertedEvent?.UTD) {
    return { skipped: true, reason: "No outbox row created" };
  }

  return await dispatchOutboxRow(sequelize, {
    eventUtd: insertedEvent.UTD,
    leadUtd,
    metaLeadId,
    stage: stageName,
    eventTimeUnix,
    phone,
    email,
    currentAttempts: 0,
  });
}

/**
 * Record stage in Meta_Lead_Tbl + meta_capi_events (NULL=pending, 1=sent, 0=failed) and send immediately.
 * For positive funnel stages, ensures any skipped prior funnel stages are also recorded in order.
 */
async function recordAndSendStage(sequelize, { leadUtd, metaLeadId, stage, phone, email, changedAt }) {
  if (!sequelize || !leadUtd || !stage) {
    return { skipped: true, reason: "Missing sequelize, leadUtd, or stage" };
  }

  const rawStageKey = String(stage).trim().toLowerCase();
  const normalizedStage = LABEL_TO_META_STAGE[rawStageKey] || String(stage).trim().toUpperCase();
  const changedDate = changedAt instanceof Date ? changedAt : new Date();
  const baseEventTimeUnix = Math.floor(changedDate.getTime() / 1000);

  // 1. Best-effort update on Meta_Lead_Tbl (lead_stage, stage_changed_at)
  try {
    await sequelize.query(
      `UPDATE dbo.Meta_Lead_Tbl
       SET lead_stage = :stage, stage_changed_at = GETDATE()
       WHERE UTD = :leadUtd`,
      {
        replacements: { stage: normalizedStage, leadUtd: Number(leadUtd) },
        type: QueryTypes.UPDATE,
      }
    );
  } catch (colErr) {
    console.warn(`[META-CAPI] Meta_Lead_Tbl stage update skipped for UTD=${leadUtd}:`, colErr.message);
  }

  // 2. Determine ordered stages (include skipped prior positive stages, never for DISQUALIFIED)
  const funnelIdx = POSITIVE_FUNNEL.indexOf(normalizedStage);
  const stagesToSend = funnelIdx > 0 ? POSITIVE_FUNNEL.slice(0, funnelIdx + 1) : [normalizedStage];

  let lastResult = { skipped: true };
  for (let i = 0; i < stagesToSend.length; i += 1) {
    const stageName = stagesToSend[i];
    const stageTimeUnix = baseEventTimeUnix - (stagesToSend.length - 1 - i);
    lastResult = await insertAndDispatchSingleStage(sequelize, {
      leadUtd,
      metaLeadId,
      stageName,
      eventTimeUnix: stageTimeUnix,
      phone,
      email,
    });
  }

  return lastResult;
}

async function dispatchOutboxRow(
  sequelize,
  { eventUtd, leadUtd, metaLeadId, stage, eventTimeUnix, phone, email, currentAttempts }
) {
  try {
    const result = await sendStage({
      metaLeadId,
      stage,
      eventTimeUnix,
      phone,
      email,
    });

    await sequelize.query(
      `UPDATE dbo.meta_capi_events
       SET status = 1,
           fbtrace_id = :fbtraceId,
           sent_at = GETDATE(),
           last_error = NULL
       WHERE UTD = :eventUtd`,
      {
        replacements: {
          fbtraceId: result.fbtrace_id,
          eventUtd,
        },
        type: QueryTypes.UPDATE,
      }
    );

    console.log(
      `[META-CAPI] Sent event=${stage} lead_utd=${leadUtd} fbtrace_id=${result.fbtrace_id}`
    );
    return { sent: true, fbtrace_id: result.fbtrace_id };
  } catch (err) {
    const nextAttempts = Number(currentAttempts || 0) + 1;
    const isClientDataError = err.httpStatus >= 400 && err.httpStatus < 500;
    const markFailed = isClientDataError || nextAttempts >= MAX_ATTEMPTS;
    const errMsg = String(err.message || "Unknown CAPI error").slice(0, 500);

    await sequelize.query(
      `UPDATE dbo.meta_capi_events
       SET status = :nextStatus,
           attempts = :nextAttempts,
           last_error = :errMsg
       WHERE UTD = :eventUtd`,
      {
        replacements: {
          nextStatus: markFailed ? 0 : null,
          nextAttempts,
          errMsg,
          eventUtd,
        },
        type: QueryTypes.UPDATE,
      }
    );

    console.error(
      `[META-CAPI] Failed event=${stage} lead_utd=${leadUtd} status=${markFailed ? "failed(0)" : "pending(NULL)"} err=${errMsg}`
    );
    return { sent: false, error: errMsg };
  }
}

/**
 * Retry pending CAPI events (status IS NULL, attempts < 5, within last 7 days).
 */
async function retryPendingCapiEvents(targetCompCode = null) {
  if (isCapiRetryRunning) {
    return { skipped: true, reason: "Retry job already running" };
  }
  isCapiRetryRunning = true;

  try {
    const compCode = String(targetCompCode || process.env.META_COMP_CODE || "").trim();
    if (!compCode) {
      return { skipped: true, reason: "META_COMP_CODE not configured" };
    }

    const sequelize = await dbname(null, compCode);
    if (!sequelize) {
      return { skipped: true, reason: "Could not open DB connection" };
    }

    const minEventTime = Math.floor(Date.now() / 1000) - SEVEN_DAYS_SEC;
    const pendingRows = await sequelize.query(
      `SELECT TOP 100
          e.UTD AS eventUtd,
          e.lead_id AS leadUtd,
          e.event_name AS stage,
          e.event_time AS eventTimeUnix,
          e.attempts AS currentAttempts,
          l.Meta_Lead_Id AS metaLeadId,
          l.Phone_Number AS phone,
          l.Email AS email
       FROM dbo.meta_capi_events e
       LEFT JOIN dbo.Meta_Lead_Tbl l ON l.UTD = e.lead_id
       WHERE e.status IS NULL
         AND e.attempts < :maxAttempts
         AND e.event_time >= :minEventTime
       ORDER BY e.UTD ASC`,
      {
        replacements: { maxAttempts: MAX_ATTEMPTS, minEventTime },
        type: QueryTypes.SELECT,
      }
    );

    let sentCount = 0;
    let failedCount = 0;
    for (const row of pendingRows) {
      const res = await dispatchOutboxRow(sequelize, row);
      if (res.sent) sentCount += 1;
      else failedCount += 1;
    }

    return { processed: pendingRows.length, sent: sentCount, failed: failedCount };
  } catch (err) {
    console.error("[META-CAPI-CRON] Error:", err.message);
    return { error: err.message };
  } finally {
    isCapiRetryRunning = false;
  }
}

module.exports = {
  META_STAGES,
  parseMetaJson,
  verifyMetaSignature,
  cleanMetaLeadId,
  mapStatusToMetaStage,
  normalizePhoneForMeta,
  sendStage,
  recordAndSendStage,
  retryPendingCapiEvents,
};

