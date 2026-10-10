const cron = require("node-cron");
const { dbname } = require("../utils/dbconfig");
const { QueryTypes } = require("sequelize");
const SchedulerLogger = require("../utils/schedulerLogger");
const fs = require("fs");
const path = require("path");

// const CRON_CONFIG = {
//     SCHEDULE: "* 10-19 * * *", // 10:00 AM se 07:00 PM ke beech har 1 minute me chalega
//     TIMEZONE: "Asia/Kolkata",
//     SCH_TYPE: "roster",
// };

// ============================================================
// MAIN SCHEDULER ASYNC FUNCTION (All functions inside)
// ============================================================
async function runRosterScheduler(targetCompcode = null) {
    console.log("Running scheduled job for Employee Roster Scheduler...");

    // ─────────────────────────────────────────────
    // ALL HELPER FUNCTIONS DEFINED INSIDE ASYNC
    // ─────────────────────────────────────────────
    function writeDailySchedulerLog(logData) {
        try {
            const today = new Date().toISOString().split("T")[0];
            const logDir = path.join(__dirname, "../scheduler_logs");

            if (!fs.existsSync(logDir)) {
                fs.mkdirSync(logDir, { recursive: true });
            }

            const filePath = path.join(logDir, `${today}.txt`);
            fs.appendFileSync(filePath, JSON.stringify(logData) + "\n");
        } catch (err) {
            console.error("TXT log failed:", err.message);
        }
    }

    const pad2 = (n) => String(n).padStart(2, "0");

    const isValidTime = (val) => {
        if (!val) return false;
        const str = String(val).trim();
        return str !== "" && str !== "0" && str !== "0.00" && str !== "null" && str !== "undefined";
    };

    let sequelize1;
    try {
        sequelize1 = await dbname(
            { query: "", headers: { compcode: "DBCON", name: "schedualer" } },
            "DBCON"
        );
    } catch (e) {
        console.error("[ROSTER-CRON] DBCON connection error:", e?.message);
    }

    // ═══════════════════════════════════════════════════════════════
    // CONNECTION 1: Sequelize Connection for ENV compcode (Default_Mst)
    // ═══════════════════════════════════════════════════════════════
    const envCompCode = process.env.DEFAULT_COMP_CODE || "autovyn";

    console.log(envCompCode,'envCompCode')
    let defaultShiftStart = "09.30";
    let defaultShiftEnd = "18.30";

    const formatShiftTime = (val, fallback) => {
        if (!val) return fallback;
        let s = String(val).trim();
        if (!s || s === "null" || s === "undefined" || s === "0" || s === "0.00") return fallback;
        s = s.replace(/:/g, ".").replace(/[^0-9.]/g, "");
        return s || fallback;
    };

    let sequelizeEnv;
    try {
        sequelizeEnv = await dbname(
            { query: "", headers: { compcode: envCompCode, name: "schedualer" } },
            envCompCode
        );
        if (sequelizeEnv) {
            const [defRows] = await sequelizeEnv.query(`
                SELECT TOP 1 
                    LTRIM(RTRIM(CAST(misc_add1 AS VARCHAR(100)))) AS misc_add1,
                    LTRIM(RTRIM(CAST(misc_add2 AS VARCHAR(100)))) AS misc_add2,
                    LTRIM(RTRIM(CAST(misc_dtl1 AS VARCHAR(100)))) AS misc_dtl1,
                    LTRIM(RTRIM(CAST(misc_dtl2 AS VARCHAR(100)))) AS misc_dtl2
                FROM Default_Mst 
                WHERE CAST(misc_type AS VARCHAR) = '1002' and Export_Type<33
                ORDER BY 
                    CASE 
                        WHEN misc_add1 IS NOT NULL AND LTRIM(RTRIM(CAST(misc_add1 AS VARCHAR))) <> '' THEN 1 
                        WHEN misc_dtl1 IS NOT NULL AND LTRIM(RTRIM(CAST(misc_dtl1 AS VARCHAR))) <> '' THEN 2 
                        ELSE 3 
                    END,
                    misc_code DESC
            `);
            console.log(defRows, 'defRows');
            if (defRows && defRows.length > 0) {
                const r = defRows[0];
                const add1 = r.misc_add1 ?? r.Misc_Add1;
                const add2 = r.misc_add2 ?? r.Misc_Add2;
                const dtl1 = r.misc_dtl1 ?? r.Misc_Dtl1;
                const dtl2 = r.misc_dtl2 ?? r.Misc_Dtl2;

                if (isValidTime(add1)) defaultShiftStart = formatShiftTime(add1, "09.30");
                else if (isValidTime(dtl1)) defaultShiftStart = formatShiftTime(dtl1, "09.30");

                if (isValidTime(add2)) defaultShiftEnd = formatShiftTime(add2, "18.30");
                else if (isValidTime(dtl2)) defaultShiftEnd = formatShiftTime(dtl2, "18.30");
            }
        }
    } catch (defErr) {
        console.warn(`[ROSTER-CRON] Warning: Could not read Default_Mst from ENV compcode (${envCompCode}):`, defErr?.message);
    } finally {
        if (sequelizeEnv) {
            try { await sequelizeEnv.close(); } catch (_) { }
        }
    }
    console.log(`[ROSTER-CRON] Fallback Shift from ENV (${envCompCode}).Default_Mst (1002): Start: "${defaultShiftStart}" | End: "${defaultShiftEnd}"`);

    // Determine active dealers from DLR_SCH
    let Dlr_data = [];

    if (targetCompcode) {
        Dlr_data = [{ Dlr_Id: String(targetCompcode).trim().toLowerCase() }];
    } else if (sequelize1) {
        try {
            //     const [rows] = await sequelize1.query(
            //         `SELECT DISTINCT LTRIM(RTRIM(Dlr_Id)) AS Dlr_Id
            //  FROM DLR_SCH
            //  WHERE SCH_TYPE = 'roster' 
            //    AND export_type < 3
            //    AND Dlr_Id IS NOT NULL
            //    AND LTRIM(RTRIM(Dlr_Id)) <> ''`
            //     );
            const rows = [{ "Dlr_Id": "devteam" }]; // jitne compcode hain unki list yaha daalo

            Dlr_data = rows || [];
        } catch (e) {
            console.error("[ROSTER-CRON] DBCON DLR_SCH query error:", e?.message);
            Dlr_data = [];
        }
    }

    console.log(`[ROSTER-CRON] Active dealers to process: ${Dlr_data.length}`);

    const results = [];

    // Loop through each dealer
    for (const dealer of Dlr_data) {
        const compcode = dealer.Dlr_Id;
        if (!compcode) continue;

        const logger = new SchedulerLogger(sequelize1, 'roster', compcode);
        console.log(`\n⏳ Processing dealer: ${compcode}`);

        // ═══════════════════════════════════════════════════════════════
        // CONNECTION 2: Sequelize Connection for Header/Target Compcode
        // ═══════════════════════════════════════════════════════════════
        let sequelize;
        try {
            sequelize = await dbname(
                { query: "", headers: { compcode, name: "schedualer" } },
                compcode
            );

            if (!sequelize) {
                console.log(`⚠️ [${compcode}] Skipped: no database connection configured.`);
                logger.addSkip(1);
                continue;
            }

            // Current Date in Asia/Kolkata (IST)
            const now = new Date(new Date().toLocaleString("en-US", { timeZone: 'Asia/Kolkata' }));
            const currYear = now.getFullYear();
            const currMonth = now.getMonth() + 1; // 1 to 12
            const currDay = now.getDate();
            const currentDateStr = `${currYear}-${pad2(currMonth)}-${pad2(currDay)}`;

            // 4. Company-wise Trigger Date Check via Misc_Mst (Misc_Type = 25)
            // Misc_Dtl2 is End Date. Trigger Date is exactly (Misc_Dtl2 - 2 Days).
            const [miscRows] = await sequelize.query(`
        SELECT TOP 1
          TRY_CONVERT(VARCHAR(10), TRY_CONVERT(DATE, Misc_Dtl1, 103), 23) AS StartDate,
          TRY_CONVERT(VARCHAR(10), TRY_CONVERT(DATE, Misc_Dtl2, 103), 23) AS EndDate,
          TRY_CONVERT(VARCHAR(10), DATEADD(DAY, -2, TRY_CONVERT(DATE, Misc_Dtl2, 103)), 23) AS TriggerDate
        FROM Misc_Mst
        WHERE Misc_Type = 25
          AND Misc_Code = ${currMonth}
          AND Misc_Abbr = '${currYear}'
          AND Export_Type < 3
      `);

            let startDateStr = null;
            let endDateStr = null;
            let triggerDateStr = null;

            if (miscRows && miscRows.length > 0 && miscRows[0].EndDate) {
                startDateStr = miscRows[0].StartDate;
                endDateStr = miscRows[0].EndDate;
                triggerDateStr = miscRows[0].TriggerDate;
            } else {
                // Fallback: normal calendar month (Last Day - 2 Days)
                const lastDay = new Date(currYear, currMonth, 0).getDate();
                const triggerDay = lastDay - 2;
                startDateStr = `${currYear}-${pad2(currMonth)}-01`;
                endDateStr = `${currYear}-${pad2(currMonth)}-${pad2(lastDay)}`;
                triggerDateStr = `${currYear}-${pad2(currMonth)}-${pad2(triggerDay)}`;
            }

            console.log(`📅 [${compcode}] Date Cycle: ${startDateStr} to ${endDateStr} | Trigger Date (End - 2 Days): ${triggerDateStr}`);

            const isTriggerDay = currentDateStr === triggerDateStr;
            console.log(isTriggerDay, "isTriggerDay", currentDateStr, triggerDateStr);
            if (!isTriggerDay && !targetCompcode) {
                console.log(`⏭️  [${compcode}] Trigger condition not met. Today (${currentDateStr}) != Trigger Date (${triggerDateStr}). Skipping.`);
                logger.addSkip(1);
                continue;
            }

            // 5. Read RSTR_ADV_MNTH from COMP_KEYDATA
            let rstrAdvMonth = 0;
            try {
                const [keyDataRows] = await sequelize.query(
                    `SELECT TOP 1 ISNULL(RSTR_ADV_MNTH, 0) AS RSTR_ADV_MNTH FROM COMP_KEYDATA`
                );
                if (keyDataRows && keyDataRows.length > 0) {
                    const rawVal = keyDataRows[0]?.RSTR_ADV_MNTH ?? keyDataRows[0]?.rstr_adv_mnth;
                    console.log(rawVal, "rawVal");
                    rstrAdvMonth = Number(rawVal) || 0;
                }
            } catch (keyErr) {
                console.warn(`⚠️ [${compcode}] Could not read RSTR_ADV_MNTH from COMP_KEYDATA (default 0):`, keyErr.message);
                rstrAdvMonth = 0;
            }

            console.log(`⚙️  [${compcode}] RSTR_ADV_MNTH: ${rstrAdvMonth}`);

            // Calculate Target Months:
            // 0 = current month only
            // 1 = current + next 1 month
            // 2 = current + next 2 months
            // 3 = current + next 3 months
            const targetMonths = [];
            const validAdvMonths = Math.max(0, Math.min(rstrAdvMonth, 12));

            for (let offset = 0; offset <= validAdvMonths; offset++) {
                const targetDate = new Date(currYear, (currMonth - 1) + offset, 1);
                targetMonths.push({
                    month: targetDate.getMonth() + 1,
                    year: targetDate.getFullYear(),
                });
            }

            console.log(
                `📅 [${compcode}] Target Months (${targetMonths.length}):`,
                targetMonths.map((m) => `${pad2(m.month)}/${m.year}`).join(", ")
            );

            // 6. Process each target month using exact CreateRoaster SQL logic with Default_Mst fallback
            for (const target of targetMonths) {
                const month = target.month;
                const year = target.year;

                console.log(`▶️  [${compcode}] Executing Roster Creation for ${pad2(month)}/${year}...`);

                const query = `
DECLARE @Mnth INT = ${Number(month)};
DECLARE @Yr INT = ${Number(year)};
DECLARE @StartDate DATE;
DECLARE @EndDate DATE;
DECLARE @DefShiftStart VARCHAR(50) = '${defaultShiftStart}';
DECLARE @DefShiftEnd VARCHAR(50) = '${defaultShiftEnd}';

SELECT TOP 1
@StartDate = TRY_CONVERT(DATE, Misc_Dtl1, 103),
@EndDate = TRY_CONVERT(DATE, Misc_Dtl2, 103)
FROM Misc_Mst
WHERE Misc_Type = 25
AND Misc_Code = @Mnth
AND Misc_Abbr = '${year}'
AND Export_Type < 3;

-- Fallback to normal calendar month
IF @StartDate IS NULL OR @EndDate IS NULL
BEGIN
SET @StartDate = DATEFROMPARTS(@Yr, @Mnth, 1);
SET @EndDate = EOMONTH(@StartDate);
END;

/* =========================================================
EMPLOYEE-WISE STATUS BEFORE ROSTER CREATION
========================================================= */
IF OBJECT_ID('tempdb..#EmployeeStatus') IS NOT NULL DROP TABLE #EmployeeStatus;

;WITH EmployeeStatus AS
(
SELECT
EM.EMPCODE,
LTRIM(RTRIM(
ISNULL(EM.EMPFIRSTNAME, '') + ' ' +
ISNULL(EM.EMPLASTNAME, '')
)) AS EMPNAME,
EM.LASTWOR_DATE,
EM.EMP_SHIFT,
EM.WEEKLYOFF,
CASE
WHEN EM.LASTWOR_DATE IS NOT NULL
THEN 'SKIPPED'
WHEN EXISTS
(
SELECT 1
FROM attendancetable A
WHERE A.Emp_Code = EM.EMPCODE
AND CAST(A.dateoffice AS DATE)
BETWEEN @StartDate AND @EndDate
)
THEN 'ALREADY_EXISTS'
WHEN NOT EXISTS
(
SELECT 1
FROM Misc_Mst M
WHERE M.Misc_Type = 90
AND CAST(M.Misc_Code AS VARCHAR) = CAST(EM.EMP_SHIFT AS VARCHAR)
AND M.Export_Type < 3
) AND (@DefShiftStart IS NULL OR @DefShiftStart = '')
THEN 'FAILED'
ELSE 'READY'
END AS RosterStatus,
CASE
WHEN EM.LASTWOR_DATE IS NOT NULL
THEN 'Employee has LASTWOR_DATE'
WHEN EXISTS
(
SELECT 1
FROM attendancetable A
WHERE A.Emp_Code = EM.EMPCODE
AND CAST(A.dateoffice AS DATE)
BETWEEN @StartDate AND @EndDate
)
THEN 'Roster already exists for selected period'
WHEN NOT EXISTS
(
SELECT 1
FROM Misc_Mst M
WHERE M.Misc_Type = 90
AND CAST(M.Misc_Code AS VARCHAR) = CAST(EM.EMP_SHIFT AS VARCHAR)
AND M.Export_Type < 3
) AND (@DefShiftStart IS NULL OR @DefShiftStart = '')
THEN 'Shift configuration not found'
ELSE 'Eligible for roster creation'
END AS Reason
FROM EMPLOYEEMASTER EM
WHERE 1 = 1
)
SELECT
EMPCODE,
EMPNAME,
EMP_SHIFT,
Weeklyoff,
RosterStatus,
Reason
INTO #EmployeeStatus
FROM EmployeeStatus;

/* =========================================================
CREATE ROSTER ONLY FOR READY EMPLOYEES
========================================================= */
;WITH DateRange AS
(
SELECT
@StartDate AS DateValue,
(DATEPART(WEEKDAY, @StartDate) + @@DATEFIRST - 1) % 7 AS DayNumber
UNION ALL
SELECT
DATEADD(DAY, 1, DateValue),
(
DATEPART(
WEEKDAY,
DATEADD(DAY, 1, DateValue)
) + @@DATEFIRST - 1
) % 7
FROM DateRange
WHERE DateValue < @EndDate
)
INSERT INTO attendancetable
(
emp_Code,
dateoffice,
shiftstarttime,
shiftendtime,
status,
flag,
wo_value
)
SELECT
EM.EMPCODE,
D.DateValue,
COALESCE(
    NULLIF(LTRIM(RTRIM(CAST(M.Misc_Add1 AS VARCHAR(50)))), ''),
    NULLIF(LTRIM(RTRIM(CAST(M.Misc_Dtl1 AS VARCHAR(50)))), ''),
    @DefShiftStart
) AS shiftstarttime,
COALESCE(
    NULLIF(LTRIM(RTRIM(CAST(M.Misc_Add2 AS VARCHAR(50)))), ''),
    NULLIF(LTRIM(RTRIM(CAST(M.Misc_Dtl2 AS VARCHAR(50)))), ''),
    @DefShiftEnd
) AS shiftendtime,
IIF(
CAST(D.DayNumber AS VARCHAR) = CAST(EM.Weeklyoff AS VARCHAR),
'WO',
'A'
) AS status,
IIF(
CAST(D.DayNumber AS VARCHAR) = CAST(EM.Weeklyoff AS VARCHAR),
'WO',
'A'
) AS flag,
0.00 AS wo_value
FROM EMPLOYEEMASTER EM
CROSS JOIN DateRange D
INNER JOIN #EmployeeStatus ES
ON ES.EMPCODE = EM.EMPCODE
AND ES.RosterStatus = 'READY'
LEFT JOIN Misc_Mst M
ON CAST(M.Misc_Code AS VARCHAR) = CAST(EM.EMP_SHIFT AS VARCHAR)
AND M.Misc_Type = 90
AND M.Export_Type < 3
LEFT JOIN attendancetable A
ON EM.EMPCODE = A.Emp_Code
AND CAST(D.DateValue AS DATE) = CAST(A.dateoffice AS DATE)
WHERE A.dateoffice IS NULL;

/* =========================================================
UPDATE RESULT AFTER CREATION
========================================================= */
UPDATE ES
SET
RosterStatus =
CASE
WHEN EXISTS
(
SELECT 1
FROM attendancetable A
WHERE A.Emp_Code = ES.EMPCODE
AND CAST(A.dateoffice AS DATE)
BETWEEN @StartDate AND @EndDate
)
THEN 'CREATED'
ELSE 'FAILED'
END,
Reason =
CASE
WHEN EXISTS
(
SELECT 1
FROM attendancetable A
WHERE A.Emp_Code = ES.EMPCODE
AND CAST(A.dateoffice AS DATE)
BETWEEN @StartDate AND @EndDate
)
THEN 'Roster created successfully'
ELSE 'Roster could not be created'
END
FROM #EmployeeStatus ES
WHERE ES.RosterStatus = 'READY';

/* =========================================================
RETURN EMPLOYEE-WISE RESULT
========================================================= */
SELECT
EMPCODE AS empcode,
EMPNAME AS empname,
EMP_SHIFT AS shift,
RosterStatus AS status,
Reason AS reason
FROM #EmployeeStatus
ORDER BY
CASE RosterStatus
WHEN 'FAILED' THEN 1
WHEN 'SKIPPED' THEN 2
WHEN 'ALREADY_EXISTS' THEN 3
WHEN 'CREATED' THEN 4
ELSE 5
END,
EMPCODE;

/* =========================================================
SUMMARY
========================================================= */
SELECT
COUNT(*) AS totalEmployees,
SUM(
CASE
WHEN RosterStatus = 'CREATED'
THEN 1 ELSE 0
END
) AS createdEmployees,
SUM(
CASE
WHEN RosterStatus = 'ALREADY_EXISTS'
THEN 1 ELSE 0
END
) AS alreadyExists,
SUM(
CASE
WHEN RosterStatus = 'SKIPPED'
THEN 1 ELSE 0
END
) AS skippedEmployees,
SUM(
CASE
WHEN RosterStatus = 'FAILED'
THEN 1 ELSE 0
END
) AS failedEmployees
FROM #EmployeeStatus;

IF OBJECT_ID('tempdb..#EmployeeStatus') IS NOT NULL DROP TABLE #EmployeeStatus;
`;

                const [resultsData] = await sequelize.query(query);
                const summaryRow = resultsData.find((r) => r && Object.prototype.hasOwnProperty.call(r, "totalEmployees"));
                const details = resultsData.filter((r) => r && Object.prototype.hasOwnProperty.call(r, "empcode"));
                const summary = summaryRow || {};

                const totalEmployees = Number(summary.totalEmployees || details.length);
                const createdEmployees = Number(summary.createdEmployees || 0);
                const alreadyExists = Number(summary.alreadyExists || 0);
                const skippedEmployees = Number(summary.skippedEmployees || 0);
                const failedEmployees = Number(summary.failedEmployees || 0);

                console.log(`✅ [${compcode}] Month ${pad2(month)}/${year} Complete: Total: ${totalEmployees} | Created: ${createdEmployees} | Exists: ${alreadyExists} | Skipped: ${skippedEmployees} | Failed: ${failedEmployees}`);

                if (createdEmployees > 0) {
                    logger.addImpact("attendancetable", `${month}-${year}`, createdEmployees);
                }
                if (alreadyExists > 0 || skippedEmployees > 0) {
                    logger.addSkip(alreadyExists + skippedEmployees);
                }
            }

            console.log(`✅ Roster processing complete for ${compcode}`);
        } catch (err) {
            logger.setError(err);
            console.error(`❌ [${compcode}] Roster scheduler failed:`, err.message);
        } finally {
            if (sequelize) {
                try {
                    await sequelize.close();
                } catch (_) { }
            }
        }

        try {
            await logger.save();
            writeDailySchedulerLog(logger.toJSON());
        } catch (logErr) {
            console.error("Logger failed:", logErr.message);
        }

        results.push(logger.toJSON());
    }

    // Close DBCON connection
    if (sequelize1) {
        try {
            await sequelize1.close();
        } catch (_) { }
    }

    console.log(`[ROSTER-CRON] ══ SCHEDULER RUN COMPLETED ══`);
    return targetCompcode ? (results[0] || null) : results;
}

// ─────────────────────────────────────────────
// CRON SCHEDULE REGISTRATION
// ─────────────────────────────────────────────
// const startRosterSchedulerCron = () => {
//     cron.schedule(
//         CRON_CONFIG.SCHEDULE,
//         async () => {
//             console.log(
//                 `\n[ROSTER-CRON] ══ RUN ${new Date().toLocaleString("en-IN")} ══`
//             );
//             try {
//                 await runRosterScheduler();
//             } catch (e) {
//                 console.error("[ROSTER-CRON] Fatal error:", e?.message);
//             }
//         },
//         { timezone: CRON_CONFIG.TIMEZONE }
//     );

//     console.log(
//         "[ROSTER-CRON] Roster Scheduler cron registered ✅",
//         CRON_CONFIG.SCHEDULE
//     );
// };

module.exports = {
    // startRosterSchedulerCron,
    runRosterScheduler,
    RosterScheduler: runRosterScheduler,
};
