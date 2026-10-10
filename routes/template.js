const { _Template } = require("../models/Template");
const { dbname } = require("../utils/dbconfig");
const { Sequelize, DataTypes } = require("sequelize");
const ExcelJS = require("exceljs");


exports.AllSelectempdata = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  const empcodes = req.body.empcode
    ? (Array.isArray(req.body.empcode) ? req.body.empcode : [req.body.empcode]).filter(Boolean)
    : [];

  try {
    const data = await sequelize.query(
      `
      SELECT
        ISNULL(e.EMPCODE, '') AS EMPCODE,
        ISNULL(CONCAT(e.EMPFIRSTNAME, ' ', e.EMPLASTNAME), '') AS EMPNAME,
        ISNULL(e.EMPLOYEEDESIGNATION, '') AS EMPDESIGNATION,
        ISNULL(e.EMPLOYEEDESIGNATION, '') AS EMPLOYEEDESIGNATION,
        pt.APPR_1_STAT,
        CASE
          WHEN pt.APPR_1_STAT = 1 THEN 'Approved'
          WHEN pt.APPR_1_STAT = 0 THEN 'Reject'
          ELSE 'Pending'
        END AS STATUS
      FROM EMPLOYEEMASTER e
      LEFT JOIN PRINT_TEMPLATES pt ON e.EMPCODE = pt.EMPCODE
      ${empcodes.length > 0 ? "WHERE e.EMPCODE IN (:empcodes)" : ""}
      `,
      {
        replacements: empcodes.length > 0 ? { empcodes } : {},
        type: sequelize.QueryTypes.SELECT,
      }
    );

    res.status(200).send({ success: true, data: data });
  } catch (e) {
    console.log(e);
    res.status(500).send({ success: false, message: e.message });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};


exports.CreateRoaster = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const empcode = req.body.empcode;
    const month = Number(req.body.month);
    const year = Number(req.body.year);
    const query = `
DECLARE @Mnth INT = ${month};
DECLARE @Yr INT = ${year};
DECLARE @StartDate DATE;
DECLARE @EndDate DATE;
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
========================================================= /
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
AND CAST(M.Misc_Code AS VARCHAR) =
CAST(EM.EMP_SHIFT AS VARCHAR)
AND M.Export_Type < 3
)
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
AND CAST(M.Misc_Code AS VARCHAR) =
CAST(EM.EMP_SHIFT AS VARCHAR)
AND M.Export_Type < 3
)
THEN 'Shift configuration not found'
ELSE 'Eligible for roster creation'
END AS Reason
FROM EMPLOYEEMASTER EM
WHERE 1 = 1
${empcode ? `AND EM.EMPCODE = '${empcode}'` : ''}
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
========================================================= /
;WITH DateRange AS
(
SELECT
@StartDate AS DateValue,
(DATEPART(WEEKDAY, @StartDate)
@@DATEFIRST - 1) % 7 AS DayNumber
UNION ALL
SELECT
DATEADD(DAY, 1, DateValue),
(
DATEPART(
WEEKDAY,
DATEADD(DAY, 1, DateValue)
)
@@DATEFIRST - 1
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
LTRIM(RTRIM(M.Misc_Add1)) AS shiftstarttime,
LTRIM(RTRIM(M.Misc_Add2)) AS shiftendtime,
IIF(
CAST(D.DayNumber AS VARCHAR) = EM.Weeklyoff,
'WO',
'A'
) AS status,
IIF(
CAST(D.DayNumber AS VARCHAR) = EM.Weeklyoff,
'WO',
'A'
) AS flag,
0.00 AS wo_value
FROM EMPLOYEEMASTER EM
CROSS JOIN DateRange D
INNER JOIN #EmployeeStatus ES
ON ES.EMPCODE = EM.EMPCODE
AND ES.RosterStatus = 'READY'
INNER JOIN Misc_Mst M
ON CAST(M.Misc_Code AS VARCHAR) =
CAST(EM.EMP_SHIFT AS VARCHAR)
AND M.Misc_Type = 90
AND M.Export_Type < 3
LEFT JOIN attendancetable A
ON EM.EMPCODE = A.Emp_Code
AND CAST(D.DateValue AS DATE) =
CAST(A.dateoffice AS DATE)
WHERE A.dateoffice IS NULL;

/* =========================================================
UPDATE RESULT AFTER CREATION
========================================================= /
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
========================================================= /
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
========================================================= /
SELECT
COUNT() AS totalEmployees,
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
`;
    const [results] = await sequelize.query(query);
    console.log("CreateRoaster Results:", results);
    // ✅ FIX: summary row alag karo (jisme totalEmployees property hoti hai)
    const summaryRow = results.find((r) => r.hasOwnProperty("totalEmployees"));
    // ✅ FIX: baaki sab detail rows hain (jinme empcode hota hai)
    const details = results.filter((r) => r.hasOwnProperty("empcode"));
    const summary = summaryRow || {};
    res.status(200).send({
      success: true,
      summary: {
        totalEmployees: Number(summary.totalEmployees || details.length),
        createdEmployees: Number(summary.createdEmployees || 0),
        alreadyExists: Number(summary.alreadyExists || 0),
        skippedEmployees: Number(summary.skippedEmployees || 0),
        failedEmployees: Number(summary.failedEmployees || 0),
      },
      details,
    });
  } catch (error) {
    console.error("CreateRoaster Error:", error);
    res.status(500).send({
      success: false,
      message: "An error occurred while creating roster.",
      error: error.message,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.confirmationMSZ = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);

  try {
    // ✅ Convert comma-separated string to array
    const empCodes = req.body.SRNO.split(',').filter(Boolean);
    const templateName = req.body.TEMPLATE_NAME;
    const uploadedPdfPath = req.body.pdf;
    const Created_By = req.body.Created_By;
    const PDF_PATH = req.body.PDF_PATH || req.body.pdf;
    const compCode = req.headers.compcode;

    if (!empCodes || empCodes.length === 0) {
      return res.status(400).send({
        Status: false,
        message: "No employees selected"
      });
    }

    // ✅ Check template exists
    const templateQuery = `
      SELECT TEMPLATE_NO FROM Templates
      WHERE TEMPLATE_NO = ${escapeSql(templateName)}
    `;
    const [[templateData]] = await sequelize.query(templateQuery);

    if (!templateData) {
      return res.status(404).send({
        Status: false,
        message: "Template not found"
      });
    }

    // ✅ Check approver for Created_By (ek baar check karenge)
    const [approverData] = await sequelize.query(`
      SELECT TOP 1 *
      FROM Approval_Matrix
      WHERE EMPCODE = '${Created_By}'
        AND module_code = 'Letter'
        AND (
          ISNULL(approver1_A,'') <> '' OR
          ISNULL(approver1_B,'') <> '' OR
          ISNULL(approver2_A,'') <> '' OR
          ISNULL(approver2_B,'') <> '' OR
          ISNULL(approver3_A,'') <> '' OR
          ISNULL(approver3_B,'') <> ''
        )
    `);

    const isAutoApproved = approverData.length === 0;
    const results = [];

    // ✅ Loop through each employee
    for (const empCode of empCodes) {
      const trimmedEmpCode = empCode.trim();
     
      // Get employee data
      const employeeQuery = `
        SELECT * FROM employeemaster
        WHERE EMPCODE = ${escapeSql(trimmedEmpCode)} AND export_type < 3
      `;
      const [[EmpMst_]] = await sequelize.query(employeeQuery);

      if (!EmpMst_) {
        results.push({
          empCode: trimmedEmpCode,
          Status: false,
          message: "Employee not found"
        });
        continue;
      }

      const mobileNo = EmpMst_?.MOBILE_NO || EmpMst_?.MOBILENO;

      if (!mobileNo) {
        results.push({
          empCode: trimmedEmpCode,
          Status: false,
          message: "Mobile number not found"
        });
        continue;
      }

      if (isAutoApproved) {
        // ✅ Direct send to employee (HAR employee ki apni PDF)
        const pdfLink = `https://erp.autovyn.com/backend/fetch?filePath=${uploadedPdfPath}`;

        // Company Name
        const [company] = await sequelize.query(`
          SELECT TOP 1 comp_name FROM comp_mst
        `);

        // Short URL for PDF
        const shortPdf = await generateMyShortUrl(
          sequelize,
          pdfLink,
          Buffer.from(compCode).toString("base64")
        );

        const encodedEmp = Buffer.from(trimmedEmpCode.toString()).toString("base64");
        const encodedMobile = Buffer.from(mobileNo.toString()).toString("base64");
        const encodedComp = Buffer.from(compCode.toString()).toString("base64");
        const encodedTEMPLATE_NAME = Buffer.from(templateName.toString()).toString("base64");

        const approvalLink = `https://erp.autovyn.com/backend/template/renderAppointmentConfirmation?empcode=${encodedEmp}&mobile=${encodedMobile}&compcode=${encodedComp}&LETTER=${encodedTEMPLATE_NAME}`;

        const shortApproval = await generateMyShortUrl(
          sequelize,
          approvalLink,
          Buffer.from(compCode).toString("base64")
        );

        // ✅ Expire old record for this employee
        await sequelize.query(`
          UPDATE EMP_LETTER_CONFIRMATION
          SET EXPORT_TYPE = 33
          WHERE EMPCODE = '${trimmedEmpCode}'
            AND TEMPLATE_NAME = '${templateName}'
            AND ISNULL(EXPORT_TYPE,0)=1
        `);

        // ✅ Insert New Confirmation Record for this employee
        await sequelize.query(`
          INSERT INTO EMP_LETTER_CONFIRMATION
          (EMPCODE, TEMPLATE_NAME, PDF_PATH, STATUS, CREATED_BY, EXPORT_TYPE)
          VALUES
          ('${trimmedEmpCode}', '${templateName}', '${uploadedPdfPath}', 0, '${Created_By}', 1)
        `);

        // ✅ Send WhatsApp to THIS employee only
        await SendWhatsAppMessgae(
          compCode,
          mobileNo,
          "send_letter_on_whatsapp1",
          [
            { type: "text", text: EmpMst_?.EMPFIRSTNAME || "" },
            { type: "text", text: templateName },
            { type: "text", text: shortPdf || pdfLink },
            { type: "text", text: shortApproval || approvalLink },
            { type: "text", text: company?.[0]?.comp_name || "" }
          ]
        );

        results.push({
          empCode: trimmedEmpCode,
          Status: true,
          AutoApproved: true,
          message: "Letter sent directly to employee"
        });

      } else {
        // ✅ Has approver - insert into PRINT_TEMPLATES for approval
        const PrintTemplates = _Print_Templates(sequelize, Sequelize.DataTypes);

        await PrintTemplates.create({
          TEMPLATE_ID: templateName,
          EMPCODE: trimmedEmpCode,
          REQ_DATE: Sequelize.literal("GETDATE()"),
          Created_By: Created_By,
          PDF_PATH: PDF_PATH || null,
          EXPORT_TYPE: 1
        });

        results.push({
          empCode: trimmedEmpCode,
          Status: true,
          AutoApproved: false,
          message: "Letter sent for approval"
        });
      }
    }

    // ✅ Send combined response
    const allSuccess = results.every(r => r.Status === true);
    const anySuccess = results.some(r => r.Status === true);

    res.status(200).send({
      Status: allSuccess,
      partialSuccess: !allSuccess && anySuccess,
      results: results,
      message: allSuccess
        ? "All employees processed successfully"
        : "Some employees processed with errors"
    });

  } catch (e) {
    console.error(e);
    res.status(500).send({
      Status: false,
      message: e.message
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.AllSelectFindTemplateContent = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const Template = _Template(sequelize, DataTypes);

    const TemplateData = await Template.findAll({
      attributes: [
        ["TEMPLATE_NO", "value"],
        ["TEMPLATE_NAME", "Label"],
        ["CONTENT", "CONTENT"],
        ["KEYWORDS", "KEYWORDS"],
        ["SHOW_HEADER", "SHOW_HEADER"],
      ],
      where: { TEMPLATE_NO: req.body.value },
    });

    let data = {
      Template: TemplateData,
    };
    await sequelize.close();
    res.status(200).send({ success: true, data: data });
  } catch (err) {
    await sequelize.close();
    console.log(err);
    res.status(500).send({ success: false, message: err.message });
  } finally {
    await sequelize.close();
  }
};

exports.FindTemplate = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const Template = _Template(sequelize, DataTypes);
    const TemplateData = await Template.findAll({
      attributes: [
        ["TEMPLATE_NO", "value"],
        ["TEMPLATE_NAME", "label"],
      ],
    });
    let data = {
      Template: TemplateData,
    };
    await sequelize.close();
    res.status(200).send({ success: true, data: data });
  } catch (err) {
    await sequelize.close();
    console.log(err);
  } finally {
    await sequelize.close();
  }
};

exports.uploadeddocument = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    try {
      if (req.files) {
        const EMP_DOCS_data = await uploadImage4(
          req.files,
          req.headers.compcode.split("-")[0].toUpperCase()
        );
        console.log(
          "Uploaded file path:",
          EMP_DOCS_data[0].path,
          "Lowercase:",
          EMP_DOCS_data[0].path.toLowerCase()
        );
        if (EMP_DOCS_data.length > 0) {
          res.status(200).send({ pdfPath: EMP_DOCS_data[0].path });
        } else {
          res.status(404).send("No documents uploaded");
        }
      } else {
        res.status(200).send("No File Uploaded");
      }
    } catch (e) {
      console.error(e);
      res.status(500).send("Internal Server Error");
    }
  } catch (e) {
    console.error(e);
    res.status(500).send("Internal Server Error");
  } finally {
    if (sequelize) await sequelize.close();
  }
};

exports.AssetEmpReport = async function (req, res) {
  const compcode = req.query.compcode || req.headers.compcode || req.body?.compcode;
  const sequelize = await dbname(req, compcode);
  const { dateto, dateFrom, flag, branch, category } = { ...req.query, ...req.body };
  const reportName = "Employee Wise Asset Report";

  try {
    // Flag 1 check: Frontend table view ke liye Employee details EMPLOYEEMASTER se fetch karna
    if (flag == 1 || flag == "1") {
      let filterCondition = `WHERE ai.Issue_Date BETWEEN '${dateFrom}' AND '${dateto}'`;
      if (branch && branch !== "ALL") {
        filterCondition += ` AND (em.LOCATION = '${branch}' OR ai.Loc_Code = '${branch}' OR ai.Emp_Loc = '${branch}')`;
      }
      if (category && category !== "ALL") {
        filterCondition += ` AND (ai.Asset_category = '${category}' OR ai.It_category = '${category}' OR ai.Asset_Type = '${category}')`;
      }

      const empData = await sequelize.query(`
        SELECT
          ai.Emp_Code,
          ai.Emp_Code AS "EMP_CODE",
          CONCAT(em.EMPFIRSTNAME, ' ', ISNULL(em.EMPLASTNAME, '')) AS "EMP_NAME",
          ISNULL(dept.Misc_Name, em.DIVISION) AS "DEVISION",
          ISNULL(dept.Misc_Name, em.DIVISION) AS "Department",
          em.EMPLOYEEDESIGNATION AS "DESIGNATION",
          ai.Aset_Code,
          ai.Aset_Name,
          ai.Asset_Type,
          ai.Asset_category,
          ai.It_category,
          ai.Issue_Date,
          ai.Revoke_Date,
          ai.Lost_Date,
          ai.Revoke_Rem,
          em.LASTWOR_DATE AS "LASTWOR_NEWDATE",
          em.LASTWOR_DATE AS "LASTWOR_DATE"
        FROM Asset_Issue ai
        LEFT JOIN EMPLOYEEMASTER em ON em.EMPCODE = ai.Emp_Code
        LEFT JOIN Misc_Mst dept ON dept.Misc_Type = 68 AND dept.Misc_Code = em.DIVISION
        ${filterCondition}
        ORDER BY ai.Issue_Date DESC
      `);

      return res.status(200).send({
        success: true,
        data: empData[0] || [],
      });
    }

    const txnDetails = await sequelize.query(`
      SELECT
        Emp_Code AS "EMPLOYEE CODE",
        (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', EMPLASTNAME)
         FROM EMPLOYEEMASTER
         WHERE EMPLOYEEMASTER.EMPCODE = Asset_Issue.Emp_Code) AS "EMPLOYEE NAME",
        Aset_Code AS "ASSET CODE",
        Aset_Name AS "ASSET NAME",
        Asset_Type AS "ASSET TYPE",
        FORMAT(Issue_Date, 'dd MMM yyyy')  AS "ISSUE DATE",
        FORMAT(Revoke_Date, 'dd MMM yyyy')  AS "REVOKE DATE",
        FORMAT(Lost_Date, 'dd MMM yyyy')  AS "LOST DATE",
        Revoke_Rem AS "REVOKE REMARK"
      FROM Asset_Issue
      WHERE Issue_Date BETWEEN '${dateFrom}' AND '${dateto}'
    `);

    const companyQuery = await sequelize.query(
      `SELECT TOP 1 comp_name FROM Comp_Mst`
    );
    const companyName = companyQuery?.[0]?.[0]?.comp_name || "Company Name";

    // Create Excel workbook
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("EmployeeWiseAsset");

    // Merge and style title
    worksheet.mergeCells("A1:I1");
    worksheet.getCell("A1").value = companyName;
    worksheet.getCell("A1").alignment = {
      vertical: "middle",
      horizontal: "center",
    };
    worksheet.getCell("A1").font = { bold: true, size: 16 };

    worksheet.mergeCells("A2:I2");
    worksheet.getCell("A2").value = reportName;
    worksheet.getCell("A2").alignment = {
      vertical: "middle",
      horizontal: "center",
    };
    worksheet.getCell("A2").font = { bold: true, size: 14 };

    // Add header row
    const headers = txnDetails?.[0]?.length
      ? Object.keys(txnDetails[0][0])
      : [];
    const headerRow = worksheet.addRow(headers);
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF006400" }, // Dark green
      };
      cell.alignment = { vertical: "middle", horizontal: "center" };
    });

    // Add data rows
    txnDetails[0]?.forEach((row) => {
      const rowValues = Object.values(row);
      worksheet.addRow(rowValues);
    });

    // Auto-fit columns
    worksheet.columns.forEach((col) => {
      const header = col?.header?.toString().toUpperCase();

      if (header === "REVOKE REMARK") {
        let maxLength = 12;
        col.eachCell({ includeEmpty: true }, (cell) => {
          const len = cell.value ? cell.value.toString().length : 0;
          if (len > maxLength) maxLength = len;
        });
        col.width = maxLength + 2; // Auto-adjust only for REVOKE REMARK
      } else {
        col.width = 16; // Fixed width for all other columns
      }
    });

    // Send Excel response
    res
      .status(200)
      .setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      )
      .setHeader(
        "Content-Disposition",
        'attachment; filename="EmployeeWiseAsset.xlsx"'
      );

    await workbook.xlsx.write(res);
    res.end();
  } catch (e) {
    console.error("Error generating report:", e);

    if (flag == 1 || flag == "1") {
      return res.status(500).send({
        success: false,
        message: "Error fetching report data",
      });
    }

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("NoData");

    worksheet.getCell("A1").value = "No Data Available";
    worksheet.getCell("A1").font = { bold: true };

    res
      .status(200)
      .setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      )
      .setHeader(
        "Content-Disposition",
        'attachment; filename="EmployeeWiseAsset_NodataAvailable.xlsx"'
      );

    await workbook.xlsx.write(res);
    res.end();
  } finally {
    if (sequelize) await sequelize.close();
  }
};