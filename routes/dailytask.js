const path = require("path");
const crypto = require("crypto");
const axios = require("axios");
const FormData = require("form-data");
const { QueryTypes } = require("sequelize");
const { dbname } = require("../utils/dbconfig");

const FILE_UPLOAD_BASE_URL = "https://erp.autovyn.com/backend";

function cleanSegment(seg) {
  return String(seg ?? "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

function istDateParts(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const get = (type) => parts.find((p) => p.type === type).value;
  return { YYYY: get("year"), MM: get("month"), DD: get("day") };
}

function buildUploadPath({ dealer, folder, dated = false, date = new Date(), trailingSlash = true } = {}) {
  const { YYYY, MM, DD } = istDateParts(date);
  const segments = [YYYY];
  if (dealer !== null) {
    const code = String(dealer ?? "").split("-")[0].trim().toUpperCase();
    segments.push(code);
  }
  const folders = Array.isArray(folder) ? folder : [folder];
  for (const f of folders) segments.push(cleanSegment(f));
  if (dated) segments.push(MM, DD);
  const joined = segments.filter((s) => s !== "").join("/");
  return trailingSlash ? `${joined}/` : joined;
}

async function uploadTravelBillFile(file, compCode) {
  if (!file) return null;
  const customPath = buildUploadPath({ dealer: compCode, folder: "TRAVEL" });
  const ext = path.extname(file.originalname || "");
  const fileName = `${crypto.randomUUID()}${ext}`;
  const formData = new FormData();
  formData.append("photo", file.buffer, fileName);
  formData.append("customPath", customPath);

  await axios.post(`${FILE_UPLOAD_BASE_URL}/upload-photo`, formData, {
    headers: formData.getHeaders(),
  });

  return `${customPath}${fileName}`;
}

function toFlagChar(val) {
  if (val === undefined || val === null || val === "") return null;
  if (typeof val === "boolean") return val ? "Y" : "N";
  const str = String(val).trim().toUpperCase();
  if (str === "Y" || str === "YES" || str === "1" || str === "TRUE") return "Y";
  if (str === "N" || str === "NO" || str === "0" || str === "FALSE") return "N";
  return str.slice(0, 1);
}

function emptyToNull(val) {
  if (val === undefined || val === null) return null;
  const str = String(val).trim();
  return str === "" ? null : str;
}

async function getExpenseCategoryLimit(sequelize, categoryName, transaction) {
  const [row] = await sequelize.query(
    `SELECT TOP 1 MISC_ADD1
     FROM misc_mst
     WHERE Misc_Type = 696
       AND ISNULL(Export_Type, 1) < 3
       AND UPPER(LTRIM(RTRIM(Misc_Name))) = UPPER(LTRIM(RTRIM(:categoryName)))`,
    {
      replacements: { categoryName: String(categoryName || "").trim() },
      transaction,
      type: QueryTypes.SELECT,
    }
  );
  if (!row || row.MISC_ADD1 === null || row.MISC_ADD1 === undefined) return null;
  const num = Number(String(row.MISC_ADD1).trim());
  return !isNaN(num) && num > 0 ? num : null;
}

async function recalculateAdvanceBalance(sequelize, advanceId, transaction) {
  if (!advanceId) return;
  const [sumRow] = await sequelize.query(
    `SELECT ISNULL(SUM(Expense_Amount), 0) AS totalExp
     FROM dbo.Emp_Travel_Expenses
     WHERE Advance_ID = :Advance_ID
       AND Expense_Status = 'APPROVED'`,
    { replacements: { Advance_ID: advanceId }, transaction, type: QueryTypes.SELECT }
  );
  const totalExp = Number(sumRow?.totalExp || 0);

  await sequelize.query(
    `UPDATE dbo.Emp_Travel_Advance
     SET Total_Expenses = :totalExp,
         Balance_Amount = Advance_Amount - :totalExp
     WHERE UTD = :Advance_ID`,
    {
      replacements: { totalExp, Advance_ID: advanceId },
      transaction,
      type: QueryTypes.UPDATE,
    }
  );
}

// 1. Fetch Daily Task Types from misc_mst (Misc_Type = 691)
exports.getTaskTypeList = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const result = await sequelize.query(
      `SELECT Misc_Code, Misc_Name, Misc_Abbr
       FROM misc_mst
       WHERE Misc_Type = 691 AND ISNULL(Export_Type, 1) < 3
       ORDER BY Misc_Code ASC`,
      { type: QueryTypes.SELECT }
    );

    return res.status(200).send({
      Status: true,
      Message: "Success",
      Result: result,
    });
  } catch (e) {
    console.error("getTaskTypeList error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error fetching task types",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 2. Save Daily Task (supports single task object OR req.body.tasks array for WFH time slots)
exports.saveDailyTask = async function (req, res) {
  let sequelize;
  let t;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const taskList = Array.isArray(req.body.tasks) && req.body.tasks.length > 0
      ? req.body.tasks
      : [req.body];

    for (const item of taskList) {
      if (!emptyToNull(item.Emp_Code) || !emptyToNull(item.Task_Date) || !emptyToNull(item.Task_Type)) {
        return res.status(400).send({
          Status: false,
          Message: "Emp_Code, Task_Date, and Task_Type are mandatory",
        });
      }
    }

    t = await sequelize.transaction();

    for (const item of taskList) {
      await sequelize.query(
        `INSERT INTO dbo.Emp_Daily_Tasks
          (Emp_Code, Task_Date, Task_Type, Client_Name, Location, Remarks, Start_Time, End_Time, Created_By)
         VALUES
          (:Emp_Code, :Task_Date, :Task_Type, :Client_Name, :Location, :Remarks, :Start_Time, :End_Time, :Created_By)`,
        {
          replacements: {
            Emp_Code: String(item.Emp_Code).trim(),
            Task_Date: String(item.Task_Date).trim(),
            Task_Type: String(item.Task_Type).trim(),
            Client_Name: emptyToNull(item.Client_Name),
            Location: emptyToNull(item.Location),
            Remarks: emptyToNull(item.Remarks),
            Start_Time: emptyToNull(item.Start_Time),
            End_Time: emptyToNull(item.End_Time),
            Created_By: emptyToNull(item.Created_By) || String(item.Emp_Code).trim(),
          },
          type: QueryTypes.INSERT,
          transaction: t,
        }
      );
    }

    await t.commit();
    return res.status(200).send({
      Status: true,
      Message: "Task Saved Successfully",
    });
  } catch (e) {
    console.error("saveDailyTask error:", e);
    if (t && !t.finished) await t.rollback();
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error saving daily task",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 3. Update Task Status / Evening Check-out fields by UTD
exports.updateTaskStatus = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const { UTD, Completion_Status, Report_Mailed, Report_Whatsapp, Pending_Remarks, Next_Day_Followup } = req.body;

    if (!UTD) {
      return res.status(400).send({
        Status: false,
        Message: "UTD is mandatory",
      });
    }

    const allowedStatuses = ["Yes", "No", "Partially Completed"];
    if (!Completion_Status || !allowedStatuses.includes(Completion_Status)) {
      return res.status(400).send({
        Status: false,
        Message: "Completion_Status must be 'Yes', 'No', or 'Partially Completed'",
      });
    }

    const [, affectedRows] = await sequelize.query(
      `UPDATE dbo.Emp_Daily_Tasks
       SET Completion_Status = :Completion_Status,
           Report_Mailed = :Report_Mailed,
           Report_Whatsapp = :Report_Whatsapp,
           Pending_Remarks = :Pending_Remarks,
           Next_Day_Followup = :Next_Day_Followup
       WHERE UTD = :UTD`,
      {
        replacements: {
          UTD: Number(UTD),
          Completion_Status,
          Report_Mailed: toFlagChar(Report_Mailed),
          Report_Whatsapp: toFlagChar(Report_Whatsapp),
          Pending_Remarks: emptyToNull(Pending_Remarks),
          Next_Day_Followup: emptyToNull(Next_Day_Followup),
        },
        type: QueryTypes.UPDATE,
      }
    );

    if (!affectedRows) {
      return res.status(404).send({
        Status: false,
        Message: "Task record not found",
      });
    }

    return res.status(200).send({
      Status: true,
      Message: "Task Status Updated Successfully",
    });
  } catch (e) {
    console.error("updateTaskStatus error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error updating task status",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 4. Fetch Today's Tasks & Previous Pending Tasks (No / Partially Completed)
exports.getTodayAndPendingTasks = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const empCode = emptyToNull(req.query.Emp_Code || req.body.Emp_Code);
    const taskDate = emptyToNull(req.query.Task_Date || req.body.Task_Date);

    if (!empCode) {
      return res.status(400).send({
        Status: false,
        Message: "Emp_Code is mandatory",
      });
    }

    const dateFilter = taskDate ? ":Task_Date" : "CAST(GETDATE() AS DATE)";
    const replacements = taskDate ? { Emp_Code: empCode, Task_Date: taskDate } : { Emp_Code: empCode };

    const todayTasks = await sequelize.query(
      `SELECT dt.UTD, dt.Emp_Code, dt.Task_Date, dt.Task_Type,
              m.Misc_Name AS Task_Type_Name,
              dt.Client_Name, dt.Location, dt.Remarks,
              dt.Start_Time, dt.End_Time,
              dt.Completion_Status, dt.Report_Mailed, dt.Report_Whatsapp,
              dt.Pending_Remarks, dt.Next_Day_Followup, dt.CREATED_AT
       FROM dbo.Emp_Daily_Tasks dt
       LEFT JOIN misc_mst m
         ON CAST(m.Misc_Code AS VARCHAR(50)) = dt.Task_Type AND m.Misc_Type = 691
       WHERE dt.Emp_Code = :Emp_Code
         AND dt.Task_Date = ${dateFilter}
       ORDER BY dt.Start_Time ASC, dt.UTD ASC`,
      { replacements, type: QueryTypes.SELECT }
    );

    const pendingTasks = await sequelize.query(
      `SELECT dt.UTD, dt.Emp_Code, dt.Task_Date, dt.Task_Type,
              m.Misc_Name AS Task_Type_Name,
              dt.Client_Name, dt.Location, dt.Remarks,
              dt.Start_Time, dt.End_Time,
              dt.Completion_Status, dt.Report_Mailed, dt.Report_Whatsapp,
              dt.Pending_Remarks, dt.Next_Day_Followup, dt.CREATED_AT
       FROM dbo.Emp_Daily_Tasks dt
       LEFT JOIN misc_mst m
         ON CAST(m.Misc_Code AS VARCHAR(50)) = dt.Task_Type AND m.Misc_Type = 691
       WHERE dt.Emp_Code = :Emp_Code
         AND dt.Task_Date < ${dateFilter}
         AND dt.Completion_Status IN ('No', 'Partially Completed')
       ORDER BY dt.Task_Date DESC, dt.UTD DESC`,
      { replacements, type: QueryTypes.SELECT }
    );

    return res.status(200).send({
      Status: true,
      Message: "Success",
      TodayTasks: todayTasks,
      PendingTasks: pendingTasks,
    });
  } catch (e) {
    console.error("getTodayAndPendingTasks error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error fetching tasks",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 5. Apply for Travel Advance
exports.applyTravelAdvance = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const Emp_Code = emptyToNull(req.body.Emp_Code);
    const Task_UTD = req.body.Task_UTD ? Number(req.body.Task_UTD) : null;
    const Travel_Date = emptyToNull(req.body.Travel_Date);
    const Journey_From = emptyToNull(req.body.Journey_From);
    const Journey_To = emptyToNull(req.body.Journey_To);
    const Journey_Description = emptyToNull(req.body.Journey_Description);
    const Travel_Purpose = emptyToNull(req.body.Travel_Purpose);
    const Client_Location = emptyToNull(req.body.Client_Location);
    const Advance_Amount =
      req.body.Advance_Amount !== undefined && req.body.Advance_Amount !== null && req.body.Advance_Amount !== ""
        ? Number(req.body.Advance_Amount)
        : 0;
    const Created_By = emptyToNull(req.body.Created_By) || Emp_Code;

    if (!Emp_Code || !Travel_Date || !Travel_Purpose || !Client_Location) {
      return res.status(400).send({
        Status: false,
        Message: "Emp_Code, Travel_Date, Travel_Purpose, and Client_Location are mandatory",
      });
    }

    if (Journey_From && Journey_To && Journey_To < Journey_From) {
      return res.status(400).send({
        Status: false,
        Message: "Journey_To date cannot be earlier than Journey_From date",
      });
    }

    if (isNaN(Advance_Amount) || Advance_Amount < 0) {
      return res.status(400).send({
        Status: false,
        Message: "Valid Advance_Amount is required",
      });
    }

    await sequelize.query(
      `INSERT INTO dbo.Emp_Travel_Advance
        (Emp_Code, Task_UTD, Travel_Date, Journey_From, Journey_To, Journey_Description, Travel_Purpose, Client_Location, Advance_Amount, Total_Expenses, Balance_Amount, Created_By)
       VALUES
        (:Emp_Code, :Task_UTD, :Travel_Date, :Journey_From, :Journey_To, :Journey_Description, :Travel_Purpose, :Client_Location, :Advance_Amount, 0, :Advance_Amount, :Created_By)`,
      {
        replacements: {
          Emp_Code,
          Task_UTD,
          Travel_Date,
          Journey_From,
          Journey_To,
          Journey_Description,
          Travel_Purpose,
          Client_Location,
          Advance_Amount,
          Created_By,
        },
        type: QueryTypes.INSERT,
      }
    );

    return res.status(200).send({
      Status: true,
      Message: "Travel Advance Request Submitted Successfully",
    });
  } catch (e) {
    console.error("applyTravelAdvance error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error submitting travel advance request",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 6. Travel Advance Approver View (Exact DocApproverView format using Approval_Matrix module_code = 'Travel')
exports.travelAdvanceApproverView = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const Appr_Code = emptyToNull(req.body.Appr_Code);
    const DateFrom = emptyToNull(req.body.DateFrom);
    const DateTo = emptyToNull(req.body.DateTo);

    if (!Appr_Code) {
      return res.status(400).send({
        Status: false,
        Message: "Appr_Code is mandatory",
        Result: null,
      });
    }

    let dateCondition = "";
    const replacements = { Appr_Code };
    if (DateFrom && DateTo) {
      dateCondition = ` AND (
        CAST(ETA.CREATED_AT AS DATE) BETWEEN :DateFrom AND :DateTo
        OR CAST(ETA.Travel_Date AS DATE) BETWEEN :DateFrom AND :DateTo
        OR CAST(ETA.Appr_1_Date AS DATE) BETWEEN :DateFrom AND :DateTo
        OR CAST(ETA.Appr_2_Date AS DATE) BETWEEN :DateFrom AND :DateTo
        OR CAST(ETA.Appr_3_Date AS DATE) BETWEEN :DateFrom AND :DateTo
      ) `;
      replacements.DateFrom = DateFrom;
      replacements.DateTo = DateTo;
    }

    const query = `
      SELECT * FROM (
        SELECT
          ETA.UTD,
          ETA.Emp_Code,
          ETA.Task_UTD,
          ETA.Travel_Date,
          ETA.Journey_From,
          ETA.Journey_To,
          ETA.Journey_Description,
          ETA.Travel_Purpose,
          ETA.Client_Location,
          ETA.Advance_Amount,
          ETA.Total_Expenses,
          ETA.Balance_Amount,
          ETA.Settlement_Status,
          ETA.Settled_By,
          ETA.Settled_At,
          ETA.Settlement_Remarks,
          ETA.Created_By,
          ETA.CREATED_AT,
          ETA.Appr_1_Code,
          ETA.Appr_1_Stat,
          ETA.Appr_1_Rem,
          ETA.Appr_1_Date,
          ETA.Appr_2_Code,
          ETA.Appr_2_Stat,
          ETA.Appr_2_Rem,
          ETA.Appr_2_Date,
          ETA.Appr_3_Code,
          ETA.Appr_3_Stat,
          ETA.Appr_3_Rem,
          ETA.Appr_3_Date,
          ETA.Fin_Appr,
          (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', ISNULL(EMPLASTNAME, '')) FROM EMPLOYEEMASTER WHERE EMPCODE = ETA.Emp_Code AND Export_Type < 3) AS Emp_Name,
          (SELECT TOP 1 EMPLOYEEDESIGNATION FROM EMPLOYEEMASTER WHERE EMPCODE = ETA.Emp_Code AND Export_Type < 3) AS Designation,
          (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', ISNULL(EMPLASTNAME, '')) FROM EMPLOYEEMASTER WHERE EMPCODE = ETA.Created_By AND Export_Type < 3) AS Created_By_Name,
          CASE
            WHEN ETA.Appr_1_Code = :Appr_Code OR AM.approver1_A = :Appr_Code OR AM.approver1_B = :Appr_Code THEN 1
            WHEN ETA.Appr_2_Code = :Appr_Code OR AM.approver2_A = :Appr_Code OR AM.approver2_B = :Appr_Code THEN 2
            WHEN ETA.Appr_3_Code = :Appr_Code OR AM.approver3_A = :Appr_Code OR AM.approver3_B = :Appr_Code THEN 3
            ELSE 0
          END AS Current_Appr_Level,
          CASE
            WHEN ETA.Appr_1_Code = :Appr_Code OR AM.approver1_A = :Appr_Code OR AM.approver1_B = :Appr_Code THEN ETA.Appr_1_Stat
            WHEN ETA.Appr_2_Code = :Appr_Code OR AM.approver2_A = :Appr_Code OR AM.approver2_B = :Appr_Code THEN ETA.Appr_2_Stat
            WHEN ETA.Appr_3_Code = :Appr_Code OR AM.approver3_A = :Appr_Code OR AM.approver3_B = :Appr_Code THEN ETA.Appr_3_Stat
            ELSE NULL
          END AS status_khud_ka,
          CASE
            WHEN ETA.Fin_Appr IS NOT NULL THEN 0
            WHEN (AM.approver1_A = :Appr_Code OR AM.approver1_B = :Appr_Code) AND ETA.Appr_1_Stat IS NULL THEN 1
            WHEN (AM.approver2_A = :Appr_Code OR AM.approver2_B = :Appr_Code) AND ETA.Appr_1_Stat IS NOT NULL AND ETA.Appr_2_Stat IS NULL THEN 1
            WHEN (AM.approver3_A = :Appr_Code OR AM.approver3_B = :Appr_Code) AND ETA.Appr_2_Stat IS NOT NULL AND ETA.Appr_3_Stat IS NULL THEN 1
            ELSE 0
          END AS is_pending_for_me,
          CASE
            WHEN ETA.Fin_Appr = 1 THEN 'APPROVED'
            WHEN ETA.Fin_Appr = 0 THEN 'REJECTED'
            ELSE 'PENDING'
          END AS Overall_Status,
          CASE
            WHEN ETA.Appr_1_Stat IS NOT NULL OR ETA.Appr_1_Code IS NOT NULL THEN (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', ISNULL(EMPLASTNAME, '')) FROM EMPLOYEEMASTER WHERE EMPCODE = ISNULL(ETA.Appr_1_Code, AM.approver1_A) AND Export_Type < 3)
            WHEN ETA.Fin_Appr IS NULL AND (AM.approver1_A IS NOT NULL OR AM.approver1_B IS NOT NULL) THEN (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', ISNULL(EMPLASTNAME, '')) FROM EMPLOYEEMASTER WHERE EMPCODE = AM.approver1_A AND Export_Type < 3)
            ELSE NULL
          END AS apr1_name,
          CASE
            WHEN ETA.Appr_2_Stat IS NOT NULL OR ETA.Appr_2_Code IS NOT NULL THEN (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', ISNULL(EMPLASTNAME, '')) FROM EMPLOYEEMASTER WHERE EMPCODE = ISNULL(ETA.Appr_2_Code, AM.approver2_A) AND Export_Type < 3)
            WHEN ETA.Fin_Appr IS NULL AND (AM.approver2_A IS NOT NULL OR AM.approver2_B IS NOT NULL) THEN (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', ISNULL(EMPLASTNAME, '')) FROM EMPLOYEEMASTER WHERE EMPCODE = AM.approver2_A AND Export_Type < 3)
            ELSE NULL
          END AS apr2_name,
          CASE
            WHEN ETA.Appr_3_Stat IS NOT NULL OR ETA.Appr_3_Code IS NOT NULL THEN (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', ISNULL(EMPLASTNAME, '')) FROM EMPLOYEEMASTER WHERE EMPCODE = ISNULL(ETA.Appr_3_Code, AM.approver3_A) AND Export_Type < 3)
            WHEN ETA.Fin_Appr IS NULL AND (AM.approver3_A IS NOT NULL OR AM.approver3_B IS NOT NULL) THEN (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', ISNULL(EMPLASTNAME, '')) FROM EMPLOYEEMASTER WHERE EMPCODE = AM.approver3_A AND Export_Type < 3)
            ELSE NULL
          END AS apr3_name
        FROM dbo.Emp_Travel_Advance ETA
        OUTER APPLY (
          SELECT TOP 1 *
          FROM Approval_Matrix AM
          WHERE AM.EMPCODE COLLATE database_default = ETA.Emp_Code COLLATE database_default
            AND AM.module_code = 'Travel_Advance'
        ) AM
        WHERE (
          (AM.approver1_A = :Appr_Code OR AM.approver1_B = :Appr_Code OR ETA.Appr_1_Code = :Appr_Code)
          OR
          (
            (AM.approver2_A = :Appr_Code OR AM.approver2_B = :Appr_Code OR ETA.Appr_2_Code = :Appr_Code)
            AND (
              (ETA.Fin_Appr IS NULL AND (ETA.Appr_1_Stat IS NOT NULL OR (AM.approver1_A IS NULL AND AM.approver1_B IS NULL)))
              OR
              (ETA.Appr_2_Stat IS NOT NULL OR ETA.Appr_2_Code = :Appr_Code)
            )
          )
          OR
          (
            (AM.approver3_A = :Appr_Code OR AM.approver3_B = :Appr_Code OR ETA.Appr_3_Code = :Appr_Code)
            AND (
              (ETA.Fin_Appr IS NULL AND (ETA.Appr_2_Stat IS NOT NULL OR (AM.approver2_A IS NULL AND AM.approver2_B IS NULL)))
              OR
              (ETA.Appr_3_Stat IS NOT NULL OR ETA.Appr_3_Code = :Appr_Code)
            )
          )
        )
        ${dateCondition}
      ) AS T
      ORDER BY T.UTD DESC
    `;

    const result = await sequelize.query(query, {
      replacements,
      type: QueryTypes.SELECT,
    });

    return res.status(200).send({
      Status: true,
      Message: "Success",
      Result: result,
    });
  } catch (e) {
    console.error("travelAdvanceApproverView error:", e);
    return res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching travel advance approval data",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 7. Approve Travel Advance (Exact DocApproveBy2 pattern)
exports.approveTravelAdvance = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const mainData = req.body.tran_id || req.body.UTD || req.body.mainData;
    const Appr_Code = emptyToNull(req.body.Appr_Code);
    const Remark = req.body.Remark ? String(req.body.Remark) : "";

    if (!Appr_Code) {
      return res.status(400).send({
        Status: false,
        Message: "Appr_Code is mandatory",
      });
    }

    if (!mainData || (Array.isArray(mainData) && mainData.length === 0)) {
      return res.status(400).send({
        Status: false,
        Message: "Please select the travel advance entry to approve",
      });
    }

    const dataList = Array.isArray(mainData) ? mainData : [mainData];

    await processTravelAdvanceApproval(dataList, sequelize, Appr_Code, Remark);

    return res.status(200).send({
      Status: true,
      Message: "Travel Advance Approved Successfully",
    });
  } catch (e) {
    console.error("approveTravelAdvance error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Internal Server Error",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

async function processTravelAdvanceApproval(dataList, sequelize, Appr_Code, Remark) {
  const t = await sequelize.transaction();
  try {
    for (const item of dataList) {
      let utd =
        item?.rowData?.UTD ||
        item?.UTD ||
        item?.id ||
        item?.tran_id ||
        item?.rowData?.tran_id ||
        item;
      if (typeof utd === "object" && utd !== null) {
        utd = utd.UTD || utd.id || utd.tran_id;
      }

      const [advRecord] = await sequelize.query(
        `SELECT * FROM dbo.Emp_Travel_Advance WHERE UTD = :utd`,
        { replacements: { utd }, transaction: t, type: QueryTypes.SELECT }
      );

      if (!advRecord) {
        throw new Error(`Travel advance record with UTD ${utd} not found`);
      }

      if (advRecord.Fin_Appr === 1) {
        throw new Error(`Travel advance with UTD ${utd} is already finalized and approved`);
      }
      if (advRecord.Fin_Appr === 0) {
        throw new Error(`Travel advance with UTD ${utd} was already rejected`);
      }

      const empCode = advRecord.Emp_Code;
      const [approvers] = await sequelize.query(
        `SELECT TOP 1 * FROM Approval_Matrix WHERE EMPCODE = :empCode AND module_code = 'Travel_Advance'`,
        { replacements: { empCode }, transaction: t, type: QueryTypes.SELECT }
      );

      if (!approvers) {
        throw new Error(`Approval Matrix not configured for employee ${empCode} with module 'Travel'`);
      }

      let ApprovalLevel = 0;
      const apprLower = Appr_Code.toLowerCase();
      if (
        [approvers.approver1_A, approvers.approver1_B]
          .filter(Boolean)
          .map((a) => String(a).trim().toLowerCase())
          .includes(apprLower)
      ) {
        ApprovalLevel = 1;
      } else if (
        [approvers.approver2_A, approvers.approver2_B]
          .filter(Boolean)
          .map((a) => String(a).trim().toLowerCase())
          .includes(apprLower)
      ) {
        ApprovalLevel = 2;
      } else if (
        [approvers.approver3_A, approvers.approver3_B]
          .filter(Boolean)
          .map((a) => String(a).trim().toLowerCase())
          .includes(apprLower)
      ) {
        ApprovalLevel = 3;
      }

      if (ApprovalLevel === 0) {
        throw new Error(`Approver ${Appr_Code} is not authorized to approve travel advance for employee ${empCode}`);
      }

      if (ApprovalLevel === 1) {
        if (advRecord.Appr_1_Stat !== null) {
          throw new Error(`Level 1 approval already processed for UTD ${utd}`);
        }
      } else if (ApprovalLevel === 2) {
        if (advRecord.Appr_1_Stat === null && (approvers.approver1_A || approvers.approver1_B)) {
          throw new Error(`Level 2 cannot approve before Level 1 has processed for UTD ${utd}`);
        }
        if (advRecord.Appr_2_Stat !== null) {
          throw new Error(`Level 2 approval already processed for UTD ${utd}`);
        }
      } else if (ApprovalLevel === 3) {
        if (advRecord.Appr_2_Stat === null && (approvers.approver2_A || approvers.approver2_B)) {
          throw new Error(`Level 3 cannot approve before Level 2 has processed for UTD ${utd}`);
        }
        if (advRecord.Appr_3_Stat !== null) {
          throw new Error(`Level 3 approval already processed for UTD ${utd}`);
        }
      }

      let maxApprovalLevel = 1;
      if (approvers.approver3_A || approvers.approver3_B) {
        maxApprovalLevel = 3;
      } else if (approvers.approver2_A || approvers.approver2_B) {
        maxApprovalLevel = 2;
      } else if (approvers.approver1_A || approvers.approver1_B) {
        maxApprovalLevel = 1;
      }

      const isFinal = ApprovalLevel >= maxApprovalLevel;

      await sequelize.query(
        `UPDATE dbo.Emp_Travel_Advance
         SET Appr_${ApprovalLevel}_Code = :Appr_Code,
             Appr_${ApprovalLevel}_Stat = 1,
             Appr_${ApprovalLevel}_Rem  = :Remark,
             Appr_${ApprovalLevel}_Date = GETDATE()
             ${isFinal ? ", Fin_Appr = 1" : ""}
         WHERE UTD = :utd`,
        {
          replacements: { utd, Appr_Code, Remark },
          transaction: t,
          type: QueryTypes.UPDATE,
        }
      );
    }

    await t.commit();
  } catch (err) {
    if (!t.finished) await t.rollback();
    throw err;
  }
}

// 8. Reject Travel Advance (Exact DocRejectBy2 pattern)
exports.rejectTravelAdvance = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const mainData = req.body.tran_id || req.body.UTD || req.body.mainData;
    const Appr_Code = emptyToNull(req.body.Appr_Code);
    const Remark = req.body.Remark ? String(req.body.Remark) : "";

    if (!Appr_Code) {
      return res.status(400).send({
        Status: false,
        Message: "Appr_Code is mandatory",
      });
    }

    if (!mainData || (Array.isArray(mainData) && mainData.length === 0)) {
      return res.status(400).send({
        Status: false,
        Message: "Please select the travel advance entry to reject",
      });
    }

    const dataList = Array.isArray(mainData) ? mainData : [mainData];

    await processTravelAdvanceRejection(dataList, sequelize, Appr_Code, Remark);

    return res.status(200).send({
      Status: true,
      Message: "Travel Advance Request Rejected Successfully",
    });
  } catch (e) {
    console.error("rejectTravelAdvance error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Internal Server Error",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

async function processTravelAdvanceRejection(dataList, sequelize, Appr_Code, Remark) {
  const t = await sequelize.transaction();
  try {
    for (const item of dataList) {
      let utd =
        item?.rowData?.UTD ||
        item?.UTD ||
        item?.id ||
        item?.tran_id ||
        item?.rowData?.tran_id ||
        item;
      if (typeof utd === "object" && utd !== null) {
        utd = utd.UTD || utd.id || utd.tran_id;
      }

      const [advRecord] = await sequelize.query(
        `SELECT * FROM dbo.Emp_Travel_Advance WHERE UTD = :utd`,
        { replacements: { utd }, transaction: t, type: QueryTypes.SELECT }
      );

      if (!advRecord) {
        throw new Error(`Travel advance record with UTD ${utd} not found`);
      }

      if (advRecord.Fin_Appr !== null) {
        throw new Error(`Travel advance with UTD ${utd} is already processed (Fin_Appr: ${advRecord.Fin_Appr})`);
      }

      const empCode = advRecord.Emp_Code;
      const [approvers] = await sequelize.query(
        `SELECT TOP 1 * FROM Approval_Matrix WHERE EMPCODE = :empCode AND module_code = 'Travel_Advance'`,
        { replacements: { empCode }, transaction: t, type: QueryTypes.SELECT }
      );

      if (!approvers) {
        throw new Error(`Approval Matrix not configured for employee ${empCode} with module 'Travel_Expenses'`);
      }

      let ApprovalLevel = 0;
      const apprLower = Appr_Code.toLowerCase();
      if (
        [approvers.approver1_A, approvers.approver1_B]
          .filter(Boolean)
          .map((a) => String(a).trim().toLowerCase())
          .includes(apprLower)
      ) {
        ApprovalLevel = 1;
      } else if (
        [approvers.approver2_A, approvers.approver2_B]
          .filter(Boolean)
          .map((a) => String(a).trim().toLowerCase())
          .includes(apprLower)
      ) {
        ApprovalLevel = 2;
      } else if (
        [approvers.approver3_A, approvers.approver3_B]
          .filter(Boolean)
          .map((a) => String(a).trim().toLowerCase())
          .includes(apprLower)
      ) {
        ApprovalLevel = 3;
      }

      if (ApprovalLevel === 0) {
        throw new Error(`Approver ${Appr_Code} is not authorized to reject travel advance for employee ${empCode}`);
      }

      if (ApprovalLevel === 1) {
        if (advRecord.Appr_1_Stat !== null) {
          throw new Error(`Level 1 approval already processed for UTD ${utd}`);
        }
      } else if (ApprovalLevel === 2) {
        if (advRecord.Appr_1_Stat === null && (approvers.approver1_A || approvers.approver1_B)) {
          throw new Error(`Level 2 cannot reject before Level 1 has processed for UTD ${utd}`);
        }
        if (advRecord.Appr_2_Stat !== null) {
          throw new Error(`Level 2 approval already processed for UTD ${utd}`);
        }
      } else if (ApprovalLevel === 3) {
        if (advRecord.Appr_2_Stat === null && (approvers.approver2_A || approvers.approver2_B)) {
          throw new Error(`Level 3 cannot reject before Level 2 has processed for UTD ${utd}`);
        }
        if (advRecord.Appr_3_Stat !== null) {
          throw new Error(`Level 3 approval already processed for UTD ${utd}`);
        }
      }

      await sequelize.query(
        `UPDATE dbo.Emp_Travel_Advance
         SET Appr_${ApprovalLevel}_Code = :Appr_Code,
             Appr_${ApprovalLevel}_Stat = 0,
             Appr_${ApprovalLevel}_Rem  = :Remark,
             Appr_${ApprovalLevel}_Date = GETDATE(),
             Fin_Appr = 0
         WHERE UTD = :utd`,
        {
          replacements: { utd, Appr_Code, Remark },
          transaction: t,
          type: QueryTypes.UPDATE,
        }
      );
    }

    await t.commit();
  } catch (err) {
    if (!t.finished) await t.rollback();
    throw err;
  }
}

// 9. Get Employee's Travel Advances & Open Ledger Summary
exports.getMyTravelAdvances = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const Emp_Code = emptyToNull(req.query.Emp_Code || req.body.Emp_Code);
    if (!Emp_Code) {
      return res.status(400).send({
        Status: false,
        Message: "Emp_Code is mandatory",
      });
    }

    const rows = await sequelize.query(
      `SELECT ta.*,
              dt.Client_Name AS Linked_Task_Client,
              dt.Location AS Linked_Task_Location,
              dt.Task_Date AS Linked_Task_Date,
              CASE
                WHEN ta.Fin_Appr = 1 THEN 'APPROVED'
                WHEN ta.Fin_Appr = 0 THEN 'REJECTED'
                ELSE 'PENDING'
              END AS Overall_Status,
              CASE
                WHEN ta.Settlement_Status = 1 THEN 'Settled'
                ELSE 'Unsettled'
              END AS Settlement_Status_Text
       FROM dbo.Emp_Travel_Advance ta
       LEFT JOIN dbo.Emp_Daily_Tasks dt ON dt.UTD = ta.Task_UTD
       WHERE ta.Emp_Code = :Emp_Code
       ORDER BY ta.Travel_Date DESC, ta.UTD DESC`,
      {
        replacements: { Emp_Code },
        type: QueryTypes.SELECT,
      }
    );

    const ledgerSummaryRows = await sequelize.query(
      `SELECT
         ISNULL(SUM(Advance_Amount), 0) AS Total_Approved_Advance,
         ISNULL(SUM(Total_Expenses), 0) AS Total_Expenses,
         ISNULL(SUM(Balance_Amount), 0) AS Net_Ledger_Balance
       FROM dbo.Emp_Travel_Advance
       WHERE Emp_Code = :Emp_Code
         AND Fin_Appr = 1
         AND Settlement_Status IS NULL`,
      {
        replacements: { Emp_Code },
        type: QueryTypes.SELECT,
      }
    );

    return res.status(200).send({
      Status: true,
      Message: "Success",
      Result: rows,
      LedgerSummary: ledgerSummaryRows[0] || {
        Total_Approved_Advance: 0,
        Total_Expenses: 0,
        Net_Ledger_Balance: 0,
      },
    });
  } catch (e) {
    console.error("getMyTravelAdvances error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error fetching travel advances",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 10. Add Travel Expense & Auto-Update Emp_Travel_Advance Total_Expenses / Balance_Amount
exports.addTravelExpense = async function (req, res) {
  let sequelize;
  let t;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const Emp_Code = emptyToNull(req.body.Emp_Code);
    const Advance_ID = req.body.Advance_ID ? Number(req.body.Advance_ID) : null;
    const Created_By = emptyToNull(req.body.Created_By) || Emp_Code;

    let expenseList = [];
    if (req.body.expenses) {
      expenseList =
        typeof req.body.expenses === "string"
          ? JSON.parse(req.body.expenses)
          : req.body.expenses;
    } else {
      expenseList = [
        {
          Expense_Date: req.body.Expense_Date,
          Expense_Category: req.body.Expense_Category,
          Expense_Amount: req.body.Expense_Amount,
          Remarks: req.body.Remarks,
        },
      ];
    }

    if (!Emp_Code) {
      return res.status(400).send({
        Status: false,
        Message: "Emp_Code is mandatory",
      });
    }

    if (!Array.isArray(expenseList) || expenseList.length === 0) {
      return res.status(400).send({
        Status: false,
        Message: "At least one expense entry is required",
      });
    }

    for (const exp of expenseList) {
      const amt = Number(exp.Expense_Amount);
      if (!emptyToNull(exp.Expense_Date) || !emptyToNull(exp.Expense_Category) || isNaN(amt) || amt <= 0) {
        return res.status(400).send({
          Status: false,
          Message: "Expense_Date, Expense_Category, and valid Expense_Amount (> 0) are mandatory",
        });
      }
    }

    t = await sequelize.transaction();

    if (Advance_ID) {
      const [advRow] = await sequelize.query(
        `SELECT UTD, Fin_Appr, Settlement_Status FROM dbo.Emp_Travel_Advance WHERE UTD = :Advance_ID`,
        { replacements: { Advance_ID }, transaction: t, type: QueryTypes.SELECT }
      );
      if (!advRow) {
        await t.rollback();
        return res.status(404).send({
          Status: false,
          Message: "Linked Travel Advance record not found",
        });
      }
      if (advRow.Fin_Appr !== 1) {
        await t.rollback();
        return res.status(400).send({
          Status: false,
          Message: "Expenses can only be added against an Approved Travel Advance",
        });
      }
      if (advRow.Settlement_Status === 1) {
        await t.rollback();
        return res.status(400).send({
          Status: false,
          Message: "This Travel Advance is already settled",
        });
      }
    }

    const files = Array.isArray(req.files) ? req.files : [];

    for (let i = 0; i < expenseList.length; i++) {
      const exp = expenseList[i];
      const matchedFile = files[i] || files[0] || null;
      let billPath = emptyToNull(exp.Bill_Path);

      const fixedLimit = await getExpenseCategoryLimit(sequelize, exp.Expense_Category, t);
      const isLimitExceeded = fixedLimit !== null && Number(exp.Expense_Amount) > fixedLimit;

      if (isLimitExceeded && !matchedFile && !billPath) {
        await t.rollback();
        return res.status(400).send({
          Status: false,
          Message: `Bill image is mandatory when ${exp.Expense_Category} exceeds fixed limit (₹${fixedLimit})`,
        });
      }

      if (matchedFile) {
        billPath = await uploadTravelBillFile(matchedFile, req.headers.compcode);
      }

      const approvalRequired = isLimitExceeded ? 1 : 0;
      const expenseStatus = isLimitExceeded ? "PENDING" : "APPROVED";
      const finAppr = isLimitExceeded ? null : 1;

      await sequelize.query(
        `INSERT INTO dbo.Emp_Travel_Expenses
          (Advance_ID, Emp_Code, Expense_Date, Expense_Category, Expense_Amount, Bill_Path, Remarks, Created_By, Approval_Required, Expense_Status, Fin_Appr)
         VALUES
          (:Advance_ID, :Emp_Code, :Expense_Date, :Expense_Category, :Expense_Amount, :Bill_Path, :Remarks, :Created_By, :Approval_Required, :Expense_Status, :Fin_Appr)`,
        {
          replacements: {
            Advance_ID,
            Emp_Code,
            Expense_Date: String(exp.Expense_Date).trim(),
            Expense_Category: String(exp.Expense_Category).trim(),
            Expense_Amount: Number(exp.Expense_Amount),
            Bill_Path: billPath,
            Remarks: emptyToNull(exp.Remarks),
            Created_By,
            Approval_Required: approvalRequired,
            Expense_Status: expenseStatus,
            Fin_Appr: finAppr,
          },
          transaction: t,
          type: QueryTypes.INSERT,
        }
      );
    }

    if (Advance_ID) {
      await recalculateAdvanceBalance(sequelize, Advance_ID, t);
    }

    await t.commit();
    return res.status(200).send({
      Status: true,
      Message: "Travel Expense Saved Successfully",
    });
  } catch (e) {
    console.error("addTravelExpense error:", e);
    if (t && !t.finished) await t.rollback();
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error saving travel expense",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 11. Get Travel Expenses (by Emp_Code and/or Advance_ID)
exports.getTravelExpenses = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const Emp_Code = emptyToNull(req.query.Emp_Code || req.body.Emp_Code);
    const Advance_ID = req.query.Advance_ID || req.body.Advance_ID
      ? Number(req.query.Advance_ID || req.body.Advance_ID)
      : null;

    if (!Emp_Code && !Advance_ID) {
      return res.status(400).send({
        Status: false,
        Message: "Emp_Code or Advance_ID is mandatory",
      });
    }

    const conditions = [];
    const replacements = {};
    if (Emp_Code) {
      conditions.push("te.Emp_Code = :Emp_Code");
      replacements.Emp_Code = Emp_Code;
    }
    if (Advance_ID) {
      conditions.push("te.Advance_ID = :Advance_ID");
      replacements.Advance_ID = Advance_ID;
    }

    const rows = await sequelize.query(
      `SELECT te.*,
              ta.Travel_Date,
              ta.Travel_Purpose,
              ta.Client_Location,
              ta.Advance_Amount,
              ta.Total_Expenses,
              ta.Balance_Amount,
              ta.Settlement_Status
       FROM dbo.Emp_Travel_Expenses te
       LEFT JOIN dbo.Emp_Travel_Advance ta ON ta.UTD = te.Advance_ID
       WHERE ${conditions.join(" AND ")}
       ORDER BY te.Expense_Date DESC, te.UTD DESC`,
      {
        replacements,
        type: QueryTypes.SELECT,
      }
    );

    return res.status(200).send({
      Status: true,
      Message: "Success",
      Result: rows,
    });
  } catch (e) {
    console.error("getTravelExpenses error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error fetching travel expenses",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 12. Settle Travel Advance (Mark Settlement_Status = 1)
exports.settleTravelAdvance = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const UTD = Number(req.body.UTD || req.body.Advance_ID);
    const Settled_By = emptyToNull(req.body.Settled_By);
    const Settlement_Remarks = emptyToNull(req.body.Settlement_Remarks);

    if (!UTD || !Settled_By) {
      return res.status(400).send({
        Status: false,
        Message: "UTD and Settled_By are mandatory",
      });
    }

    const [advRow] = await sequelize.query(
      `SELECT UTD, Fin_Appr, Settlement_Status FROM dbo.Emp_Travel_Advance WHERE UTD = :UTD`,
      { replacements: { UTD }, type: QueryTypes.SELECT }
    );

    if (!advRow) {
      return res.status(404).send({
        Status: false,
        Message: "Travel advance record not found",
      });
    }

    if (advRow.Fin_Appr !== 1) {
      return res.status(400).send({
        Status: false,
        Message: "Only finally approved travel advances can be settled",
      });
    }

    if (advRow.Settlement_Status === 1) {
      return res.status(400).send({
        Status: false,
        Message: "Travel advance is already settled",
      });
    }

    await sequelize.query(
      `UPDATE dbo.Emp_Travel_Advance
       SET Settlement_Status = 1,
           Settled_By = :Settled_By,
           Settled_At = GETDATE(),
           Settlement_Remarks = :Settlement_Remarks
       WHERE UTD = :UTD AND Fin_Appr = 1 AND Settlement_Status IS NULL`,
      {
        replacements: { UTD, Settled_By, Settlement_Remarks },
        type: QueryTypes.UPDATE,
      }
    );

    return res.status(200).send({
      Status: true,
      Message: "Travel Advance Settled Successfully",
    });
  } catch (e) {
    console.error("settleTravelAdvance error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error settling travel advance",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 13. Update Travel Expense & Auto-Recalculate Emp_Travel_Advance
exports.updateTravelExpense = async function (req, res) {
  let sequelize;
  let t;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const UTD = Number(req.body.UTD);
    const Expense_Date = emptyToNull(req.body.Expense_Date);
    const Expense_Category = emptyToNull(req.body.Expense_Category);
    const Expense_Amount = Number(req.body.Expense_Amount);
    const Remarks = emptyToNull(req.body.Remarks);

    if (!UTD || !Expense_Date || !Expense_Category || isNaN(Expense_Amount) || Expense_Amount <= 0) {
      return res.status(400).send({
        Status: false,
        Message: "UTD, Expense_Date, Expense_Category, and valid Expense_Amount (> 0) are mandatory",
      });
    }

    t = await sequelize.transaction();

    const [existingExp] = await sequelize.query(
      `SELECT UTD, Advance_ID, Bill_Path FROM dbo.Emp_Travel_Expenses WHERE UTD = :UTD`,
      { replacements: { UTD }, transaction: t, type: QueryTypes.SELECT }
    );

    if (!existingExp) {
      await t.rollback();
      return res.status(404).send({
        Status: false,
        Message: "Travel expense record not found",
      });
    }

    const Advance_ID = existingExp.Advance_ID ? Number(existingExp.Advance_ID) : null;
    if (Advance_ID) {
      const [advRow] = await sequelize.query(
        `SELECT UTD, Settlement_Status FROM dbo.Emp_Travel_Advance WHERE UTD = :Advance_ID`,
        { replacements: { Advance_ID }, transaction: t, type: QueryTypes.SELECT }
      );
      if (advRow && advRow.Settlement_Status === 1) {
        await t.rollback();
        return res.status(400).send({
          Status: false,
          Message: "Cannot edit expense for an already settled travel advance",
        });
      }
    }

    const files = Array.isArray(req.files) ? req.files : [];
    let billPath = existingExp.Bill_Path || null;

    const fixedLimit = await getExpenseCategoryLimit(sequelize, Expense_Category, t);
    const isLimitExceeded = fixedLimit !== null && Expense_Amount > fixedLimit;

    if (isLimitExceeded && !(files.length > 0 && files[0]) && !billPath) {
      await t.rollback();
      return res.status(400).send({
        Status: false,
        Message: `Bill image is mandatory when ${Expense_Category} exceeds fixed limit (₹${fixedLimit})`,
      });
    }

    if (files.length > 0 && files[0]) {
      billPath = await uploadTravelBillFile(files[0], req.headers.compcode);
    }

    const approvalRequired = isLimitExceeded ? 1 : 0;
    const expenseStatus = isLimitExceeded ? "PENDING" : "APPROVED";
    const finAppr = isLimitExceeded ? null : 1;

    await sequelize.query(
      `UPDATE dbo.Emp_Travel_Expenses
       SET Expense_Date = :Expense_Date,
           Expense_Category = :Expense_Category,
           Expense_Amount = :Expense_Amount,
           Bill_Path = :Bill_Path,
           Remarks = :Remarks,
           Approval_Required = :Approval_Required,
           Expense_Status = :Expense_Status,
           Fin_Appr = :Fin_Appr
       WHERE UTD = :UTD`,
      {
        replacements: {
          UTD,
          Expense_Date,
          Expense_Category,
          Expense_Amount,
          Bill_Path: billPath,
          Remarks,
          Approval_Required: approvalRequired,
          Expense_Status: expenseStatus,
          Fin_Appr: finAppr,
        },
        transaction: t,
        type: QueryTypes.UPDATE,
      }
    );

    if (Advance_ID) {
      await recalculateAdvanceBalance(sequelize, Advance_ID, t);
    }

    await t.commit();
    return res.status(200).send({
      Status: true,
      Message: "Travel Expense Updated Successfully",
    });
  } catch (e) {
    console.error("updateTravelExpense error:", e);
    if (t && !t.finished) await t.rollback();
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error updating travel expense",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 14. Update Daily Task details by UTD
exports.updateDailyTask = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const UTD = Number(req.body.UTD);
    const Task_Type = emptyToNull(req.body.Task_Type);
    const Client_Name = emptyToNull(req.body.Client_Name);
    const Location = emptyToNull(req.body.Location);
    const Remarks = emptyToNull(req.body.Remarks);
    const Start_Time = emptyToNull(req.body.Start_Time);
    const End_Time = emptyToNull(req.body.End_Time);

    if (!UTD || !Task_Type) {
      return res.status(400).send({
        Status: false,
        Message: "UTD and Task_Type are mandatory",
      });
    }

    const [, affectedRows] = await sequelize.query(
      `UPDATE dbo.Emp_Daily_Tasks
       SET Task_Type = :Task_Type,
           Client_Name = :Client_Name,
           Location = :Location,
           Remarks = :Remarks,
           Start_Time = :Start_Time,
           End_Time = :End_Time
       WHERE UTD = :UTD`,
      {
        replacements: {
          UTD,
          Task_Type,
          Client_Name,
          Location,
          Remarks,
          Start_Time,
          End_Time,
        },
        type: QueryTypes.UPDATE,
      }
    );

    if (!affectedRows) {
      return res.status(404).send({
        Status: false,
        Message: "Task record not found",
      });
    }

    return res.status(200).send({
      Status: true,
      Message: "Task Updated Successfully",
    });
  } catch (e) {
    console.error("updateDailyTask error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error updating daily task",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 15. Employee Expense Report (for Senior Authority)
exports.getEmployeeExpenseReport = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const Emp_Code = emptyToNull(req.body.Emp_Code || req.query.Emp_Code);
    const DateFrom = emptyToNull(req.body.DateFrom || req.query.DateFrom);
    const DateTo = emptyToNull(req.body.DateTo || req.query.DateTo);
    const Status = emptyToNull(req.body.Status || req.query.Status);

    const conditions = [];
    const replacements = {};

    if (Emp_Code) {
      conditions.push("te.Emp_Code = :Emp_Code");
      replacements.Emp_Code = Emp_Code;
    }

    if (DateFrom && DateTo) {
      conditions.push("CAST(te.Expense_Date AS DATE) BETWEEN :DateFrom AND :DateTo");
      replacements.DateFrom = DateFrom;
      replacements.DateTo = DateTo;
    } else if (DateFrom) {
      conditions.push("CAST(te.Expense_Date AS DATE) >= :DateFrom");
      replacements.DateFrom = DateFrom;
    } else if (DateTo) {
      conditions.push("CAST(te.Expense_Date AS DATE) <= :DateTo");
      replacements.DateTo = DateTo;
    }

    if (Status) {
      const st = Status.toUpperCase();
      if (st === "APPROVED") {
        conditions.push("ta.Fin_Appr = 1");
      } else if (st === "PENDING") {
        conditions.push("ta.Fin_Appr IS NULL AND te.Advance_ID IS NOT NULL");
      } else if (st === "REJECTED") {
        conditions.push("ta.Fin_Appr = 0");
      } else if (st === "SETTLED") {
        conditions.push("ta.Settlement_Status = 1");
      } else if (st === "UNSETTLED") {
        conditions.push("ta.Fin_Appr = 1 AND ta.Settlement_Status IS NULL");
      }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const rows = await sequelize.query(
      `SELECT te.UTD,
              te.Advance_ID,
              te.Emp_Code,
              (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', ISNULL(EMPLASTNAME, ''))
               FROM EMPLOYEEMASTER
               WHERE EMPCODE = te.Emp_Code AND Export_Type < 3) AS Emp_Name,
              (SELECT TOP 1 EMPLOYEEDESIGNATION
               FROM EMPLOYEEMASTER
               WHERE EMPCODE = te.Emp_Code AND Export_Type < 3) AS Designation,
              te.Expense_Date,
              te.Expense_Category,
              te.Expense_Amount,
              te.Bill_Path,
              te.Remarks,
              te.CREATED_AT,
              ta.Travel_Date,
              ta.Travel_Purpose,
              ta.Client_Location,
              ISNULL(ta.Advance_Amount, 0) AS Advance_Amount,
              ISNULL(ta.Total_Expenses, 0) AS Total_Expenses,
              ISNULL(ta.Balance_Amount, 0) AS Balance_Amount,
              ta.Fin_Appr,
              ta.Settlement_Status,
              ta.Settled_At,
              CASE
                WHEN te.Advance_ID IS NULL THEN 'NO ADVANCE'
                WHEN ta.Fin_Appr = 1 THEN 'APPROVED'
                WHEN ta.Fin_Appr = 0 THEN 'REJECTED'
                ELSE 'PENDING'
              END AS Overall_Status,
              CASE
                WHEN ta.Settlement_Status = 1 THEN 'Settled'
                ELSE 'Unsettled'
              END AS Settlement_Status_Text
       FROM dbo.Emp_Travel_Expenses te
       LEFT JOIN dbo.Emp_Travel_Advance ta ON ta.UTD = te.Advance_ID
       ${whereClause}
       ORDER BY te.Expense_Date DESC, te.UTD DESC`,
      {
        replacements,
        type: QueryTypes.SELECT,
      }
    );

    // Calculate summary without double-counting Advance_Amount for the same Advance_ID
    const seenAdvances = new Map();
    let totalExpenses = 0;
    for (const r of rows) {
      totalExpenses += Number(r.Expense_Amount || 0);
      if (r.Advance_ID && !seenAdvances.has(r.Advance_ID)) {
        seenAdvances.set(r.Advance_ID, Number(r.Advance_Amount || 0));
      }
    }
    let totalAdvance = 0;
    for (const amt of seenAdvances.values()) {
      totalAdvance += amt;
    }

    return res.status(200).send({
      Status: true,
      Message: "Success",
      Result: rows,
      Summary: {
        Total_Advance: totalAdvance,
        Total_Expenses: totalExpenses,
        Net_Balance: totalAdvance - totalExpenses,
        Total_Records: rows.length,
      },
    });
  } catch (e) {
    console.error("getEmployeeExpenseReport error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error fetching employee expense report",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 16. Fetch Expense Categories & Fixed Limits from misc_mst (Misc_Type = 696)
exports.getExpenseCategoryList = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const result = await sequelize.query(
      `SELECT Misc_Code, Misc_Name, Misc_Abbr, MISC_ADD1
       FROM misc_mst
       WHERE Misc_Type = 696 AND ISNULL(Export_Type, 1) < 3
       ORDER BY Misc_Code ASC`,
      { type: QueryTypes.SELECT }
    );

    return res.status(200).send({
      Status: true,
      Message: "Success",
      Result: result,
    });
  } catch (e) {
    console.error("getExpenseCategoryList error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error fetching expense categories",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 17. Travel Expense Approver View (Exact Approval_Matrix pattern for Approval_Required = 1)
exports.travelExpenseApproverView = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const Appr_Code = emptyToNull(req.body.Appr_Code);
    const DateFrom = emptyToNull(req.body.DateFrom);
    const DateTo = emptyToNull(req.body.DateTo);

    if (!Appr_Code) {
      return res.status(400).send({
        Status: false,
        Message: "Appr_Code is mandatory",
        Result: null,
      });
    }

    let dateCondition = "";
    const replacements = { Appr_Code };
    if (DateFrom && DateTo) {
      dateCondition = ` AND (
        CAST(ETE.CREATED_AT AS DATE) BETWEEN :DateFrom AND :DateTo
        OR CAST(ETE.Expense_Date AS DATE) BETWEEN :DateFrom AND :DateTo
        OR CAST(ETE.Appr_1_Date AS DATE) BETWEEN :DateFrom AND :DateTo
        OR CAST(ETE.Appr_2_Date AS DATE) BETWEEN :DateFrom AND :DateTo
        OR CAST(ETE.Appr_3_Date AS DATE) BETWEEN :DateFrom AND :DateTo
      ) `;
      replacements.DateFrom = DateFrom;
      replacements.DateTo = DateTo;
    }

    const query = `
      SELECT * FROM (
        SELECT
          ETE.UTD,
          ETE.Advance_ID,
          ETE.Emp_Code,
          ETE.Expense_Date,
          ETE.Expense_Category,
          ETE.Expense_Amount,
          ETE.Bill_Path,
          ETE.Remarks,
          ETE.Approval_Required,
          ETE.Expense_Status,
          ETE.Created_By,
          ETE.CREATED_AT,
          ETE.Appr_1_Code,
          ETE.Appr_1_Stat,
          ETE.Appr_1_Rem,
          ETE.Appr_1_Date,
          ETE.Appr_2_Code,
          ETE.Appr_2_Stat,
          ETE.Appr_2_Rem,
          ETE.Appr_2_Date,
          ETE.Appr_3_Code,
          ETE.Appr_3_Stat,
          ETE.Appr_3_Rem,
          ETE.Appr_3_Date,
          ETE.Fin_Appr,
          ETA.Travel_Date,
          ETA.Travel_Purpose,
          ETA.Client_Location,
          ISNULL(ETA.Advance_Amount, 0) AS Advance_Amount,
          (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', ISNULL(EMPLASTNAME, '')) FROM EMPLOYEEMASTER WHERE EMPCODE = ETE.Emp_Code AND Export_Type < 3) AS Emp_Name,
          (SELECT TOP 1 EMPLOYEEDESIGNATION FROM EMPLOYEEMASTER WHERE EMPCODE = ETE.Emp_Code AND Export_Type < 3) AS Designation,
          CASE
            WHEN ETE.Appr_1_Code = :Appr_Code OR AM.approver1_A = :Appr_Code OR AM.approver1_B = :Appr_Code THEN 1
            WHEN ETE.Appr_2_Code = :Appr_Code OR AM.approver2_A = :Appr_Code OR AM.approver2_B = :Appr_Code THEN 2
            WHEN ETE.Appr_3_Code = :Appr_Code OR AM.approver3_A = :Appr_Code OR AM.approver3_B = :Appr_Code THEN 3
            ELSE 0
          END AS Current_Appr_Level,
          CASE
            WHEN ETE.Appr_1_Code = :Appr_Code OR AM.approver1_A = :Appr_Code OR AM.approver1_B = :Appr_Code THEN ETE.Appr_1_Stat
            WHEN ETE.Appr_2_Code = :Appr_Code OR AM.approver2_A = :Appr_Code OR AM.approver2_B = :Appr_Code THEN ETE.Appr_2_Stat
            WHEN ETE.Appr_3_Code = :Appr_Code OR AM.approver3_A = :Appr_Code OR AM.approver3_B = :Appr_Code THEN ETE.Appr_3_Stat
            ELSE NULL
          END AS status_khud_ka,
          CASE
            WHEN ETE.Fin_Appr IS NOT NULL THEN 0
            WHEN (AM.approver1_A = :Appr_Code OR AM.approver1_B = :Appr_Code) AND ETE.Appr_1_Stat IS NULL THEN 1
            WHEN (AM.approver2_A = :Appr_Code OR AM.approver2_B = :Appr_Code) AND ETE.Appr_1_Stat IS NOT NULL AND ETE.Appr_2_Stat IS NULL THEN 1
            WHEN (AM.approver3_A = :Appr_Code OR AM.approver3_B = :Appr_Code) AND ETE.Appr_2_Stat IS NOT NULL AND ETE.Appr_3_Stat IS NULL THEN 1
            ELSE 0
          END AS is_pending_for_me,
          CASE
            WHEN ETE.Fin_Appr = 1 THEN 'APPROVED'
            WHEN ETE.Fin_Appr = 0 THEN 'REJECTED'
            ELSE 'PENDING'
          END AS Overall_Status,
          CASE
            WHEN ETE.Appr_1_Stat IS NOT NULL OR ETE.Appr_1_Code IS NOT NULL THEN (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', ISNULL(EMPLASTNAME, '')) FROM EMPLOYEEMASTER WHERE EMPCODE = ISNULL(ETE.Appr_1_Code, AM.approver1_A) AND Export_Type < 3)
            WHEN ETE.Fin_Appr IS NULL AND (AM.approver1_A IS NOT NULL OR AM.approver1_B IS NOT NULL) THEN (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', ISNULL(EMPLASTNAME, '')) FROM EMPLOYEEMASTER WHERE EMPCODE = AM.approver1_A AND Export_Type < 3)
            ELSE NULL
          END AS apr1_name,
          CASE
            WHEN ETE.Appr_2_Stat IS NOT NULL OR ETE.Appr_2_Code IS NOT NULL THEN (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', ISNULL(EMPLASTNAME, '')) FROM EMPLOYEEMASTER WHERE EMPCODE = ISNULL(ETE.Appr_2_Code, AM.approver2_A) AND Export_Type < 3)
            WHEN ETE.Fin_Appr IS NULL AND (AM.approver2_A IS NOT NULL OR AM.approver2_B IS NOT NULL) THEN (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', ISNULL(EMPLASTNAME, '')) FROM EMPLOYEEMASTER WHERE EMPCODE = AM.approver2_A AND Export_Type < 3)
            ELSE NULL
          END AS apr2_name,
          CASE
            WHEN ETE.Appr_3_Stat IS NOT NULL OR ETE.Appr_3_Code IS NOT NULL THEN (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', ISNULL(EMPLASTNAME, '')) FROM EMPLOYEEMASTER WHERE EMPCODE = ISNULL(ETE.Appr_3_Code, AM.approver3_A) AND Export_Type < 3)
            WHEN ETE.Fin_Appr IS NULL AND (AM.approver3_A IS NOT NULL OR AM.approver3_B IS NOT NULL) THEN (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', ISNULL(EMPLASTNAME, '')) FROM EMPLOYEEMASTER WHERE EMPCODE = AM.approver3_A AND Export_Type < 3)
            ELSE NULL
          END AS apr3_name
        FROM dbo.Emp_Travel_Expenses ETE
        LEFT JOIN dbo.Emp_Travel_Advance ETA
          ON ETA.UTD = ETE.Advance_ID
        OUTER APPLY (
          SELECT TOP 1 *
          FROM Approval_Matrix AM
          WHERE AM.EMPCODE COLLATE database_default = ETE.Emp_Code COLLATE database_default
            AND AM.module_code = 'Travel_Expenses'
        ) AM
        WHERE ETE.Approval_Required = 1
          AND (
            (AM.approver1_A = :Appr_Code OR AM.approver1_B = :Appr_Code OR ETE.Appr_1_Code = :Appr_Code)
            OR
            (
              (AM.approver2_A = :Appr_Code OR AM.approver2_B = :Appr_Code OR ETE.Appr_2_Code = :Appr_Code)
              AND (
                (ETE.Fin_Appr IS NULL AND (ETE.Appr_1_Stat IS NOT NULL OR (AM.approver1_A IS NULL AND AM.approver1_B IS NULL)))
                OR
                (ETE.Appr_2_Stat IS NOT NULL OR ETE.Appr_2_Code = :Appr_Code)
              )
            )
            OR
            (
              (AM.approver3_A = :Appr_Code OR AM.approver3_B = :Appr_Code OR ETE.Appr_3_Code = :Appr_Code)
              AND (
                (ETE.Fin_Appr IS NULL AND (ETE.Appr_2_Stat IS NOT NULL OR (AM.approver2_A IS NULL AND AM.approver2_B IS NULL)))
                OR
                (ETE.Appr_3_Stat IS NOT NULL OR ETE.Appr_3_Code = :Appr_Code)
              )
            )
          )
        ${dateCondition}
      ) AS T
      ORDER BY T.UTD DESC
    `;

    const result = await sequelize.query(query, {
      replacements,
      type: QueryTypes.SELECT,
    });

    return res.status(200).send({
      Status: true,
      Message: "Success",
      Result: result,
    });
  } catch (e) {
    console.error("travelExpenseApproverView error:", e);
    return res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching travel expense approval data",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 18. Approve Travel Expense (Exact 3-level Approval_Matrix pattern)
exports.approveTravelExpense = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const mainData = req.body.tran_id || req.body.UTD || req.body.mainData;
    const Appr_Code = emptyToNull(req.body.Appr_Code);
    const Remark = req.body.Remark ? String(req.body.Remark) : "";

    if (!Appr_Code) {
      return res.status(400).send({
        Status: false,
        Message: "Appr_Code is mandatory",
      });
    }

    if (!mainData || (Array.isArray(mainData) && mainData.length === 0)) {
      return res.status(400).send({
        Status: false,
        Message: "Please select the travel expense entry to approve",
      });
    }

    const dataList = Array.isArray(mainData) ? mainData : [mainData];

    await processTravelExpenseApproval(dataList, sequelize, Appr_Code, Remark);

    return res.status(200).send({
      Status: true,
      Message: "Travel Expense Approved Successfully",
    });
  } catch (e) {
    console.error("approveTravelExpense error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Internal Server Error",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

async function processTravelExpenseApproval(dataList, sequelize, Appr_Code, Remark) {
  const t = await sequelize.transaction();
  try {
    for (const item of dataList) {
      let utd =
        item?.rowData?.UTD ||
        item?.UTD ||
        item?.id ||
        item?.tran_id ||
        item?.rowData?.tran_id ||
        item;
      if (typeof utd === "object" && utd !== null) {
        utd = utd.UTD || utd.id || utd.tran_id;
      }

      const [expRecord] = await sequelize.query(
        `SELECT * FROM dbo.Emp_Travel_Expenses WHERE UTD = :utd`,
        { replacements: { utd }, transaction: t, type: QueryTypes.SELECT }
      );

      if (!expRecord) {
        throw new Error(`Travel expense record with UTD ${utd} not found`);
      }

      if (expRecord.Fin_Appr === 1) {
        throw new Error(`Travel expense with UTD ${utd} is already finalized and approved`);
      }
      if (expRecord.Fin_Appr === 0) {
        throw new Error(`Travel expense with UTD ${utd} was already rejected`);
      }

      const empCode = expRecord.Emp_Code;
      const [approvers] = await sequelize.query(
        `SELECT TOP 1 * FROM Approval_Matrix WHERE EMPCODE = :empCode AND module_code = 'Travel_Expenses'`,
        { replacements: { empCode }, transaction: t, type: QueryTypes.SELECT }
      );

      if (!approvers) {
        throw new Error(`Approval Matrix not configured for employee ${empCode} with module 'Travel_Expenses'`);
      }

      let ApprovalLevel = 0;
      const apprLower = Appr_Code.toLowerCase();
      if (
        [approvers.approver1_A, approvers.approver1_B]
          .filter(Boolean)
          .map((a) => String(a).trim().toLowerCase())
          .includes(apprLower)
      ) {
        ApprovalLevel = 1;
      } else if (
        [approvers.approver2_A, approvers.approver2_B]
          .filter(Boolean)
          .map((a) => String(a).trim().toLowerCase())
          .includes(apprLower)
      ) {
        ApprovalLevel = 2;
      } else if (
        [approvers.approver3_A, approvers.approver3_B]
          .filter(Boolean)
          .map((a) => String(a).trim().toLowerCase())
          .includes(apprLower)
      ) {
        ApprovalLevel = 3;
      }

      if (ApprovalLevel === 0) {
        throw new Error(`Approver ${Appr_Code} is not authorized to approve travel expense for employee ${empCode}`);
      }

      if (ApprovalLevel === 1) {
        if (expRecord.Appr_1_Stat !== null) {
          throw new Error(`Level 1 approval already processed for UTD ${utd}`);
        }
      } else if (ApprovalLevel === 2) {
        if (expRecord.Appr_1_Stat === null && (approvers.approver1_A || approvers.approver1_B)) {
          throw new Error(`Level 2 cannot approve before Level 1 has processed for UTD ${utd}`);
        }
        if (expRecord.Appr_2_Stat !== null) {
          throw new Error(`Level 2 approval already processed for UTD ${utd}`);
        }
      } else if (ApprovalLevel === 3) {
        if (expRecord.Appr_2_Stat === null && (approvers.approver2_A || approvers.approver2_B)) {
          throw new Error(`Level 3 cannot approve before Level 2 has processed for UTD ${utd}`);
        }
        if (expRecord.Appr_3_Stat !== null) {
          throw new Error(`Level 3 approval already processed for UTD ${utd}`);
        }
      }

      let maxApprovalLevel = 1;
      if (approvers.approver3_A || approvers.approver3_B) {
        maxApprovalLevel = 3;
      } else if (approvers.approver2_A || approvers.approver2_B) {
        maxApprovalLevel = 2;
      } else if (approvers.approver1_A || approvers.approver1_B) {
        maxApprovalLevel = 1;
      }

      const isFinal = ApprovalLevel >= maxApprovalLevel;

      await sequelize.query(
        `UPDATE dbo.Emp_Travel_Expenses
         SET Appr_${ApprovalLevel}_Code = :Appr_Code,
             Appr_${ApprovalLevel}_Stat = 1,
             Appr_${ApprovalLevel}_Rem  = :Remark,
             Appr_${ApprovalLevel}_Date = GETDATE()
             ${isFinal ? ", Fin_Appr = 1, Expense_Status = 'APPROVED'" : ""}
         WHERE UTD = :utd`,
        {
          replacements: { utd, Appr_Code, Remark },
          transaction: t,
          type: QueryTypes.UPDATE,
        }
      );

      if (isFinal && expRecord.Advance_ID) {
        await recalculateAdvanceBalance(sequelize, Number(expRecord.Advance_ID), t);
      }
    }

    await t.commit();
  } catch (err) {
    if (!t.finished) await t.rollback();
    throw err;
  }
}

// 19. Reject Travel Expense (Exact 3-level Approval_Matrix pattern)
exports.rejectTravelExpense = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const mainData = req.body.tran_id || req.body.UTD || req.body.mainData;
    const Appr_Code = emptyToNull(req.body.Appr_Code);
    const Remark = req.body.Remark ? String(req.body.Remark) : "";

    if (!Appr_Code) {
      return res.status(400).send({
        Status: false,
        Message: "Appr_Code is mandatory",
      });
    }

    if (!mainData || (Array.isArray(mainData) && mainData.length === 0)) {
      return res.status(400).send({
        Status: false,
        Message: "Please select the travel expense entry to reject",
      });
    }

    const dataList = Array.isArray(mainData) ? mainData : [mainData];

    await processTravelExpenseRejection(dataList, sequelize, Appr_Code, Remark);

    return res.status(200).send({
      Status: true,
      Message: "Travel Expense Rejected Successfully",
    });
  } catch (e) {
    console.error("rejectTravelExpense error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Internal Server Error",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

async function processTravelExpenseRejection(dataList, sequelize, Appr_Code, Remark) {
  const t = await sequelize.transaction();
  try {
    for (const item of dataList) {
      let utd =
        item?.rowData?.UTD ||
        item?.UTD ||
        item?.id ||
        item?.tran_id ||
        item?.rowData?.tran_id ||
        item;
      if (typeof utd === "object" && utd !== null) {
        utd = utd.UTD || utd.id || utd.tran_id;
      }

      const [expRecord] = await sequelize.query(
        `SELECT * FROM dbo.Emp_Travel_Expenses WHERE UTD = :utd`,
        { replacements: { utd }, transaction: t, type: QueryTypes.SELECT }
      );

      if (!expRecord) {
        throw new Error(`Travel expense record with UTD ${utd} not found`);
      }

      if (expRecord.Fin_Appr !== null) {
        throw new Error(`Travel expense with UTD ${utd} is already processed (Fin_Appr: ${expRecord.Fin_Appr})`);
      }

      const empCode = expRecord.Emp_Code;
      const [approvers] = await sequelize.query(
        `SELECT TOP 1 * FROM Approval_Matrix WHERE EMPCODE = :empCode AND module_code = 'Travel_Expenses'`,
        { replacements: { empCode }, transaction: t, type: QueryTypes.SELECT }
      );

      if (!approvers) {
        throw new Error(`Approval Matrix not configured for employee ${empCode} with module 'Travel_Expenses'`);
      }

      let ApprovalLevel = 0;
      const apprLower = Appr_Code.toLowerCase();
      if (
        [approvers.approver1_A, approvers.approver1_B]
          .filter(Boolean)
          .map((a) => String(a).trim().toLowerCase())
          .includes(apprLower)
      ) {
        ApprovalLevel = 1;
      } else if (
        [approvers.approver2_A, approvers.approver2_B]
          .filter(Boolean)
          .map((a) => String(a).trim().toLowerCase())
          .includes(apprLower)
      ) {
        ApprovalLevel = 2;
      } else if (
        [approvers.approver3_A, approvers.approver3_B]
          .filter(Boolean)
          .map((a) => String(a).trim().toLowerCase())
          .includes(apprLower)
      ) {
        ApprovalLevel = 3;
      }

      if (ApprovalLevel === 0) {
        throw new Error(`Approver ${Appr_Code} is not authorized to reject travel expense for employee ${empCode}`);
      }

      if (ApprovalLevel === 1) {
        if (expRecord.Appr_1_Stat !== null) {
          throw new Error(`Level 1 approval already processed for UTD ${utd}`);
        }
      } else if (ApprovalLevel === 2) {
        if (expRecord.Appr_1_Stat === null && (approvers.approver1_A || approvers.approver1_B)) {
          throw new Error(`Level 2 cannot reject before Level 1 has processed for UTD ${utd}`);
        }
        if (expRecord.Appr_2_Stat !== null) {
          throw new Error(`Level 2 approval already processed for UTD ${utd}`);
        }
      } else if (ApprovalLevel === 3) {
        if (expRecord.Appr_2_Stat === null && (approvers.approver2_A || approvers.approver2_B)) {
          throw new Error(`Level 3 cannot reject before Level 2 has processed for UTD ${utd}`);
        }
        if (expRecord.Appr_3_Stat !== null) {
          throw new Error(`Level 3 approval already processed for UTD ${utd}`);
        }
      }

      await sequelize.query(
        `UPDATE dbo.Emp_Travel_Expenses
         SET Appr_${ApprovalLevel}_Code = :Appr_Code,
             Appr_${ApprovalLevel}_Stat = 0,
             Appr_${ApprovalLevel}_Rem  = :Remark,
             Appr_${ApprovalLevel}_Date = GETDATE(),
             Fin_Appr = 0,
             Expense_Status = 'REJECTED'
         WHERE UTD = :utd`,
        {
          replacements: { utd, Appr_Code, Remark },
          transaction: t,
          type: QueryTypes.UPDATE,
        }
      );
    }

    await t.commit();
  } catch (err) {
    if (!t.finished) await t.rollback();
    throw err;
  }
}

// 20. Get Manager's Team Employees from Approval_Matrix (approver1_A = Manager_Code)
exports.getManagerTeamEmployees = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const Manager_Code = emptyToNull(req.query.Manager_Code || req.body.Manager_Code);
    if (!Manager_Code) {
      return res.status(400).send({
        Status: false,
        Message: "Manager_Code is mandatory",
      });
    }

    const result = await sequelize.query(
      `SELECT DISTINCT
              EM.EMPCODE AS Emp_Code,
              CONCAT(EM.EMPFIRSTNAME, ' ', ISNULL(EM.EMPLASTNAME, '')) AS Emp_Name,
              EM.EMPLOYEEDESIGNATION AS Designation
       FROM Approval_Matrix AM
       INNER JOIN EMPLOYEEMASTER EM
         ON EM.EMPCODE COLLATE database_default = AM.EMPCODE COLLATE database_default
        AND ISNULL(EM.Export_Type, 1) < 3
       WHERE AM.approver1_A = :Manager_Code
         AND AM.module_code = 'Travel_Advance'
       ORDER BY Emp_Name ASC`,
      {
        replacements: { Manager_Code },
        type: QueryTypes.SELECT,
      }
    );

    return res.status(200).send({
      Status: true,
      Message: "Success",
      Result: result,
    });
  } catch (e) {
    console.error("getManagerTeamEmployees error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error fetching manager team employees",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 21. Get Manager's Team Employee Tasks (with Date, Employee, Status filters)
exports.getManagerEmployeeTasks = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const Manager_Code = emptyToNull(req.body.Manager_Code || req.query.Manager_Code);
    const Emp_Code = emptyToNull(req.body.Emp_Code || req.query.Emp_Code);
    const DateFrom = emptyToNull(req.body.DateFrom || req.query.DateFrom);
    const DateTo = emptyToNull(req.body.DateTo || req.query.DateTo);
    const Status = emptyToNull(req.body.Status || req.query.Status);

    if (!Manager_Code) {
      return res.status(400).send({
        Status: false,
        Message: "Manager_Code is mandatory",
      });
    }

    const conditions = [
      `dt.Emp_Code IN (
        SELECT DISTINCT AM.EMPCODE
        FROM Approval_Matrix AM
        WHERE AM.approver1_A = :Manager_Code
          AND AM.module_code = 'Travel_Advance'
      )`,
    ];
    const replacements = { Manager_Code };

    if (Emp_Code) {
      conditions.push("dt.Emp_Code = :Emp_Code");
      replacements.Emp_Code = Emp_Code;
    }

    if (DateFrom && DateTo) {
      conditions.push("CAST(dt.Task_Date AS DATE) BETWEEN :DateFrom AND :DateTo");
      replacements.DateFrom = DateFrom;
      replacements.DateTo = DateTo;
    } else if (DateFrom) {
      conditions.push("CAST(dt.Task_Date AS DATE) >= :DateFrom");
      replacements.DateFrom = DateFrom;
    } else if (DateTo) {
      conditions.push("CAST(dt.Task_Date AS DATE) <= :DateTo");
      replacements.DateTo = DateTo;
    }

    if (Status) {
      const st = Status.trim().toLowerCase();
      if (st === "completed") {
        conditions.push("dt.Completion_Status = 'Yes'");
      } else if (st === "in progress") {
        conditions.push("dt.Completion_Status = 'Partially Completed'");
      } else if (st === "pending") {
        conditions.push("(dt.Completion_Status = 'No' OR dt.Completion_Status IS NULL)");
      }
    }

    const rows = await sequelize.query(
      `SELECT dt.UTD,
              dt.Emp_Code,
              (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', ISNULL(EMPLASTNAME, ''))
               FROM EMPLOYEEMASTER
               WHERE EMPCODE = dt.Emp_Code AND ISNULL(Export_Type, 1) < 3) AS Emp_Name,
              (SELECT TOP 1 EMPLOYEEDESIGNATION
               FROM EMPLOYEEMASTER
               WHERE EMPCODE = dt.Emp_Code AND ISNULL(Export_Type, 1) < 3) AS Designation,
              dt.Task_Date,
              dt.Task_Type,
              m.Misc_Name AS Task_Type_Name,
              dt.Client_Name,
              dt.Location,
              dt.Remarks,
              dt.Start_Time,
              dt.End_Time,
              dt.Completion_Status,
              CASE
                WHEN dt.Completion_Status = 'Yes' THEN 'Completed'
                WHEN dt.Completion_Status = 'Partially Completed' THEN 'In Progress'
                ELSE 'Pending'
              END AS Task_Status,
              dt.Report_Mailed,
              dt.Report_Whatsapp,
              dt.Pending_Remarks,
              dt.Next_Day_Followup,
              dt.Created_By,
              dt.CREATED_AT
       FROM dbo.Emp_Daily_Tasks dt
       LEFT JOIN misc_mst m
         ON CAST(m.Misc_Code AS VARCHAR(50)) = dt.Task_Type AND m.Misc_Type = 691
       WHERE ${conditions.join(" AND ")}
       ORDER BY dt.Task_Date DESC, dt.UTD DESC`,
      {
        replacements,
        type: QueryTypes.SELECT,
      }
    );

    return res.status(200).send({
      Status: true,
      Message: "Success",
      Result: rows,
    });
  } catch (e) {
    console.error("getManagerEmployeeTasks error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error fetching manager employee tasks",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 22. Assign Task to Team Employee by Manager
exports.assignTaskByManager = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const Manager_Code = emptyToNull(req.body.Manager_Code);
    const Emp_Code = emptyToNull(req.body.Emp_Code);
    const Task_Date = emptyToNull(req.body.Task_Date);
    const Task_Type = emptyToNull(req.body.Task_Type);
    const Client_Name = emptyToNull(req.body.Client_Name);
    const Location = emptyToNull(req.body.Location);
    const Remarks = emptyToNull(req.body.Remarks);
    const Start_Time = emptyToNull(req.body.Start_Time);
    const End_Time = emptyToNull(req.body.End_Time);

    if (!Manager_Code || !Emp_Code || !Task_Date || !Task_Type) {
      return res.status(400).send({
        Status: false,
        Message: "Manager_Code, Emp_Code, Task_Date, and Task_Type are mandatory",
      });
    }

    await sequelize.query(
      `INSERT INTO dbo.Emp_Daily_Tasks
        (Emp_Code, Task_Date, Task_Type, Client_Name, Location, Remarks, Start_Time, End_Time, Created_By)
       VALUES
        (:Emp_Code, :Task_Date, :Task_Type, :Client_Name, :Location, :Remarks, :Start_Time, :End_Time, :Created_By)`,
      {
        replacements: {
          Emp_Code,
          Task_Date,
          Task_Type,
          Client_Name,
          Location,
          Remarks,
          Start_Time,
          End_Time,
          Created_By: Manager_Code,
        },
        type: QueryTypes.INSERT,
      }
    );

    return res.status(200).send({
      Status: true,
      Message: "Task Assigned Successfully",
    });
  } catch (e) {
    console.error("assignTaskByManager error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error assigning task",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 23. Get Employee PMS Summary (Tasks + Attendance + 4 Allowed Leaves + Comp Off + Saved Review)
exports.getEmployeePMSSummary = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const Month = Number(req.body.Month || req.query.Month);
    const Year = Number(req.body.Year || req.query.Year);
    const Manager_Code = emptyToNull(req.body.Manager_Code || req.query.Manager_Code);
    const Emp_Code = emptyToNull(req.body.Emp_Code || req.query.Emp_Code);

    if (!Month || !Year || Month < 1 || Month > 12) {
      return res.status(400).send({
        Status: false,
        Message: "Valid Month (1-12) and Year are mandatory",
      });
    }

    const totalDaysInMonth = new Date(Year, Month, 0).getDate();
    const effectiveWorkingDays = Math.max(1, totalDaysInMonth - 4);
    const startDate = `${Year}-${String(Month).padStart(2, "0")}-01`;
    const nextMonthYear = Month === 12 ? Year + 1 : Year;
    const nextMonth = Month === 12 ? 1 : Month + 1;
    const endDate = `${nextMonthYear}-${String(nextMonth).padStart(2, "0")}-01`;

    const conditions = ["ISNULL(EM.Export_Type, 1) < 3"];
    const replacements = { Month, Year, startDate, endDate };

    if (Manager_Code) {
      conditions.push(`EM.EMPCODE IN (
        SELECT DISTINCT AM.EMPCODE
        FROM Approval_Matrix AM
        WHERE AM.approver1_A = :Manager_Code
          AND AM.module_code = 'Travel_Advance'
      )`);
      replacements.Manager_Code = Manager_Code;
    }

    if (Emp_Code) {
      conditions.push("EM.EMPCODE = :Emp_Code");
      replacements.Emp_Code = Emp_Code;
    }

    const rows = await sequelize.query(
      `SELECT EM.EMPCODE AS Emp_Code,
              CONCAT(EM.EMPFIRSTNAME, ' ', ISNULL(EM.EMPLASTNAME, '')) AS Emp_Name,
              EM.EMPLOYEEDESIGNATION AS Designation,
              ISNULL(T.Total_Tasks, 0) AS Total_Tasks,
              ISNULL(T.Completed_Tasks, 0) AS Completed_Tasks,
              ISNULL(T.In_Progress_Tasks, 0) AS In_Progress_Tasks,
              ISNULL(T.Pending_Tasks, 0) AS Pending_Tasks,
              ISNULL(A.Present_Days, 0) AS Present_Days,
              ISNULL(A.WO_Days, 0) AS WO_Days,
              PR.UTD AS Review_UTD,
              PR.Manager_Rating,
              PR.Manager_Remarks,
              ISNULL(PR.Status, 'Pending Review') AS Review_Status
       FROM EMPLOYEEMASTER EM
       LEFT JOIN (
         SELECT dt.Emp_Code COLLATE database_default AS Emp_Code,
                COUNT(*) AS Total_Tasks,
                SUM(CASE WHEN dt.Completion_Status = 'Yes' THEN 1 ELSE 0 END) AS Completed_Tasks,
                SUM(CASE WHEN dt.Completion_Status = 'Partially Completed' THEN 1 ELSE 0 END) AS In_Progress_Tasks,
                SUM(CASE WHEN dt.Completion_Status = 'No' OR dt.Completion_Status IS NULL THEN 1 ELSE 0 END) AS Pending_Tasks
         FROM dbo.Emp_Daily_Tasks dt
         WHERE dt.Task_Date >= :startDate
           AND dt.Task_Date < :endDate
         GROUP BY dt.Emp_Code COLLATE database_default
       ) T
         ON T.Emp_Code = EM.EMPCODE COLLATE database_default
       LEFT JOIN (
         SELECT LTRIM(RTRIM(att.Emp_Code)) COLLATE database_default AS Emp_Code,
                SUM(ISNULL(att.presentvalue, 0)) AS Present_Days,
                SUM(CASE WHEN UPPER(LTRIM(RTRIM(att.status))) = 'WO' THEN 1 ELSE 0 END) AS WO_Days
         FROM dbo.attendancetable att
         WHERE att.dateoffice >= :startDate
           AND att.dateoffice < :endDate
         GROUP BY LTRIM(RTRIM(att.Emp_Code)) COLLATE database_default
       ) A
         ON A.Emp_Code = EM.EMPCODE COLLATE database_default
       LEFT JOIN dbo.Emp_PMS_Review PR
         ON PR.Emp_Code COLLATE database_default = EM.EMPCODE COLLATE database_default
        AND PR.Review_Month = :Month
        AND PR.Review_Year = :Year
       WHERE ${conditions.join(" AND ")}
       ORDER BY Emp_Name ASC`,
      {
        replacements,
        type: QueryTypes.SELECT,
      }
    );

    const result = rows.map((r) => {
      const totalTasks = Number(r.Total_Tasks || 0);
      const completed = Number(r.Completed_Tasks || 0);
      const inProgress = Number(r.In_Progress_Tasks || 0);
      const presentDays = Number(r.Present_Days || 0);

      const taskScore =
        totalTasks > 0
          ? Number((((completed + 0.5 * inProgress) / totalTasks) * 100).toFixed(2))
          : 0;
      const attendanceScore = Number(
        Math.min(100, (presentDays / effectiveWorkingDays) * 100).toFixed(2)
      );
      const compOffDays = Number(
        Math.max(0, presentDays - effectiveWorkingDays).toFixed(2)
      );
      const finalScore = Number(
        (taskScore * 0.5 + attendanceScore * 0.5).toFixed(2));

      let grade = "C";
      if (finalScore >= 90) grade = "A+";
      else if (finalScore >= 75) grade = "A";
      else if (finalScore >= 60) grade = "B";

      return {
        ...r,
        Effective_Working_Days: effectiveWorkingDays,
        Task_Score: taskScore,
        Attendance_Score: attendanceScore,
        Comp_Off_Days: compOffDays,
        Final_Score: finalScore,
        Grade: grade,
      };
    });

    return res.status(200).send({
      Status: true,
      Message: "Success",
      Result: result,
    });
  } catch (e) {
    console.error("getEmployeePMSSummary error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error fetching employee PMS summary",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// 24. Save / Finalize Monthly PMS Review in dbo.Emp_PMS_Review
exports.savePMSReview = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const Emp_Code = emptyToNull(req.body.Emp_Code);
    const Review_Month = Number(req.body.Review_Month);
    const Review_Year = Number(req.body.Review_Year);
    const Manager_Code = emptyToNull(req.body.Manager_Code);
    const Manager_Rating =
      req.body.Manager_Rating !== undefined && req.body.Manager_Rating !== null && req.body.Manager_Rating !== ""
        ? Number(req.body.Manager_Rating)
        : null;
    const Manager_Remarks = emptyToNull(req.body.Manager_Remarks);
    const Status = emptyToNull(req.body.Status) === "Finalized" ? "Finalized" : "Draft";
    const Created_By = emptyToNull(req.body.Created_By) || Manager_Code;

    if (!Emp_Code || !Review_Month || !Review_Year || !Manager_Code) {
      return res.status(400).send({
        Status: false,
        Message: "Emp_Code, Review_Month, Review_Year, and Manager_Code are mandatory",
      });
    }

    const [existing] = await sequelize.query(
      `SELECT UTD, Status
       FROM dbo.Emp_PMS_Review
       WHERE Emp_Code = :Emp_Code
         AND Review_Month = :Review_Month
         AND Review_Year = :Review_Year`,
      {
        replacements: { Emp_Code, Review_Month, Review_Year },
        type: QueryTypes.SELECT,
      }
    );

    if (existing && existing.Status === "Finalized") {
      return res.status(400).send({
        Status: false,
        Message: "PMS Review for this month is already Finalized and locked",
      });
    }

    const payload = {
      Emp_Code,
      Review_Month,
      Review_Year,
      Total_Tasks: Number(req.body.Total_Tasks || 0),
      Completed_Tasks: Number(req.body.Completed_Tasks || 0),
      In_Progress_Tasks: Number(req.body.In_Progress_Tasks || 0),
      Pending_Tasks: Number(req.body.Pending_Tasks || 0),
      Task_Score: Number(req.body.Task_Score || 0),
      Present_Days: Number(req.body.Present_Days || 0),
      Effective_Working_Days: Number(req.body.Effective_Working_Days || 0),
      WO_Days: Number(req.body.WO_Days || 0),
      Comp_Off_Days: Number(req.body.Comp_Off_Days || 0),
      Attendance_Score: Number(req.body.Attendance_Score || 0),
      Final_Score: Number(req.body.Final_Score || 0),
      Grade: emptyToNull(req.body.Grade) || "C",
      Manager_Code,
      Manager_Rating,
      Manager_Remarks,
      Status,
      Created_By,
    };

    if (existing) {
      await sequelize.query(
        `UPDATE dbo.Emp_PMS_Review
         SET Total_Tasks = :Total_Tasks,
             Completed_Tasks = :Completed_Tasks,
             In_Progress_Tasks = :In_Progress_Tasks,
             Pending_Tasks = :Pending_Tasks,
             Task_Score = :Task_Score,
             Present_Days = :Present_Days,
             Effective_Working_Days = :Effective_Working_Days,
             WO_Days = :WO_Days,
             Comp_Off_Days = :Comp_Off_Days,
             Attendance_Score = :Attendance_Score,
             Final_Score = :Final_Score,
             Grade = :Grade,
             Manager_Code = :Manager_Code,
             Manager_Rating = :Manager_Rating,
             Manager_Remarks = :Manager_Remarks,
             Status = :Status
         WHERE UTD = :UTD`,
        {
          replacements: { ...payload, UTD: existing.UTD },
          type: QueryTypes.UPDATE,
        }
      );
    } else {
      await sequelize.query(
        `INSERT INTO dbo.Emp_PMS_Review
          (Emp_Code, Review_Month, Review_Year, Total_Tasks, Completed_Tasks, In_Progress_Tasks, Pending_Tasks,
           Task_Score, Present_Days, Effective_Working_Days, WO_Days, Comp_Off_Days, Attendance_Score,
           Final_Score, Grade, Manager_Code, Manager_Rating, Manager_Remarks, Status, Created_By, CREATED_AT)
         VALUES
          (:Emp_Code, :Review_Month, :Review_Year, :Total_Tasks, :Completed_Tasks, :In_Progress_Tasks, :Pending_Tasks,
           :Task_Score, :Present_Days, :Effective_Working_Days, :WO_Days, :Comp_Off_Days, :Attendance_Score,
           :Final_Score, :Grade, :Manager_Code, :Manager_Rating, :Manager_Remarks, :Status, :Created_By, GETDATE())`,
        {
          replacements: payload,
          type: QueryTypes.INSERT,
        }
      );
    }

    return res.status(200).send({
      Status: true,
      Message: Status === "Finalized" ? "PMS Review Finalized Successfully" : "PMS Review Saved as Draft",
    });
  } catch (e) {
    console.error("savePMSReview error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error saving PMS review",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};








