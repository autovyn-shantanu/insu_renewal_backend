const { _Template } = require("../models/Template");
const { dbname } = require("../utils/dbconfig");
const { Sequelize, DataTypes, UUIDV4 } = require("sequelize");
const path = require("path");
const ExcelJS = require("exceljs");
const FormData = require("form-data");
const axios = require("axios");
const { FILE_UPLOAD_BASE_URL } = require("../config/envConfig");


  exports.AllSelectempdata = async function (req, res) {
    let sequelize;
    try {
      sequelize = await dbname(req, req.headers.compcode);

      function getFinancialYear() {
        const today = new Date();
        const year = today.getFullYear();
        const month = today.getMonth() + 1;

        return month >= 4
          ? `${year}/${(year + 1).toString().slice(-2)}`
          : `${year - 1}/${year.toString().slice(-2)}`;
      }

      const finYear = getFinancialYear();
      const flag = req.body.flag;

      if (flag == 1) {
        // ✅ Flag 1: New API Query (with FIN_APPR, STATUS, and optional empcodes filter)
        const empcodes = req.body.empcode
          ? (Array.isArray(req.body.empcode) ? req.body.empcode : [req.body.empcode]).filter(Boolean)
          : [];

        const data = await sequelize.query(
          `
          SELECT
            '${finYear}' as SESSION,
            ISNULL(e.EMPCODE, '') AS EMPCODE,
            ISNULL(CONCAT(e.EMPFIRSTNAME, ' ', e.EMPLASTNAME), '') AS EMPNAME,
            ISNULL(e.PERMANENTADDRESS1, '') as EMPADDRESSP,
            ISNULL(e.PANNO, '') AS EMPPAN,
            ISNULL(CONVERT(VARCHAR(10), e.DOB, 23), '') AS EMPDOB,
            ISNULL(e.GENDER, '') AS EMPGENDER,
            ISNULL(e.FATHERNAME, '') AS EMPFATHERNAME,
            ISNULL(e.PROBATIONPERIOD, '') as PROBATION_,
            ISNULL(e.CORPORATEMAILID, '') AS EMPEMAIL,
            ISNULL(e.MONTHLY_CTC, 0) AS EMPMONTHLYCTC,
            ISNULL(e.ANNUAL_CTC, 0) AS EMPANNUALCTC,
            ISNULL(e.BRANCH, '') AS EMPBRANCH,
            ISNULL(e.CURRENTADDRESS1, '') AS EMPADDRESSC,
            ISNULL(e.EMPLOYEEDESIGNATION, '') AS EMPDESIGNATION,
            ISNULL(e.EMPLOYEEDESIGNATION, '') AS EMPLOYEEDESIGNATION,
            e.GENDER,
            ISNULL((
                select top 1 misc_name from misc_mst
                where Misc_Type=68 and Export_Type<3 and Misc_Code=e.DIVISION
            ), '') as EMPDEPARTMENT,
            ISNULL((
                select top 1 misc_name from misc_mst
                where Misc_Type=85 and Export_Type<3 and Misc_Code=e.LOCATION
            ), '') as EMPLOCATION,
            ISNULL((
                SELECT TOP 1 cm.Comp_Name
                FROM Comp_Mst cm
                INNER JOIN Godown_Mst gm ON cm.Comp_Code = gm.Comp_Code
                INNER JOIN misc_mst mm ON gm.Godw_Code = mm.misc_hod
                WHERE mm.Misc_Type = 85 AND mm.Export_Type < 3 AND mm.Misc_Code = e.LOCATION
            ), '') AS COMPANY_NAME_EMP,
            ISNULL(e.MOBILE_NO, '') AS EMPMOB,
            ISNULL(CONVERT(VARCHAR(10), e.CURRENTJOINDATE, 23), '') as EMPJOINDATE,
            ISNULL(CONVERT(VARCHAR(10), e.LASTWOR_DATE, 23), '') as EMPLASTDATE,
            ISNULL(s.Basic, 0) as Basic_,
            ISNULL(s.HRA, 0) as HRA_,
            ISNULL(s.Other, 0) as DA_,
            ISNULL(s.Medical, 0) as Medical_,
            ISNULL(s.Uniform, 0) as Uniform_,
            ISNULL(s.Washing, 0) as Washing_,
            ISNULL(s.Gross_Salary, 0) as Gross_Salary_,
            ISNULL(s.Conveyance, 0) as Conveyance_,
            pt.FIN_APPR,
            CASE
              WHEN pt.EMPCODE IS NULL THEN NULL          -- Approver window me nahi gaya to NULL
              WHEN pt.FIN_APPR = 1 THEN 'Approved'       -- Approved
              WHEN pt.FIN_APPR = 0 THEN 'Reject'         -- Rejected
              ELSE 'Pending'                             -- Approver window me gaya hai aur pending hai
            END AS STATUS
          FROM EMPLOYEEMASTER e
          LEFT JOIN SALARYSTRUCTURE s
            ON e.empcode = s.Emp_Code AND s.export_type = 1
          OUTER APPLY (
            SELECT TOP 1 EMPCODE, FIN_APPR
            FROM PRINT_TEMPLATES
            WHERE EMPCODE = e.EMPCODE
            ORDER BY TRAN_ID DESC
          ) pt
          ${empcodes.length > 0 ? "WHERE e.EMPCODE IN (:empcodes)" : ""}
          ORDER BY e.EMPCODE ASC
          `,
          {
            replacements: empcodes.length > 0 ? { empcodes } : {},
            type: sequelize.QueryTypes.SELECT,
          }
        );

        return res.status(200).send({ success: true, data: data });
      } else {
        // ✅ Flag 0 / null / undefined: Old API Query
        const empcodes = Array.isArray(req.body.empcode)
          ? req.body.empcode
          : [req.body.empcode];

        const a = await sequelize.query(
          `
          SELECT
            '${finYear}' as SESSION,
            ISNULL(CONCAT(e.EMPFIRSTNAME, ' ', e.EMPLASTNAME), '') AS EMPNAME,
            ISNULL(e.PERMANENTADDRESS1, '') as EMPADDRESSP,
            ISNULL(e.PANNO, '') AS EMPPAN,
            ISNULL(CONVERT(VARCHAR(10), e.DOB, 23), '') AS EMPDOB,
            ISNULL(e.GENDER, '') AS EMPGENDER,
            ISNULL(e.FATHERNAME, '') AS EMPFATHERNAME,
            ISNULL(e.PROBATIONPERIOD, '') as PROBATION_,
            ISNULL(e.CORPORATEMAILID, '') AS EMPEMAIL,
            ISNULL(e.MONTHLY_CTC, 0) AS EMPMONTHLYCTC,
            ISNULL(e.ANNUAL_CTC, 0) AS EMPANNUALCTC,
            ISNULL(e.BRANCH, '') AS EMPBRANCH,
            ISNULL(e.CURRENTADDRESS1, '') AS EMPADDRESSC,
            ISNULL(e.EMPLOYEEDESIGNATION, '') AS EMPDESIGNATION,
            e.GENDER,
            ISNULL((
                select top 1 misc_name from misc_mst
                where Misc_Type=68 and Export_Type<3 and Misc_Code=e.DIVISION
            ), '') as EMPDEPARTMENT,
            ISNULL((
                select top 1 misc_name from misc_mst
                where Misc_Type=85 and Export_Type<3 and Misc_Code=e.LOCATION
            ), '') as EMPLOCATION,
            ISNULL((
                SELECT TOP 1 cm.Comp_Name
                FROM Comp_Mst cm
                INNER JOIN Godown_Mst gm ON cm.Comp_Code = gm.Comp_Code
                INNER JOIN misc_mst mm ON gm.Godw_Code = mm.misc_hod
                WHERE mm.Misc_Type = 85 AND mm.Export_Type < 3 AND mm.Misc_Code = e.LOCATION
            ), '') AS COMPANY_NAME_EMP,
            ISNULL(e.EMPCODE, '') AS EMPCODE,
            ISNULL(e.MOBILE_NO, '') AS EMPMOB,
            ISNULL(CONVERT(VARCHAR(10), e.CURRENTJOINDATE, 23), '') as EMPJOINDATE,
            ISNULL(CONVERT(VARCHAR(10), e.LASTWOR_DATE, 23), '') as EMPLASTDATE,
            ISNULL(s.Basic, 0) as Basic_,
            ISNULL(s.HRA, 0) as HRA_,
            ISNULL(s.Other, 0) as DA_,
            ISNULL(s.Medical, 0) as Medical_,
            ISNULL(s.Uniform, 0) as Uniform_,
            ISNULL(s.Washing, 0) as Washing_,
            ISNULL(s.Gross_Salary, 0) as Gross_Salary_,
            ISNULL(s.Conveyance, 0) as Conveyance_
          FROM EMPLOYEEMASTER e
          LEFT JOIN SALARYSTRUCTURE s
            ON e.empcode = s.Emp_Code AND s.export_type = 1
          WHERE e.EMPCODE IN (:empcodes)
          `,
          {
            replacements: { empcodes },
            type: sequelize.QueryTypes.SELECT,
          }
        );

        return res.status(200).send({ success: true, data: a });
      }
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

async function uploadImage4(files, Comp_Code, Created_by) {
  try {
    let dataArray = [];
    // console.log(files);
    await Promise.all(
      files?.map(async (file, index) => {
        const customPath = `${Comp_Code.toLowerCase()}/ENQ/pdfFile/`;
        const ext = path.extname(file.originalname);
        // Generate randomUUID
        const randomUUID = UUIDV4();
        // Append extension to randomUUID
        const fileName = randomUUID + ext;
        const formData = new FormData();
        formData.append("photo", file.buffer, fileName);
        formData.append("customPath", customPath);
        try {
          const response = await axios.post(
            `${FILE_UPLOAD_BASE_URL}/upload-photo`,
            formData,
            {
              headers: formData.getHeaders(),
            }
          );

          console.log("Upload server response:", response.data);
          const data = {
            SRNO: index,
            User_Name: Created_by,
            DOC_NAME: file.originalname,
            fieldname: file.fieldname,
            path: `${customPath}${fileName}`,
          };
          // console.log(data, 'data');
          dataArray.push(data);
          console.log(`Image uploaded successfully`);
        } catch (error) {
          console.log(error);
          console.error(`Error uploading image ${index}:, error.message`);
        }
        // Doc_Type TRAN_ID SRNO  path  File_Name User_Name Upload_Date Export_type
      })
    );
    return dataArray;
  } catch (e) {
    console.log(e);
  }
}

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
          res.status(200).send({ pdfPatH: EMP_DOCS_data[0].path });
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

async function getCustomMonthDynamic(sequelize, date) {
  if (!date) {
    throw new Error("Date is required");
  }

  const d = new Date(date);

  // VALIDATION
  if (isNaN(d.getTime())) {
    throw new Error(`Invalid date received: ${date}`);
  }

  const formattedDate = d.toISOString().split("T")[0];
  console.log(`Fetching custom month for date: ${formattedDate}`);
  const query = `
    SELECT Misc_Code, Misc_Dtl1, Misc_Dtl2
    FROM Misc_Mst
    WHERE Misc_Type = 25
      AND TRY_CONVERT(DATE, Misc_Dtl1, 103) <= :date
      AND TRY_CONVERT(DATE, Misc_Dtl2, 103) >= :date
  `;

  const [rows] = await sequelize.query(query, {
    replacements: { date: formattedDate }
  });
  console.log(rows, "rows")
  if (rows.length > 0) {
    const row = rows[0];

    const customMonth = row.Misc_Code.toString().padStart(2, "0");

    // Fix date parsing
    const [day, month, year] = row.Misc_Dtl2.split("/");
    const customYear = parseInt(year);

    return {
      customMonth,
      customYear
    };
  }
  else {
    // fallback logic
    const day = d.getDate();
    const month = d.getMonth() + 1;
    const year = d.getFullYear();
    return {
      customMonth: month.toString().padStart(2, "0"),
      customYear: year,
    };
  }
}




async function saveEmpAtnrunTemp(
  month,
  empcode,
  sequelize,
  compcode,
  createdByOverride = null
) {
  try {

    if (month == 5) {
      return {
        success: true,
        message: "Month 5 skipped"
      };
    }

    if (!month || !empcode) {
      return {
        success: false,
        message: "month and empcode are required"
      };
    }

    const intMonth = parseInt(month, 10);

    // ==========================================
    // CHECK DUPLICATE
    // ==========================================

    const [exists] = await sequelize.query(
      `
      SELECT TOP 1 Emp_Code
      FROM Emp_Atnrun_Temp
      WHERE Emp_Code = :empcode
        AND Rerun = :month
        AND Type = 'AUTO'
      `,
      {
        replacements: {
          empcode,
          month: intMonth
        }
      }
    );

    if (exists.length > 0) {
      return {
        success: true,
        message: "Already exists"
      };
    }

    // ==========================================
    // INSERT
    // ==========================================

    await sequelize.query(
      `
      INSERT INTO Emp_Atnrun_Temp
      (
        Emp_Code,
        Rerun,
        Type,
        Seq_No,
        Loc_Code,
        Created_by
      )
      VALUES
      (
        :empcode,
        :month,
        'AUTO',
        1,
        1,
        :createdBy
      )
      `,
      {
        replacements: {
          empcode,
          month: intMonth,
          createdBy: createdByOverride || empcode
        }
      }
    );

    return {
      success: true,
      message: "Data saved successfully"
    };

  } catch (err) {

    console.log(
      "Error in saveEmpAtnrunTemp :",
      err
    );

    return {
      success: false,
      message: err.message
    };

  }
}

async function invalidatePunchInfoByUtd(rawCompcode, sequelize, utds) {
  try {
    const ids = String(Array.isArray(utds) ? utds.join(",") : utds)
      .split(",")
      .map((s) => parseInt(s, 10))
      .filter(Number.isFinite);
    if (!ids.length) return;
    const [rows] = await sequelize.query(
      `SELECT Emp_Code, CONVERT(varchar(10), dateoffice, 23) AS d FROM attendancetable WHERE Utd IN (${ids.join(",")})`
    );
    await invalidatePunchInfoFor(rawCompcode, rows.map((r) => ({ empCode: r.Emp_Code, date: r.d })));
  } catch (e) {
    console.error("[punchinfo] invalidation by Utd failed:", e.message);
  }
}

async function processSingleEmployeeApproval({
  sequelize,
  req,
  EMPCODE,
  Appr_Code,
  Utd,
  ApproveOrRej,
  Remark,
  moduleCode, // already resolved once outside the loop
}) {
  const response = { Status: false, Message: "" };

  const a = await sequelize.query(
    `SELECT top 1 * from Approval_Matrix where empcode = '${EMPCODE}' and module_code='${moduleCode}'`
  );

  const b = await sequelize.query(
    `select cast(dateoffice as date) as dateoffice ,in1 ,out1 ,In_Add ,Out_Add from attendancetable where utd in (${Utd})`
  );

  if (!b[0] || !b[0][0]) {
    return { Status: false, Message: `No attendance record found for Utd(s): ${Utd}` };
  }

  // Attendance lock check (Join_Date based)
  const result6 = await sequelize.query(
    `select
      iif(
          Join_Date IS NOT NULL
          AND cast(Join_Date as date) >= cast('${b[0][0].dateoffice}' as date),
          1,
          0
      ) as Result,
      cast(Join_Date as date) as Join_Date
    from Misc_Mst
    where Misc_Type = 85
      and misc_Code in (
          select location
          from EMPLOYEEMASTER
          where empcode = '${EMPCODE}'
      )`
  );

  if (result6[0].length > 0 && result6[0][0].Result == 1) {
    const joinDate = result6[0][0].Join_Date;
    const datePart = joinDate ? ` on ${joinDate}` : "";
    return {
      Status: false,
      Message: `Attendance is locked${datePart}! Leave Application not Allowed`,
    };
  }

  const getCustomMonthYear = await getCustomMonthDynamic(sequelize, b[0][0].dateoffice);
  const Month = getCustomMonthYear?.customMonth || "";

  if (!a[0] || a[0].length === 0) {
    return { Status: false, Message: `No approval matrix found for EMPCODE ${EMPCODE}` };
  }

  let ApprovalLevel = 0;
  const approver1_A = a[0][0].approver1_A?.toUpperCase();
  const approver2_A = a[0][0].approver2_A?.toUpperCase();
  const approver3_A = a[0][0].approver3_A?.toUpperCase();
  const approver1_B = a[0][0].approver1_B?.toUpperCase();
  const approver2_B = a[0][0].approver2_B?.toUpperCase();
  const approver3_B = a[0][0].approver3_B?.toUpperCase();

  const apprCodeUpper = Appr_Code?.toUpperCase().trim();

  if (approver1_A?.trim() === apprCodeUpper || approver1_B?.trim() === apprCodeUpper) {
    ApprovalLevel = 1;
  } else if (approver2_A?.trim() === apprCodeUpper || approver2_B?.trim() === apprCodeUpper) {
    ApprovalLevel = 2;
  } else if (approver3_A?.trim() === apprCodeUpper || approver3_B?.trim() === apprCodeUpper) {
    ApprovalLevel = 3;
  }

  if (ApprovalLevel === 0) {
    return { Status: false, Message: `${Appr_Code} is not a valid approver for ${EMPCODE}` };
  }

  const asd = ApprovalLevel == 1 ? 1 : ApprovalLevel - 1;

  if (ApproveOrRej == 1) {
    // ---------- APPROVE ----------
    let result1 = "";
    if (ApprovalLevel == 1) {
      result1 = `UPDATE attendancetable
        SET Appr_${ApprovalLevel}_Stat = 1,
        Appr_${ApprovalLevel}_date = GETDATE(),
        Appr_${ApprovalLevel}_Code = '${Appr_Code}',
        Appr_${ApprovalLevel}_Rem = '${Remark}' ,mi_type = 1
        WHERE  Utd IN (${Utd}) and Appr_${ApprovalLevel}_Stat IS NULL and man_appr !='Y'`;
    } else {
      result1 = `UPDATE attendancetable
        SET Appr_${ApprovalLevel}_Stat = 1,
        Appr_${ApprovalLevel}_date = GETDATE(),
        Appr_${ApprovalLevel}_Code = '${Appr_Code.toUpperCase()}',
        Appr_${ApprovalLevel}_Rem = '${Remark}'
        WHERE  Utd IN (${Utd}) and Appr_${ApprovalLevel}_Stat IS NULL and Appr_${asd}_Stat is not null`;
    }
    await sequelize.query(result1);

    response.Message =
      ApprovalLevel == 1
        ? "Approval 1 Updated Successfully"
        : ApprovalLevel == 2
          ? "Approval 2 Updated Successfully"
          : "Approval 3 Updated Successfully";

    const isFinalLevel =
      ApprovalLevel == 3 ||
      (ApprovalLevel == 2 && !a[0][0].approver3_A && !a[0][0].approver3_B) ||
      (ApprovalLevel == 1 &&
        !a[0][0].approver3_A &&
        !a[0][0].approver3_B &&
        !a[0][0].approver2_A &&
        !a[0][0].approver2_B);

    if (isFinalLevel) {
      await sequelize.query(`UPDATE attendancetable
                              SET man_appr = 'Y'
                              WHERE  Utd IN (${Utd}) and man_appr = 'N'`);
      response.Message = "Final Approval Done";

      const [data] = await sequelize.query(
        `select * from Emp_Atnrun where emp_code='${EMPCODE}' and Rerun=${Month} and seq_no = 1`
      );
      if (data.length == 0) {
        const tempResult = await saveEmpAtnrunTemp(
          Month,
          EMPCODE,
          sequelize,
          req.headers.compcode,
          "ApproveAttendance_Bulk"
        );
        if (!tempResult.success) {
          return { Status: false, Message: tempResult.message };
        }
        await sequelize.query(
          `INSERT INTO [Emp_Atnrun] (Emp_Code, Rerun,Type,seq_no)
           VALUES ('${EMPCODE}', '${Month}', 0,1)`
        );
      }
    }
  } else {
    // ---------- REJECT ----------
    let result2 = "";
    const commonRejectSet = `
      man_appr = null, in1mannual = null, out1mannual = null, Man_Rej='Y',
      in1 = CASE
        WHEN App_in1 IS NULL THEN BM_IN1
        WHEN BM_IN1 IS NULL THEN App_in1
        WHEN App_in1 <= BM_IN1 THEN App_in1
        ELSE BM_IN1
      END,
      out1 = CASE
        WHEN App_out1 IS NULL THEN BM_OUT1
        WHEN BM_OUT1 IS NULL THEN App_out1
        WHEN App_out1 >= BM_OUT1 THEN App_out1
        ELSE BM_OUT1
      END,
      Reject_By = '${Appr_Code.toUpperCase()}'`;

    if (ApprovalLevel == 1) {
      result2 = `UPDATE attendancetable
        SET Appr_${ApprovalLevel}_Stat = 0,
        Appr_${ApprovalLevel}_date = GETDATE(),
        Appr_${ApprovalLevel}_Code = '${Appr_Code.toUpperCase()}',
        Appr_${ApprovalLevel}_Rem = '${Remark}',
        ${commonRejectSet}
        WHERE  Utd IN (${Utd}) and Appr_${ApprovalLevel}_Stat is null and man_appr !='Y'`;
    } else {
      result2 = `UPDATE attendancetable
        SET Appr_${ApprovalLevel}_Stat = 0,
        Appr_${ApprovalLevel}_date = GETDATE(),
        Appr_${ApprovalLevel}_Code = '${Appr_Code.toUpperCase()}',
        Appr_${ApprovalLevel}_Rem = '${Remark}',
        ${commonRejectSet}
        WHERE  Utd IN (${Utd}) and Appr_${ApprovalLevel}_Stat is null and Appr_${asd}_Stat is not null`;
    }
    await sequelize.query(result2);
    await invalidatePunchInfoByUtd(req.headers.compcode, sequelize, Utd); // rejection restores in1/out1 -> drop getPunchingInfo snapshot

    await sequelize.query(`INSERT INTO Man_Reject
      SELECT att.EMP_CODE, att.dateoffice,
      SUBSTRING(REPLACE(CONVERT(VARCHAR, att.In1, 108), ':', '.'),0,5) AS In1_Time,
      SUBSTRING(REPLACE(CONVERT(VARCHAR, att.Out1, 108), ':', '.'),0,5) AS Out12_Time,
      '${Appr_Code.toUpperCase()}' AS Some_Column
      FROM attendancetable AS att WHERE att.Utd IN (${Utd})`);

    response.Message = "Final Rejection completed";
  }

  // ---------- Next-approver notification (email + in-app) ----------
  let nextApprover = null;
  if (ApprovalLevel === 1) {
    nextApprover = { Level: 2, ApproverA: a[0][0].approver2_A || null };
  } else if (ApprovalLevel === 2) {
    nextApprover = { Level: 3, ApproverA: a[0][0].approver3_A || null };
  }

  const Heading_Label = moduleCode.toLowerCase() === "attdence" ? "Attendance" : "Misspunch";
  const Created_By = req?.headers?.name || "";

  if (ApproveOrRej == 1 && nextApprover && nextApprover.ApproverA) {
    const empcodeAppr = nextApprover.ApproverA;

    const [gmailResult] = await sequelize.query(
      `SELECT CORPORATEMAILID FROM employeemaster WHERE empcode = '${empcodeAppr}'`
    );
    const [EMPNameResult] = await sequelize.query(
      `SELECT CONCAT(empfirstname, ' ', EMPLASTNAME) AS EMPLOYEENAME FROM employeemaster WHERE empcode = '${EMPCODE}'`
    );
    const EMPName = EMPNameResult.length ? EMPNameResult[0].EMPLOYEENAME : "Unknown";
    const to = gmailResult.length ? gmailResult[0].CORPORATEMAILID : null;

    let AtnTime = "", AtnLabel = "";
    if (b[0][0].in1 != null) { AtnTime = b[0][0].in1; AtnLabel = "IN Time"; }
    else if (b[0][0].out1) { AtnTime = b[0][0].out1; AtnLabel = "OUT Time"; }

    let AtnAdd = "", AddLabel = "";
    if (b[0][0].In_Add != null) { AtnAdd = b[0][0].In_Add; AddLabel = "IN"; }
    else if (b[0][0].Out_Add) { AtnAdd = b[0][0].Out_Add; AddLabel = "OUT"; }

    const htmlContent = `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;border-top:6px solid #1976d2;">
        <div style="background:#1976d2;color:#fff;padding:20px;text-align:center;">
          <h2 style="margin:0;">New ${Heading_Label} Request Submitted</h2>
        </div>
        <div style="padding:25px 30px;color:#333;">
          <p>Hello Approver,</p>
          <p>A new ${Heading_Label} application has been submitted by an employee. Please review and take necessary action.</p>
          <div style="background:#f1f8ff;border-left:4px solid #1976d2;padding:12px 15px;margin:15px 0;border-radius:5px;">
            <strong>${Heading_Label} Details:</strong><br/>
            &bull; Employee Name: <b>${EMPName}</b><br/>
            &bull; Employee Code: <b>${EMPCODE}</b><br/>
            &bull; ${Heading_Label} ${AtnLabel}: <b>${AtnTime}</b><br/>
            &bull; Date: <b>${b[0][0].dateoffice}</b><br/>
            &bull; ${AddLabel} Address: <b>${AtnAdd}</b><br/>
          </div>
          <p>If you have any questions, please contact HR.</p>
        </div>
      </div>`;

    const [IsmailSend] = await sequelize.query(
      `SELECT Enable_Mail_Leave_Punch FROM COMP_KEYDATA`,
      { type: sequelize.QueryTypes.SELECT }
    );
    const isMailEnabled = Number(IsmailSend?.[0]?.Enable_Mail_Leave_Punch) === 1;

    if (isMailEnabled && to && typeof to === "string" && to.includes("@") && to.includes(".")) {
      await sendEmail(to, "Requesting for Attendance", htmlContent);
    }

    await sequelize.query(`
      INSERT INTO Erp_Notification (EmpCode, Message, Type, Created_By)
      VALUES ('${empcodeAppr}', 'New ${Heading_Label} ${AtnLabel} Request Submitted
      by: ${EMPName}(${EMPCODE})', '${Heading_Label}', '${Created_By}')`);
  } else if (ApproveOrRej == 1) {
    // final approval, no next approver -> notify employee
    const [EMPNameResult] = await sequelize.query(
      `SELECT CONCAT(empfirstname, ' ', EMPLASTNAME) AS EMPLOYEENAME FROM employeemaster WHERE empcode = '${EMPCODE}'`
    );
    const EMPName = EMPNameResult.length ? EMPNameResult[0].EMPLOYEENAME : "Unknown";

    await sequelize.query(`
      INSERT INTO Erp_Notification (EmpCode, Message, Type, Created_By)
      VALUES ('${EMPCODE}', 'Dear ${EMPName}(${EMPCODE}) Your ${Heading_Label} Request Finally Approved', '${Heading_Label}', '${Created_By}')`);
  }

  response.Status = true;
  return response;
}


exports.ApproveAttendance_New = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  const results = [];

  try {
    const EMPCODE_LIST = (req.query.EMPCODE || "").split(",").map((s) => s.trim()).filter(Boolean);
    const UTD_LIST = (req.query.Utd || "").split(",").map((s) => s.trim()).filter(Boolean);
    const Appr_Code = req.query.Appr_Code;
    const ApproveOrRej = req.query.ApproveOrRej;
    const Remark = req.query.Remark;
    const module = req.query.module ? req.query.module : "attdence";

    if (EMPCODE_LIST.length === 0 || UTD_LIST.length === 0) {
      return res.status(400).send({ Status: false, Message: "EMPCODE and Utd are required", Result: [] });
    }
    if (EMPCODE_LIST.length !== UTD_LIST.length) {
      return res.status(400).send({
        Status: false,
        Message: "EMPCODE and Utd count mismatch — each Utd must map to one EMPCODE",
        Result: [],
      });
    }

    // resolve moduleCode ONCE (same for every employee)
    let moduleCode = module;
    const [keyData] = await sequelize.query(`SELECT attendace_keyword, mp_keyword FROM COMP_KEYDATA`);
    const keyRow = keyData[0];
    if (keyRow) {
      if (module.toLowerCase() === "attdence") moduleCode = keyRow.attendace_keyword;
      else if (module.toLowerCase() === "misspunch") moduleCode = keyRow.mp_keyword;
    }

    // group Utd by EMPCODE so each employee's rows are processed together
    const grouped = {};
    EMPCODE_LIST.forEach((emp, idx) => {
      if (!grouped[emp]) grouped[emp] = [];
      grouped[emp].push(UTD_LIST[idx]);
    });

    // process sequentially (avoid concurrent writes on same tables)
    for (const emp of Object.keys(grouped)) {
      const utdForEmp = grouped[emp].join(",");
      try {
        const singleResult = await processSingleEmployeeApproval({
          sequelize,
          req,
          EMPCODE: emp,
          Appr_Code,
          Utd: utdForEmp,
          ApproveOrRej,
          Remark,
          moduleCode,
        });
        results.push({ EMPCODE: emp, Utd: utdForEmp, ...singleResult });
      } catch (innerErr) {
        console.error(`Bulk approval failed for EMPCODE ${emp}:`, innerErr);
        results.push({
          EMPCODE: emp,
          Utd: utdForEmp,
          Status: false,
          Message: "Error occurred while processing this employee",
          Error: innerErr.original?.message || innerErr.message,

        });
      }
    }

    const anyFail = results.some((r) => r.Status === false);
    console.log(anyFail, "2")

    res.status(200).send({
      Status: !anyFail,
      Message: anyFail ? "Some records failed — check Result array" : "All records processed successfully",
      Query: "",
      Result: results,
    });
  } catch (e) {
    console.error(e);
    res.status(500).send({
      Status: false,
      Message: "Error occurred while processing bulk approval",
      Query: "",
      Result: {},
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};