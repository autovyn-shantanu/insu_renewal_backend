const { dbname } = require("../utils/dbconfig");

exports.getDashboardData = async (req, res) => {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const { Loc_code, selectedDate, shiftstarttime, dept_code } = req.body;

    // ── 1. DATE ──
    let date = selectedDate;
    if (!date) {
      const today = new Date();
      date = today.toISOString().split("T")[0];
    }

    // ── 2. LOCATION FILTER ──
    let locFilter = "";
    if (Loc_code && Loc_code !== "") {
      if (Array.isArray(Loc_code)) {
        const locValues = Loc_code.map(l => `'${l}'`).join(",");
        locFilter = `AND EM.LOCATION IN (${locValues})`;
      } else {
        locFilter = `AND EM.LOCATION IN ('${Loc_code}')`;
      }
    }

    // ── 3. SHIFT FILTER ──
    let shiftFilter = "";
    if (shiftstarttime !== undefined && shiftstarttime !== null && shiftstarttime !== "") {
      shiftFilter = `AND AT.SHIFTSTARTTIME = '${shiftstarttime}'`;
    }

    // ── 4. DEPARTMENT FILTER (Graph & Employees drilldown) ──
    let deptFilter = "";
    if (dept_code && dept_code !== "") {
      deptFilter = `AND EM.Division = '${dept_code}'`;
    }

    const replacements = { selectedDate: date };

    // ══════════════════════════════════════════════════════════════════════════
    // QUERY 1: SHIFT DROPDOWN
    // ══════════════════════════════════════════════════════════════════════════
    const shiftQuery = `
      SELECT DISTINCT
        AT.SHIFTSTARTTIME,
        AT.SHIFTENDTIME,
        AT.SHIFT
      FROM attendancetable AT WITH (NOLOCK)
      INNER JOIN EmployeeMaster EM WITH (NOLOCK)
        ON AT.Emp_Code = EM.EmpCode
       AND (EM.LASTWOR_DATE IS NULL OR CAST(EM.LASTWOR_DATE AS DATE) >= :selectedDate)
      WHERE CAST(AT.DATEOFFICE AS DATE) = :selectedDate
        ${locFilter}
      ORDER BY AT.SHIFTSTARTTIME ASC;
    `;

    // ══════════════════════════════════════════════════════════════════════════
    // QUERY 2: 7-DAY GRAPH DATA (DIRECT FROM AT.STATUS: P, LP, EG, A, MP)
    // ══════════════════════════════════════════════════════════════════════════
    const graphQuery = `
      ;WITH DateRange AS (
        SELECT CAST(:selectedDate AS DATE) AS dt
        UNION ALL
        SELECT DATEADD(DAY, -1, dt) FROM DateRange WHERE dt > DATEADD(DAY, -7, :selectedDate)
      ),
      AT_DEDUP AS (
        SELECT
          AT.*,
          ROW_NUMBER() OVER (
            PARTITION BY AT.Emp_Code, CAST(AT.DATEOFFICE AS DATE)
            ORDER BY CASE WHEN AT.IN1 IS NOT NULL THEN 0 ELSE 1 END, AT.IN1 DESC
          ) AS rn
        FROM attendancetable AT WITH (NOLOCK)
        WHERE CAST(AT.DATEOFFICE AS DATE) BETWEEN DATEADD(DAY, -7, :selectedDate) AND :selectedDate
          ${shiftFilter}
      ),
      STATUS_CALC AS (
        SELECT
          DR.dt AS DATE_LABEL,
          EM.EmpCode,
          CASE
            WHEN AT.STATUS = 'P'  THEN 'ON_TIME'
            WHEN AT.STATUS = 'LP' THEN 'LATE'
            WHEN AT.STATUS = 'EG' THEN 'EARLY_GO'
            WHEN AT.STATUS = 'MP' THEN 'MISPUNCH'
            WHEN AT.STATUS = 'A' OR AT.FLAG = 'A'  THEN 'ABSENT'
            ELSE 'OTHER'
          END AS PUNCH_CATEGORY
        FROM DateRange DR
        CROSS JOIN EmployeeMaster EM WITH (NOLOCK)
        LEFT JOIN AT_DEDUP AT
          ON AT.Emp_Code = EM.EmpCode
         AND CAST(AT.DATEOFFICE AS DATE) = DR.dt
         AND AT.rn = 1
        WHERE CAST(EM.CURRENTJOINDATE AS DATE) <= :selectedDate
          AND (EM.LASTWOR_DATE IS NULL OR CAST(EM.LASTWOR_DATE AS DATE) >= :selectedDate)
          ${locFilter}
          ${deptFilter}
      )
      SELECT
        DATE_LABEL,
        DATENAME(WEEKDAY, DATE_LABEL) AS DAY_NAME,
        COUNT(CASE WHEN PUNCH_CATEGORY = 'ON_TIME'  THEN 1 END) AS ON_TIME,
        COUNT(CASE WHEN PUNCH_CATEGORY = 'LATE'     THEN 1 END) AS LATE,
        COUNT(CASE WHEN PUNCH_CATEGORY = 'EARLY_GO' THEN 1 END) AS EARLY_GO,
        COUNT(CASE WHEN PUNCH_CATEGORY = 'MISPUNCH' THEN 1 END) AS MISPUNCH,
        COUNT(CASE WHEN PUNCH_CATEGORY = 'ABSENT'   THEN 1 END) AS ABSENT,
        COUNT(CASE WHEN PUNCH_CATEGORY IN ('ON_TIME', 'LATE', 'EARLY_GO') THEN 1 END) AS PRESENT,
        COUNT(1) AS TOTAL
      FROM STATUS_CALC
      GROUP BY DATE_LABEL
      ORDER BY DATE_LABEL ASC
      OPTION (MAXRECURSION 10);
    `;

    // ══════════════════════════════════════════════════════════════════════════
    // QUERY 3: DEPARTMENT STATS BLOCKS (DIRECT AT.STATUS)
    // ══════════════════════════════════════════════════════════════════════════
    const deptStatsQuery = `
      SELECT
        MM.Misc_Code AS DEPT_CODE,
        MM.Misc_Name AS DEPT_NAME,
        COUNT(EM.EmpCode) AS TOTAL,

        -- Real On-Time (P):
        COUNT(CASE WHEN AT.STATUS = 'P' THEN 1 END) AS ON_TIME,

        -- Real Late (LP):
        COUNT(CASE WHEN AT.STATUS = 'LP' THEN 1 END) AS LATE,

        -- Real Early Go (EG):
        COUNT(CASE WHEN AT.STATUS = 'EG' THEN 1 END) AS EARLY_GO,

        -- Real Mispunch (MP):
        COUNT(CASE WHEN AT.STATUS = 'MP' THEN 1 END) AS MISPUNCH,

        -- Real On-Leave:
        COUNT(
          CASE
            WHEN AT.LEAVEVALUE > 0 
              OR AT.STATUS IN ('L', 'HD', 'PL', 'CL', 'SL')
            THEN 1
          END
        ) AS ON_LEAVE,

        -- Present & Absent:
        COUNT(CASE WHEN AT.STATUS IN ('P', 'LP', 'EG') THEN 1 END) AS PRESENT,
        COUNT(CASE WHEN AT.STATUS = 'A' OR AT.Emp_Code IS NULL THEN 1 END) AS ABSENT

      FROM MISC_MST MM WITH (NOLOCK)
      LEFT JOIN EmployeeMaster EM WITH (NOLOCK)
        ON EM.Division = MM.Misc_Code
       AND CAST(EM.CURRENTJOINDATE AS DATE) <= :selectedDate
       AND (EM.LASTWOR_DATE IS NULL OR CAST(EM.LASTWOR_DATE AS DATE) >= :selectedDate)
      LEFT JOIN attendancetable AT WITH (NOLOCK)
        ON AT.Emp_Code = EM.EmpCode
       AND CAST(AT.DATEOFFICE AS DATE) = :selectedDate
       ${shiftFilter}
      WHERE MM.Misc_Type = 68
        AND ISNULL(MM.Export_Type, 0) < 3
        ${locFilter}
      GROUP BY MM.Misc_Code, MM.Misc_Name
      ORDER BY MM.Misc_Name ASC;
    `;

    // ══════════════════════════════════════════════════════════════════════════
    // QUERY 4: EMPLOYEE LIST (Right Side Panel - Formatted Login/Logout & Category)
    // ══════════════════════════════════════════════════════════════════════════
    const employeeQuery = `
      SELECT
        EM.EmpCode AS EMP_CODE,
        CONCAT(EM.EmpFirstName, ' ', ISNULL(EM.EmpLastName, '')) AS EMP_NAME,
        EM.EMPLOYEEDesignation AS DESIGNATION,
        EM.EmployeeType AS EMPLOYEE_TYPE,
        DEPT.Misc_Name AS DEPARTMENT,

        CASE 
          WHEN AT.IN1 IS NOT NULL THEN CONVERT(VARCHAR(15), AT.IN1, 100) 
          ELSE '--:--' 
        END AS LOGIN_TIME,

        CASE 
          WHEN AT.OUT1 IS NOT NULL THEN CONVERT(VARCHAR(15), AT.OUT1, 100) 
          ELSE '--:--' 
        END AS LOGOUT_TIME,

        -- Status Category direct from AT.STATUS:
        CASE
          WHEN AT.STATUS = 'P'  THEN 'ON_TIME'
          WHEN AT.STATUS = 'LP' THEN 'LATE'
          WHEN AT.STATUS = 'EG' THEN 'EARLY_GO'
          WHEN AT.STATUS = 'MP' THEN 'MISPUNCH'
          WHEN AT.LEAVEVALUE > 0 OR AT.STATUS IN ('L', 'HD', 'PL', 'CL', 'SL') THEN 'LEAVE'
          WHEN AT.STATUS = 'A' OR AT.Emp_Code IS NULL THEN 'ABSENT'
          ELSE 'OTHER'
        END AS PUNCH_CATEGORY,

        CASE
          WHEN AT.STATUS IN ('P', 'LP', 'EG') THEN 'PRESENT'
          ELSE 'ABSENT'
        END AS PUNCH_STATUS,

        ED.DOC_PATH AS PHOTO_PATH

      FROM EmployeeMaster EM WITH (NOLOCK)
      LEFT JOIN attendancetable AT WITH (NOLOCK)
        ON AT.Emp_Code = EM.EmpCode
       AND CAST(AT.DATEOFFICE AS DATE) = :selectedDate
       ${shiftFilter}
      LEFT JOIN MISC_MST DEPT WITH (NOLOCK)
        ON DEPT.Misc_Type = 68
       AND DEPT.Misc_Code = EM.Division
       AND ISNULL(DEPT.Export_Type, 0) < 3
      LEFT JOIN EMP_DOCS ED WITH (NOLOCK)
        ON ED.EMP_CODE = EM.EmpCode
       AND ED.columndoc_type = 'EMPLOYEE'
       AND ED.Seq_No = 1
       AND ISNULL(ED.export_type, 0) < 3
      WHERE CAST(EM.CURRENTJOINDATE AS DATE) <= :selectedDate
        AND (EM.LASTWOR_DATE IS NULL OR CAST(EM.LASTWOR_DATE AS DATE) >= :selectedDate)
        ${locFilter}
        ${deptFilter}
      ORDER BY EM.EmpFirstName ASC;
    `;

    // ══════════════════════════════════════════════════════════════════════════
    // QUERY 5: PENDING LEAVE REQUESTS (With UTD and DateOffice sort)
    // ══════════════════════════════════════════════════════════════════════════
    const pendingLeaveListQuery = `
      SELECT
        AT.UTD AS UTD,
        EM.EmpCode AS EMP_CODE,
        CONCAT(EM.EmpFirstName, ' ', ISNULL(EM.EmpLastName, '')) AS EMP_NAME,
        DEPT.Misc_Name AS DEPARTMENT,
        CAST(AT.DATEOFFICE AS DATE) AS LEAVE_DATE,
        AT.Leave_applied_on AS APPLIED_ON,
        ISNULL(LM.Misc_Name, 'Leave') AS LEAVE_TYPE,
        'Pending' AS STATUS
      FROM attendancetable AT WITH (NOLOCK)
      INNER JOIN EmployeeMaster EM WITH (NOLOCK)
        ON EM.EmpCode = AT.Emp_Code
       AND (EM.LASTWOR_DATE IS NULL OR CAST(EM.LASTWOR_DATE AS DATE) >= :selectedDate)
      LEFT JOIN MISC_MST DEPT WITH (NOLOCK)
        ON DEPT.Misc_Type = 68
       AND DEPT.Misc_Code = EM.Division
      LEFT JOIN MISC_MST LM WITH (NOLOCK)
        ON LM.Misc_Type = 92
       AND LM.Assessable_Column IN (1, 2, 3)
       AND LM.Misc_Code = AT.mipunch_reason
            WHERE (AT.Leave_applied_on IS NOT NULL OR AT.LEAVEVALUE > 0 OR AT.STATUS IN ('L', 'HD'))
        AND (
          (AT.Appr_1_Stat IS NULL AND AT.Appr_2_Stat IS NULL AND AT.Appr_3_Stat IS NULL)
          OR (AT.Appr_1_Stat = 1 AND AT.Appr_2_Code IS NOT NULL AND AT.Appr_2_Stat IS NULL)
          OR (AT.Appr_2_Stat = 1 AND AT.Appr_3_Code IS NOT NULL AND AT.Appr_3_Stat IS NULL)
        )
        AND ISNULL(AT.MAN_APPR, 'N') <> 'Y'
        AND ISNULL(AT.MAN_REJ, 'N') <> 'Y'
        AND MONTH(AT.DATEOFFICE) = MONTH(:selectedDate)
        AND YEAR(AT.DATEOFFICE) = YEAR(:selectedDate)
        ${locFilter}
      ORDER BY CAST(AT.DATEOFFICE AS DATE) DESC, AT.Leave_applied_on DESC;
    `;

    // ── Execute All 5 Queries in Parallel ──
    const [
      [shifts],
      [graphData],
      [deptStats],
      [employees],
      [pendingLeaves]
    ] = await Promise.all([
      sequelize.query(shiftQuery, { replacements }),
      sequelize.query(graphQuery, { replacements }),
      sequelize.query(deptStatsQuery, { replacements }),
      sequelize.query(employeeQuery, { replacements }),
      sequelize.query(pendingLeaveListQuery, { replacements })
    ]);

    // Attach Photo URLs & Subcategories
    const BASE_URL = process.env.DOC_BASE_URL || "";
    const employeeList = employees.map(emp => ({
      ...emp,
      PHOTO_URL: emp.PHOTO_PATH ? `${BASE_URL}${emp.PHOTO_PATH}` : null,
    }));

    const employeesData = {
      all: employeeList,
      onTime: employeeList.filter(e => e.PUNCH_CATEGORY === "ON_TIME"),
      late: employeeList.filter(e => e.PUNCH_CATEGORY === "LATE"),
      earlyGo: employeeList.filter(e => e.PUNCH_CATEGORY === "EARLY_GO"),
      mispunch: employeeList.filter(e => e.PUNCH_CATEGORY === "MISPUNCH"),
      absent: employeeList.filter(e => e.PUNCH_CATEGORY === "ABSENT"),
      leave: employeeList.filter(e => e.PUNCH_CATEGORY === "LEAVE"),
      present: employeeList.filter(e => e.PUNCH_STATUS === "PRESENT"),
    };

    // ── Response JSON ──
    res.json({
      success: true,
      date: date,
      result: {
        shifts,
        graphData,
        deptStats,
        employees: employeesData,
        pendingLeaves,
      },
    });

  } catch (err) {
    console.error("❌ getDashboardData Error:", err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    if (sequelize) await sequelize.close();
  }
};


// ============================================================================
// NEEDS ATTENTION TODAY API
// Returns real dynamic counts for punch approvals, mispunch, comp off, and shift changes
// ============================================================================
exports.getNeedsAttentionData = async (req, res) => {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const { Loc_code, selectedDate } = req.body;
    const managerEmpCode = req.body.empcode || req.body.manager_empcode || req.headers.empcode || '';

    // -- DATE --
    let date = selectedDate;
    if (!date) {
      const today = new Date();
      date = today.toISOString().split('T')[0];
    }

    // -- LOCATION FILTER --
    let locFilter = '';
    if (Loc_code && Loc_code !== '') {
      if (Array.isArray(Loc_code)) {
        const locValues = Loc_code.map(l => "'" + l + "'").join(',');
        locFilter = 'AND EM.LOCATION IN (' + locValues + ')';
      } else {
        locFilter = "AND EM.LOCATION IN ('" + Loc_code + "')";
      }
    }

    const replacements = { selectedDate: date };

    // 1. Punch approvals pending: In and out punches raised this week awaiting approval
    const punchApprovalsQuery = `
      SELECT COUNT(1) AS CNT
      FROM attendancetable AT WITH (NOLOCK)
      INNER JOIN EmployeeMaster EM WITH (NOLOCK)
        ON AT.Emp_Code = EM.EmpCode
       AND EM.LASTWOR_DATE IS NULL
      WHERE (AT.App_in1 IS NOT NULL OR AT.App_out1 IS NOT NULL OR AT.Mispunch_applied_on IS NOT NULL OR AT.Mispunch_out_applied_on IS NOT NULL)
        AND CAST(AT.DATEOFFICE AS DATE) BETWEEN DATEADD(DAY, -7, :selectedDate) AND :selectedDate
        AND ISNULL(AT.MAN_APPR, 'N') <> 'Y'
        AND ISNULL(AT.MAN_REJ, 'N') <> 'Y'
        AND (AT.Appr_1_Stat IS NULL OR (AT.Appr_1_Stat = 1 AND AT.Appr_2_Stat IS NULL))
        ${locFilter}
    `;

    // 2. Mis-punch requests: Awaiting HOD sign-off
    const mispunchQuery = `
      SELECT COUNT(1) AS CNT
      FROM attendancetable AT WITH (NOLOCK)
      INNER JOIN EmployeeMaster EM WITH (NOLOCK)
        ON AT.Emp_Code = EM.EmpCode
       AND EM.LASTWOR_DATE IS NULL
      WHERE (AT.mipunch_reason IS NOT NULL OR AT.Mispunch_applied_on IS NOT NULL OR AT.Mispunch_out_applied_on IS NOT NULL)
        AND ISNULL(AT.MAN_APPR, 'N') <> 'Y'
        AND ISNULL(AT.MAN_REJ, 'N') <> 'Y'
        AND AT.Appr_1_Stat IS NULL
        ${locFilter}
    `;

    // 3. Comp off not raised: Week-off / Sunday days worked without comp-off raised
    const compOffQuery = `
      SELECT COUNT(1) AS CNT
      FROM attendancetable AT WITH (NOLOCK)
      INNER JOIN EmployeeMaster EM WITH (NOLOCK)
        ON AT.Emp_Code = EM.EmpCode
       AND EM.LASTWOR_DATE IS NULL
      WHERE (AT.STATUS = 'WO' OR DATENAME(WEEKDAY, AT.DATEOFFICE) = 'Sunday')
        AND AT.IN1 IS NOT NULL
        AND ISNULL(AT.comp_off_flag, 'N') = 'N'
        AND CAST(AT.DATEOFFICE AS DATE) BETWEEN DATEADD(DAY, -30, :selectedDate) AND :selectedDate
        ${locFilter}
    `;

    // 4. Shift changes waiting: Approver 1 has not acted
    const shiftRequestQuery = `
      SELECT COUNT(1) AS CNT
      FROM Shift_Request SR WITH (NOLOCK)
      INNER JOIN EmployeeMaster EM WITH (NOLOCK)
        ON SR.EMPCODE = EM.EmpCode
       AND EM.LASTWOR_DATE IS NULL
      WHERE SR.Appr_1_Stat IS NULL
        AND ISNULL(SR.Fin_Appr, 0) = 0
        ${locFilter}
    `;

    const altShiftQuery = `
      SELECT COUNT(1) AS CNT
      FROM WO_Changes_dtl WO WITH (NOLOCK)
      INNER JOIN EmployeeMaster EM WITH (NOLOCK)
        ON WO.EMPCODE = EM.EmpCode
       AND EM.LASTWOR_DATE IS NULL
      WHERE WO.Appr_1_Stat IS NULL
        AND ISNULL(WO.Fin_Appr, 0) = 0
        ${locFilter}
    `;

    let punchApprovalsCount = 0;
    let mispunchCount = 0;
    let compOffCount = 0;
    let shiftChangesCount = 0;

    try {
      const [resPunch] = await sequelize.query(punchApprovalsQuery, { replacements });
      punchApprovalsCount = (resPunch && resPunch[0] && (resPunch[0].CNT || resPunch[0].cnt)) || 0;
    } catch (e) {
      console.error('punchApprovalsQuery error:', e.message);
    }

    try {
      const [resMispunch] = await sequelize.query(mispunchQuery, { replacements });
      mispunchCount = (resMispunch && resMispunch[0] && (resMispunch[0].CNT || resMispunch[0].cnt)) || 0;
    } catch (e) {
      console.error('mispunchQuery error:', e.message);
    }

    try {
      const [resCompOff] = await sequelize.query(compOffQuery, { replacements });
      compOffCount = (resCompOff && resCompOff[0] && (resCompOff[0].CNT || resCompOff[0].cnt)) || 0;
    } catch (e) {
      console.error('compOffQuery error:', e.message);
    }

    try {
      const [resShift] = await sequelize.query(shiftRequestQuery, { replacements });
      shiftChangesCount = (resShift && resShift[0] && (resShift[0].CNT || resShift[0].cnt)) || 0;
    } catch (shiftErr) {
      try {
        const [resAltShift] = await sequelize.query(altShiftQuery, { replacements });
        shiftChangesCount = (resAltShift && resAltShift[0] && (resAltShift[0].CNT || resAltShift[0].cnt)) || 0;
      } catch (e) {
        shiftChangesCount = 0;
      }
    }

    res.json({
      success: true,
      data: {
        punchApprovals: {
          count: Number(punchApprovalsCount),
          title: 'Punch approvals pending',
          subtitle: 'In and out punches raised this week'
        },
        mispunch: {
          count: Number(mispunchCount),
          title: 'Mis-punch requests',
          subtitle: 'Awaiting HOD sign-off'
        },
        compOff: {
          count: Number(compOffCount),
          title: 'Comp off not raised',
          subtitle: 'Week-off days already worked'
        },
        shiftChanges: {
          count: Number(shiftChangesCount),
          title: 'Shift changes waiting',
          subtitle: 'Approver 1 has not acted'
        }
      }
    });

  } catch (err) {
    console.error('❌ getNeedsAttentionData Error:', err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    if (sequelize) await sequelize.close();
  }
};
