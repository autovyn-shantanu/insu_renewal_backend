const { QueryTypes } = require("sequelize");
const { dbname } = require("../utils/dbconfig");
const { retryPendingCapiEvents } = require("../utils/metaCapiService");

/**
 * Express API handler to retry pending Meta CAPI events on demand.
 * GET/POST /meta/runCapiRetry
 */
async function runMetaCapiRetry(req, res) {
  try {
    const targetCompCode = String(
      req?.query?.compcode || req?.body?.compcode || req?.headers?.compcode || ""
    ).trim() || null;

    let compCodes = [];
    if (targetCompCode) {
      compCodes = [targetCompCode];
    } else {
      let dbconSeq = null;
      try {
        dbconSeq = await dbname(
          { query: "", headers: { compcode: "DBCON", name: "schedualer" } },
          "DBCON"
        );
        if (dbconSeq) {
          const rows = await dbconSeq.query(
            `SELECT DISTINCT LTRIM(RTRIM(Dlr_Id)) AS Dlr_Id
             FROM DLR_SCH
             WHERE SCH_TYPE = 'metalead'
               AND export_type < 3
               AND Dlr_Id IS NOT NULL
               AND LTRIM(RTRIM(Dlr_Id)) <> ''`,
            { type: QueryTypes.SELECT }
          );
          compCodes = (rows || [])
            .map((r) => String(r.Dlr_Id || "").trim())
            .filter(Boolean);
        }
      } catch (e) {
        console.error("[META-CAPI-API] DBCON DLR_SCH query error:", e?.message);
      } finally {
        if (dbconSeq) {
          try { await dbconSeq.close(); } catch (_) { }
        }
      }

      if (compCodes.length === 0 && process.env.META_COMP_CODE) {
        compCodes = [String(process.env.META_COMP_CODE).trim()];
      }
    }

    const results = [];
    for (const compCode of compCodes) {
      try {
        const jobRes = await retryPendingCapiEvents(compCode);
        results.push({ compCode, ...jobRes });
      } catch (err) {
        console.error(`[META-CAPI-API] Job error (${compCode}):`, err?.message || err);
        results.push({ compCode, error: err?.message || String(err) });
      }
    }

    return res.status(200).json({
      success: true,
      message: "Meta CAPI retry job executed",
      results,
    });
  } catch (err) {
    console.error("[META-CAPI-API] Error:", err?.message || err);
    return res.status(500).json({
      success: false,
      message: "Failed to run Meta CAPI retry job",
      error: err?.message || String(err),
    });
  }
}

module.exports = {
  runMetaCapiRetry,
};
