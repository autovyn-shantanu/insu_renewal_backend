const { QueryTypes } = require("sequelize");
const { dbname } = require("../utils/dbconfig");
const { sendWhatsAppTextTemplate, createFollowupReminderToken } = require("./metaWebhookRoutes");

let isReminderJobRunning = false;

/**
 * Express API handler to trigger Follow-up WhatsApp Reminder on demand.
 * GET/POST /meta/runFollowupReminder
 */
async function runMetaFollowupReminder(req, res) {
  try {
    const targetCompCode = String(
      req?.query?.compcode || req?.body?.compcode || req?.headers?.compcode || ""
    ).trim() || null;

    if (isReminderJobRunning) {
      return res.status(200).json({
        success: true,
        skipped: true,
        reason: "Follow-up reminder job already running",
      });
    }
    isReminderJobRunning = true;

    try {
      let compCodes = [];
      if (targetCompCode) {
        compCodes = [String(targetCompCode).trim()];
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
               WHERE SCH_TYPE = 'metareminder'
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
          console.error("[FOLLOWUP-REMINDER-CRON] DBCON DLR_SCH query error:", e?.message);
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
        let sequelize = null;
        try {
          sequelize = await dbname(
            { query: "", headers: { compcode: compCode, name: "schedualer" } },
            compCode
          );
          if (!sequelize) {
            results.push({ compCode, skipped: true, reason: "No DB connection" });
            continue;
          }

          const followups = await sequelize.query(
            `SELECT
                f.UTD AS followupUtd,
                f.Meta_Lead_UTD AS leadUtd,
                CONVERT(VARCHAR(5), f.Followup_Time, 108) AS followupTime,
                f.Purpose AS purpose,
                f.Assigned_To AS followupAssignedTo,
                l.Full_Name AS leadName,
                l.Phone_Number AS leadPhone,
                l.Assign_To AS leadAssignTo
             FROM dbo.Meta_Lead_Followup_Tbl f
             INNER JOIN dbo.Meta_Lead_Tbl l ON l.UTD = f.Meta_Lead_UTD
             WHERE f.Followup_Status = 'PENDING'
               AND CAST(f.Followup_Date AS DATE) = CAST(GETDATE() AS DATE)
               AND ISNULL(f.Remark, '') NOT LIKE '%WhatsApp reminder: No%'
               AND NOT EXISTS (
                 SELECT 1 FROM dbo.Meta_Lead_Activity_Tbl a
                 WHERE a.Meta_Lead_UTD = f.Meta_Lead_UTD
                   AND a.Activity_Type = 'FOLLOWUP_WA_REMINDER'
                   AND CAST(a.Activity_Date AS DATE) = CAST(GETDATE() AS DATE)
               )
             ORDER BY f.Followup_Time ASC, f.UTD ASC`,
            { type: QueryTypes.SELECT }
          );

          if (!followups || followups.length === 0) {
            results.push({ compCode, sent: 0, followups: 0 });
            continue;
          }

          const allEmpCodes = new Set();
          for (const row of followups) {
            const rawCodes = row.leadAssignTo || row.followupAssignedTo || "";
            String(rawCodes)
              .split(",")
              .map((c) => c.trim())
              .filter(Boolean)
              .forEach((c) => allEmpCodes.add(c));
          }

          if (allEmpCodes.size === 0) {
            results.push({ compCode, sent: 0, followups: followups.length, reason: "No assigned staff" });
            continue;
          }

          const empList = await sequelize.query(
            `SELECT
                LTRIM(RTRIM(EMPCODE)) AS empCode,
                CONCAT(LTRIM(RTRIM(EMPFIRSTNAME)), ' ', LTRIM(RTRIM(ISNULL(EMPLASTNAME, '')))) AS empName,
                LTRIM(RTRIM(ISNULL(MOBILENO, ''))) AS mobileNo
             FROM dbo.EMPLOYEEMASTER
             WHERE LTRIM(RTRIM(EMPCODE)) IN (:empCodes)
               AND (Export_Type < 3 OR Export_Type IS NULL)`,
            {
              replacements: { empCodes: Array.from(allEmpCodes) },
              type: QueryTypes.SELECT,
            }
          );

          const empMap = new Map();
          for (const emp of empList || []) {
            if (emp.empCode && emp.mobileNo) {
              empMap.set(emp.empCode, {
                empName: emp.empName || emp.empCode,
                mobileNo: emp.mobileNo,
                items: [],
              });
            }
          }

          for (const row of followups) {
            const rawCodes = row.leadAssignTo || row.followupAssignedTo || "";
            const codes = String(rawCodes)
              .split(",")
              .map((c) => c.trim())
              .filter(Boolean);
            for (const code of codes) {
              const target = empMap.get(code);
              if (target) {
                target.items.push(row);
              }
            }
          }

          const istNow = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
          const yyyy = istNow.getFullYear();
          const mm = String(istNow.getMonth() + 1).padStart(2, "0");
          const dd = String(istNow.getDate()).padStart(2, "0");
          const dateYmd = `${yyyy}-${mm}-${dd}`;
          const todayStr = `${dd}/${mm}/${yyyy}`;
          const baseUrl = String(
            process.env.BACKEND_PUBLIC_URL || "http://localhost:5000"
          ).replace(/\/+$/, "");

          const encodedCompCode = Buffer.from(compCode.toString()).toString("base64");

          async function createShortReminderUrl(longUrl) {
            try {
              let shortCode = Math.random().toString(36).substring(2, 8);
              const [exists] = await sequelize.query(
                `SELECT Short_Code FROM url_shortener WHERE Short_Code = :code`,
                { replacements: { code: shortCode } }
              );
              if (exists && exists.length > 0) {
                shortCode = Math.random().toString(36).substring(2, 8);
              }
              await sequelize.query(
                `INSERT INTO url_shortener (Short_Code, Long_Url) VALUES (:Short_Code, :Long_Url)`,
                { replacements: { Short_Code: shortCode, Long_Url: longUrl } }
              );
              return `${baseUrl}/s/${encodedCompCode}/${shortCode}`;
            } catch (err) {
              console.warn("[FOLLOWUP-REMINDER-CRON] Short URL fallback:", err?.message);
              return longUrl;
            }
          }
          let sentCount = 0;
          const remindedLeadUtds = new Set();

          for (const [empCode, empData] of empMap.entries()) {
            if (!empData.items.length) continue;

            const token = createFollowupReminderToken({
              empCode,
              empName: empData.empName,
              compCode,
              dateYmd,
            });
            const longUrl = `${baseUrl}/meta/followup-reminder?token=${encodeURIComponent(token)}`;
            const reminderUrl = await createShortReminderUrl(longUrl);
            const safeMsg = `Today's Follow-up Leads (${todayStr}) - Total ${empData.items.length}. View your leads here: ${reminderUrl}`; 
            const waRes = await sendWhatsAppTextTemplate(empData.mobileNo, empData.empName, safeMsg);
            if (waRes?.success) {
              sentCount += 1;
              empData.items.forEach((it) => remindedLeadUtds.add(it.leadUtd));
              console.log(
                `[FOLLOWUP-REMINDER-CRON] ✅ Sent to ${empData.empName} (${empData.mobileNo}) | Leads: ${empData.items.length}`
              );
            } else {
              console.error(
                `[FOLLOWUP-REMINDER-CRON] ❌ Failed for ${empData.empName} (${empData.mobileNo}):`,
                waRes?.error || "Unknown error"
              );
            }
          }

          for (const leadUtd of remindedLeadUtds) {
            try {
              await sequelize.query(
                `INSERT INTO dbo.Meta_Lead_Activity_Tbl (
                   Meta_Lead_UTD, Activity_Type, Activity_Status, Remark, Activity_Date, Created_By, Created_Name, Created_At
                 ) VALUES (
                   :leadUtd, 'FOLLOWUP_WA_REMINDER', 'COMPLETED', 'Daily 10 AM WhatsApp follow-up reminder sent to assigned staff', GETDATE(), 'FOLLOWUP_CRON', 'Followup Reminder Cron', GETDATE()
                 )`,
                { replacements: { leadUtd }, type: QueryTypes.INSERT }
              );
            } catch (actErr) {
              console.warn(`[FOLLOWUP-REMINDER-CRON] Activity log warning (lead=${leadUtd}):`, actErr?.message);
            }
          }

          results.push({ compCode, sent: sentCount, followups: followups.length });
        } catch (err) {
          console.error(`[FOLLOWUP-REMINDER-CRON] Error (${compCode}):`, err?.message);
          results.push({ compCode, error: err?.message || String(err) });
        } finally {
          if (sequelize) {
            try { await sequelize.close(); } catch (_) { }
          }
        }
      }

      return res.status(200).json({
        success: true,
        message: "Follow-up reminder job executed",
        results,
      });
    } finally {
      isReminderJobRunning = false;
    }
  } catch (err) {
    console.error("[FOLLOWUP-REMINDER-API] Error:", err?.message || err);
    return res.status(500).json({
      success: false,
      message: "Failed to run follow-up reminder job",
      error: err?.message || String(err),
    });
  }
}

module.exports = {
  runMetaFollowupReminder,
};
