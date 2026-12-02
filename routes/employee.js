const { dbname } = require("../utils/dbconfig");
const xlsx = require("xlsx");
const ExcelJS = require("exceljs");
const { _AssetIssue } = require("../models/AssetIssue");
const { DataTypes } = require("sequelize");


exports.approvechangeLoc = async function (req, res) {
  try {
    const sequelize = await dbname(req, req.headers.compcode);
    console.log(req.body, "req.body");
    const mainData = req.body.tran_id;
    const Appr_Code = req.body.Appr_Code;
    const Remark = req.body.Remark ? `'${req.body.Remark}'` : null;
    if (!Appr_Code) {
      return res.status(400).send({
        status: false,
        Message: "Appr_Code is mandatory",
      });
    }

    console.log(mainData?.length, "mainData?.length");
    if (!mainData?.length) {
      return res.status(400).send({
        status: false,
        Message: "Please select the entry to approve",
      });
    }

    console.log(mainData, "mainData")
    await processMainDatachangeLocApprove(
      req.headers.compcode,
      mainData,
      sequelize,
      Appr_Code,
      Remark
    );

    return res
      .status(200)
      .send({ success: true, Message: "Approved Successfully" });
  } catch (e) {
    console.error(e);
    return res
      .status(500)
      .send({ status: false, Message: "Internal Server Error" });
  }
};
async function processMainDatachangeLocApprove(
  compcodePassed,
  mainData,
  sequelize,
  Appr_Code,
  Remark
) {
  const t = await sequelize.transaction();
  try {
    for (const item of mainData) {
      const c = item?.rowData;
      console.log(mainData, "kkkkk");

      const empcode = c?.CreatedBy;
      const tran_id = c?.UTD;

      const a = await sequelize.query(
        `SELECT top 1 * from Approval_Matrix where empcode = :empcode and module_code = 'EMP_LOC_TRANSFER'`,
        { replacements: { empcode }, transaction: t }
      );
      const comp_name = await sequelize.query(
        `select top 1 comp_name from comp_mst`
      );
      if (a[0]?.length > 0) {
        const approvers = a[0][0];
        console.log(approvers, 'approvers')
        let ApprovalLevel = 0;
        let Final_apprvl = null;
        if (
          [
            approvers.approver1_A?.toLowerCase(),
            approvers.approver1_B?.toLowerCase(),
          ].includes(Appr_Code?.toLowerCase())
        ) {
          ApprovalLevel = 1;
        } else if (
          [
            approvers.approver2_A?.toLowerCase(),
            approvers.approver2_B?.toLowerCase(),
          ].includes(Appr_Code?.toLowerCase())
        ) {
          ApprovalLevel = 2;
        } else if (
          [
            approvers.approver3_A?.toLowerCase(),
            approvers.approver3_B?.toLowerCase(),
          ].includes(Appr_Code?.toLowerCase())
        ) {
          ApprovalLevel = 3;
        }

        if (ApprovalLevel === 0) {
          return res.status(201).send({
            Status: "false",
            Message: "You are not the right person to approve this",
            Query: "",
          });
        }

        if (
          (ApprovalLevel === 1 && !approvers.approver2_A && !approvers.approver2_B && !approvers.approver2_C) ||
          (ApprovalLevel === 2 && !approvers.approver3_A && !approvers.approver3_B && !approvers.approver3_C) ||
          (ApprovalLevel === 3)
        ) {
          Final_apprvl = 1;
        }

        const data = {
          Appr_Code,
          Remark,
          Final_apprvl,
        };

        let query = "";
        let query2 = null;
        if (ApprovalLevel === 1) {
          query = `
              UPDATE EmployeeTransfers
              SET Appr_1_Code = :Appr_Code,
                  Appr_1_Stat = 1,
                  Appr_1_Rem = :Remark,
                  Appr_1_date = GETDATE(),
                  Fin_Appr = :Final_apprvl
              WHERE UTD = :tran_id AND Appr_1_Stat IS NULL AND Fin_Appr IS NULL;
            `;


        } else if (ApprovalLevel === 2) {
          query = `
              UPDATE EmployeeTransfers
              SET Appr_2_Code = :Appr_Code,
                  Appr_2_Stat = 1,
                  Appr_2_Rem = :Remark,
                  Appr_2_date = GETDATE(),
                  Fin_Appr = :Final_apprvl
              WHERE UTD = :tran_id AND Appr_2_Stat IS NULL AND Appr_1_Stat IS NOT NULL AND Fin_Appr IS NULL;
            `;
        } else if (ApprovalLevel === 3) {
          query = `
              UPDATE EmployeeTransfers
              SET Appr_3_Code = :Appr_Code,
                  Appr_3_Stat = 1,
                  Appr_3_Rem = :Remark,
                  Appr_3_date = GETDATE(),
                  Fin_Appr = 1
              WHERE UTD = :tran_id AND Appr_3_Stat IS NULL AND Appr_2_Stat IS NOT NULL AND Fin_Appr IS NULL;
            `;
        }
        if (Final_apprvl === 1) {
          const [[EMPLOCTRANSFERDATA]] = await sequelize.query(`
    SELECT TransferTo ,CurrtBranch,
      *
    FROM EmployeeTransfers
    WHERE UTD = ${tran_id}
  `);
          console.log(EMPLOCTRANSFERDATA, "EMPLOCTRANSFERDATA")
          await sequelize.query(`
        UPDATE employeemaster
        SET location='${EMPLOCTRANSFERDATA?.TransferTo}'
         WHERE UTD = ${tran_id} `)
        }

        const [affectedRows] = await sequelize.query(
          `SELECT * FROM EmployeeTransfers WHERE UTD = :tran_id;`,
          { replacements: { tran_id }, transaction: t }
        );

        if (affectedRows.length > 0) {
          if (query2) {
            await sequelize.query(query2, {
              replacements: { ...data, tran_id },
              transaction: t,
            });
          }
          await sequelize.query(query, {
            replacements: { ...data, tran_id },
            transaction: t,
          });
        }

        console.log({
          success: true,
          Message:
            affectedRows.length === 0
              ? "Cannot Approve"
              : `Approved on level ${ApprovalLevel}`,
        });
      }
    }

    await t.commit();
  } catch (e) {
    console.error(e);
    await t.rollback();
    throw e;
  }
}

exports.rejectchangeLoc = async function (req, res) {
  try {
    const sequelize = await dbname(req, req.headers.compcode);
    const mainData = req.body.tran_id;
    const Appr_Code = req.body.Appr_Code;
    const Remark = req.body.Remark ? `'${req.body.Remark}'` : null;

    if (!Appr_Code) {
      return res.status(400).send({
        status: false,
        Message: "Appr_Code is mandatory",
      });
    }

    if (!mainData?.length) {
      return res.status(400).send({
        status: false,
        Message: "Please select the entry to reject",
      });
    }

    const response = await processMainDatachangeLocReject(
      req.headers.compcode,
      mainData,
      sequelize,
      Appr_Code,
      Remark
    );

    if (!response.success) {
      return res.status(400).send(response);
    }

    return res.status(200).send(response);

  } catch (e) {
    console.error(e);
    return res
      .status(500)
      .send({ status: false, Message: "Internal Server Error" });
  }
};

async function processMainDatachangeLocReject(
  compcodePassed,
  mainData,
  sequelize,
  Appr_Code,
  Remark
) {
  const t = await sequelize.transaction();
  let finalMessage = "Request Rejected Successfully";
  try {
    for (const item of mainData) {
      const c = item?.rowData;
      const empcode = c?.CreatedBy;
      const tran_id = c?.UTD;
      const a = await sequelize.query(
        `SELECT top 1 * from Approval_Matrix where empcode = :empcode and module_code = 'EMP_LOC_TRANSFER'`,
        { replacements: { empcode }, transaction: t }
      );

      if (a[0]?.length > 0) {
        const approvers = a[0][0];
        let ApprovalLevel = 0;

        if (
          [
            approvers.approver1_A?.toLowerCase(),
            approvers.approver1_B?.toLowerCase(),
          ]
            .map((approver) => approver?.toLowerCase())
            .includes(Appr_Code?.toLowerCase())
        ) {
          ApprovalLevel = 1;
        } else if (
          [approvers.approver2_A, approvers.approver2_B]
            .map((approver) => approver?.toLowerCase())
            .includes(Appr_Code?.toLowerCase())
        ) {
          ApprovalLevel = 2;
        } else if (
          [approvers.approver3_A, approvers.approver3_B]
            .map((approver) => approver?.toLowerCase())
            .includes(Appr_Code?.toLowerCase())
        ) {
          ApprovalLevel = 3;
        }

        if (ApprovalLevel === 0) {
          await t.rollback();

          return {
            success: false,
            Message: "You are not the right person to approve this",
          };
        }

        const data = {
          Appr_Code,
          Remark,
        };

        let query = "";
        if (ApprovalLevel === 1) {
          query = `
              UPDATE EmployeeTransfers
              SET Appr_1_Code = :Appr_Code,
                  Appr_1_Stat = 0,
                  Appr_1_Rem = :Remark,
                   Appr_1_date = GETDATE(),
                  Fin_Appr = 0
              WHERE UTD = :tran_id AND Appr_1_Stat IS NULL AND Fin_Appr IS NULL;
            `;



        } else if (ApprovalLevel === 2) {
          query = `
              UPDATE EmployeeTransfers
              SET Appr_2_Code = :Appr_Code,
                  Appr_2_Stat = 0,
                  Appr_2_Rem = :Remark,
                   Appr_2_date = GETDATE(),
                  Fin_Appr = 0
              WHERE UTD = :tran_id AND Appr_2_Stat IS NULL AND Appr_1_Stat IS NOT NULL AND Fin_Appr IS NULL;
            `;



        } else if (ApprovalLevel === 3) {
          query = `
              UPDATE EmployeeTransfers
              SET Appr_3_Code = :Appr_Code,
                  Appr_3_Stat = 0,
                  Appr_3_Rem = :Remark,
                   Appr_3_date = GETDATE(),
                  Fin_Appr = 0
              WHERE UTD = :tran_id AND Appr_3_Stat IS NULL AND Appr_2_Stat IS NOT NULL AND Fin_Appr IS NULL;
            `;
        }

        const [affectedRows] = await sequelize.query(
          `SELECT * FROM EmployeeTransfers WHERE UTD = :tran_id;`,
          { replacements: { tran_id }, transaction: t }
        );

        if (affectedRows.length > 0) {
          await sequelize.query(query, {
            replacements: { ...data, tran_id },
            transaction: t,
          });
        }
        if (affectedRows.length === 0) {
          finalMessage = "Cannot Reject";
        } else {
          finalMessage = `Rejected on level ${ApprovalLevel}`;
        }

        console.log({
          success: true,
          Message:
            affectedRows.length === 0
              ? "Cannot Reject"
              : `Rejected on level ${ApprovalLevel}`,
        });
      }
    }

    await t.commit();
    return {
      status: true,
      success: true,
      Message: finalMessage
    };
  } catch (e) {
    console.error(e);
    await t.rollback();
    throw e;
  }
}

exports.ApproverViewLocTransfr = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const empcode = req.body.Appr_Code;
    const DateFrom = req.body.DateFrom;
    const DateTo = req.body.DateTo;
    const loc_code = req.body.loc_code;
    const query = `
SELECT
outer_data.,
-- ✅ Branch Name from misc_mst
(SELECT TOP 1 Misc_Name FROM Misc_Mst
WHERE Misc_Type = 85 AND Misc_Code = outer_data.CurrtBranch
AND ISNULL(Export_Type, 0) < 3) AS CurrtBranchName,
(SELECT TOP 1 Misc_Name FROM Misc_Mst
WHERE Misc_Type = 85 AND Misc_Code = outer_data.TransferTo
AND ISNULL(Export_Type, 0) < 3) AS TransferToName
FROM (
select
iif((SELECT top 1 empcode FROM Approval_Matrix WHERE '${empcode}'
IN (approver1_A, approver1_B) and module_code = 'EMP_LOC_TRANSFER' and EmployeeTransfers.CreatedBy
collate database_default = empcode collate database_default) is not null ,Appr_1_Stat,
iif((SELECT top 1 empcode FROM Approval_Matrix WHERE '${empcode}'
IN (approver2_A, approver2_B) and module_code = 'EMP_LOC_TRANSFER' and EmployeeTransfers.CreatedBy
collate database_default = empcode collate database_default) is not null , Appr_2_Stat,
iif((SELECT top 1 empcode FROM Approval_Matrix WHERE '${empcode}'
IN (approver3_A, approver3_B) and module_code = 'EMP_LOC_TRANSFER' and EmployeeTransfers.CreatedBy
collate database_default = empcode collate database_default) is not null,Appr_3_Stat,null))) as status_khud_ka,
(select top 1 concat(EMPFIRSTNAME , ' ' , EMPLASTNAME) FROM employeemaster
where empcode = (
select iif(Appr_1_Code is not null,Appr_1_Code,
(select iif(Approver1_A = '${empcode}', Approver1_A, iif(Approver1_B = '${empcode}',Approver1_B,Approver1_A))
from Approval_Matrix where module_code = 'EMP_LOC_TRANSFER'
and EmployeeTransfers.CreatedBy collate database_default = empcode collate database_default))
) and Export_Type < 3) as apr1_name,
(select top 1 concat(EMPFIRSTNAME , ' ' , EMPLASTNAME) FROM employeemaster
where empcode = (
select iif(Appr_2_Code is not null,Appr_2_Code,
(select iif(Approver2_A = '${empcode}', Approver2_A, iif(Approver2_B = '${empcode}',Approver2_B,Approver2_A))
from Approval_Matrix where module_code = 'EMP_LOC_TRANSFER'
and EmployeeTransfers.CreatedBy collate database_default = empcode collate database_default))
) and Export_Type < 3) as apr2_name,
(select top 1 concat(EMPFIRSTNAME , ' ' , EMPLASTNAME) FROM employeemaster
where empcode = (
select iif(Appr_3_Code is not null,Appr_3_Code,
(select iif(Approver3_A = '${empcode}',Approver3_A,iif(Approver3_B = '${empcode}',Approver3_B,Approver3_A))
from Approval_Matrix where module_code = 'EMP_LOC_TRANSFER'
and EmployeeTransfers.CreatedBy collate database_default = empcode collate database_default))
) and Export_Type < 3) as apr3_name,
iif(fin_appr is null,
iif((SELECT top 1 empcode FROM Approval_Matrix WHERE '${empcode}'
IN (approver1_A, approver1_B) and module_code = 'EMP_LOC_TRANSFER'
and EmployeeTransfers.CreatedBy collate database_default = empcode collate database_default) is not null,
Appr_1_Stat,
iif((SELECT top 1 1 as result FROM Approval_Matrix WHERE '${empcode}'
IN (approver2_A, approver2_B) and module_code = 'EMP_LOC_TRANSFER'
and EmployeeTransfers.CreatedBy collate database_default = empcode collate database_default) is not null,
iif(Appr_1_Stat is null ,1,Appr_2_Stat),
iif((SELECT top 1 1 as result FROM Approval_Matrix WHERE '${empcode}'
IN (approver3_A, approver3_B) and module_code = 'EMP_LOC_TRANSFER'
and EmployeeTransfers.CreatedBy collate database_default = empcode collate database_default) is not null,
iif(Appr_2_Stat is null ,1,Appr_3_Stat),
1)
)
),
1) as status_appr,
iif(fin_appr is null,
iif(Appr_1_Stat is null ,1,
iif(Appr_2_Stat is null , 2,
iif(Appr_3_Stat is null,3,3))),
4) as stat,
(SELECT CONCAT(EMPFIRSTNAME,' ', EMPLASTNAME) FROM EMPLOYEEMASTER
WHERE EMPLOYEEMASTER.EMPCODE = EmployeeTransfers.EMPCODE) AS EMPLOYEENAME,
(SELECT CONCAT(EMPCODE, '-', EMPFIRSTNAME,' ', EMPLASTNAME) FROM EMPLOYEEMASTER
WHERE EMPLOYEEMASTER.EMPCODE = EmployeeTransfers.CreatedBy) AS REQYESTEDEMPNAME,
CAST(CreatedAt AS DATE) AS REQUESTDATE,
*
from EmployeeTransfers
where cast(CreatedAt as date) BETWEEN '${DateFrom}' AND '${DateTo}'
and CreatedBy in (
select empcode from approval_matrix
where '${empcode}' IN (approver1_A, approver1_B, approver2_A, approver2_B, approver3_A, approver3_B)
)
) as outer_data
where (status_khud_ka is not null and status_appr is not null)
or (status_khud_ka is null and status_appr is null)
order by status_appr
`;
    console.log(query, "queryquery");
    const result = await sequelize.query(query);
    res.status(200).send({
      Status: true,
      Message: "Success",
      Query: "",
      Result: result[0],
    });
  } catch (e) {
    console.error(e);
    res.status(500).send({
      Status: false,
      Message: e.message
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.getApproverList = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const empcode = req.body.empcode || req.query.empcode || req.body.CreatedBy || req.body.Emp_Code || req.body.EMPCODE || null;
    const module_code = req.body.module_code || req.query.module_code || 'EMP_LOC_TRANSFER';

    let whereClause = `WHERE module_code = :module_code`;
    const replacements = { module_code };

    if (empcode) {
      whereClause += ` AND empcode = :empcode`;
      replacements.empcode = empcode;
    }

    const query = `
      SELECT DISTINCT 
        appr.level AS level,
        appr.level AS Level,
        appr.level AS level_name,
        appr.level_num,
        'Approver' AS role,
        em.EMPCODE,
        em.EMPCODE AS empcode,
        CONCAT(em.EMPFIRSTNAME, ' ', em.EMPLASTNAME) AS EMPNAME,
        CONCAT(em.EMPFIRSTNAME, ' ', em.EMPLASTNAME) AS empname,
        CONCAT(em.EMPFIRSTNAME, ' ', em.EMPLASTNAME) AS name,
        CONCAT(em.EMPCODE, ' - ', em.EMPFIRSTNAME, ' ', em.EMPLASTNAME) AS EMPLABEL,
        CONCAT(em.EMPCODE, ' - ', em.EMPFIRSTNAME, ' ', em.EMPLASTNAME) AS label,
        em.EMPCODE AS value
      FROM (
        SELECT 
          'L1' AS level,
          1 AS level_num,
          CASE 
            WHEN approver1_A IS NOT NULL AND LTRIM(RTRIM(approver1_A)) <> '' THEN LTRIM(RTRIM(approver1_A)) 
            ELSE LTRIM(RTRIM(approver1_B)) 
          END AS approver_code 
        FROM Approval_Matrix ${whereClause}
        UNION ALL
        SELECT 
          'L2' AS level,
          2 AS level_num,
          CASE 
            WHEN approver2_A IS NOT NULL AND LTRIM(RTRIM(approver2_A)) <> '' THEN LTRIM(RTRIM(approver2_A)) 
            ELSE LTRIM(RTRIM(approver2_B)) 
          END AS approver_code 
        FROM Approval_Matrix ${whereClause}
        UNION ALL
        SELECT 
          'L3' AS level,
          3 AS level_num,
          CASE 
            WHEN approver3_A IS NOT NULL AND LTRIM(RTRIM(approver3_A)) <> '' THEN LTRIM(RTRIM(approver3_A)) 
            ELSE LTRIM(RTRIM(approver3_B)) 
          END AS approver_code 
        FROM Approval_Matrix ${whereClause}
      ) appr
      JOIN EMPLOYEEMASTER em ON em.EMPCODE = appr.approver_code
      WHERE appr.approver_code IS NOT NULL 
        AND LTRIM(RTRIM(appr.approver_code)) <> ''
        AND ISNULL(em.Export_Type, 0) < 3
      ORDER BY appr.level_num ASC;
    `;

    const [result] = await sequelize.query(query, { replacements });

    return res.status(200).send({
      Status: true,
      status: true,
      success: true,
      Message: "Success",
      Result: result,
      result: result,
    });
  } catch (e) {
    console.error(e);
    return res.status(500).send({
      Status: false,
      Message: e.message,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.GetEmployeeSave = async function (req, res) {
  let sequelize;

  try {
    sequelize = await dbname(req, req.headers.compcode);

    const {
      EmpCode: empCode,
      CurrtBranch,
      CreatedBy,
      loginEMPCODE,
      TransferTo,
      Reason
    } = req.body.Formdata;
    // Validate Login Employee Code
    if (!loginEMPCODE) {
      return res.status(400).send({
        success: false,
        message: "Login Employee Code not found.",
      });
    }

    // Check Approval Matrix
    const [approverData] = await sequelize.query(`
      SELECT TOP 1 *
      FROM Approval_Matrix
      WHERE EMPCODE = '${loginEMPCODE}'
        AND module_code = 'EMP_LOC_TRANSFER'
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

    // ===========================
    // AUTO APPROVAL
    // ===========================
    if (isAutoApproved) {

      await sequelize.query(`
        UPDATE employeemaster
        SET location='${TransferTo}'
        WHERE empcode='${empCode}'
      `);

      await sequelize.query(`
        INSERT INTO EmployeeTransfers
        (
          EmpCode,
          CurrtBranch,
          TransferTo,
          CreatedBy,
          Reason,
          APPR_3_CODE,
          APPR_3_STAT,
          APPR_3_DATE,
          APPR_3_REM,
          FIN_APPR
        )
        VALUES
        (
          '${empCode}',
          '${CurrtBranch}',
          '${TransferTo}',
          '${loginEMPCODE}',
          '${loginEMPCODE}',
          '${Reason || ''}',
           1,
          GETDATE(),
          'AUTO APPROVE',
          1
        )
      `);

      return res.status(200).send({
        success: true,
        AutoApproved: true,
        message: "No approver mapped. Employee location transferred successfully.",
      });
    }

    // ===========================
    // SEND FOR APPROVAL
    // ===========================
    await sequelize.query(`
      INSERT INTO EmployeeTransfers
      (
        EmpCode,
        CurrtBranch,
        TransferTo,
        CreatedBy,
        Reason
      )
      VALUES
      (
        '${empCode}',
        '${CurrtBranch}',
        '${TransferTo}',
        '${loginEMPCODE}',
        '${Reason || ''}'
      )
    `);

    return res.status(200).send({
      success: true,
      AutoApproved: false,
      message: "Location transfer request has been sent for approval.",
    });

  } catch (error) {
    console.error(error);

    return res.status(500).send({
      success: false,
      message: "Something went wrong.",
      error: error.message,
    });

  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.GetEmployeeLocation = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const empCode = req.body.empCode;
    console.log(empCode, "req.body.empCode");
    const result =
      await sequelize.query(`select Misc_Code as value ,    Misc_Name as label from Misc_Mst where Misc_Type=85 and misc_code not in (SELECT
LOCATION
FROM
employeeMaster
WHERE
empcode = '${empCode}')`);
    const result2 =
      await sequelize.query(`select Misc_Code as value ,    Misc_Name as label from Misc_Mst where Misc_Type=85 and misc_code in (SELECT
LOCATION
FROM
employeeMaster
WHERE
empcode = '${empCode}')`);
    const result1 = await sequelize.query(`SELECT
LOCATION,
EMPFIRSTNAME + ' ' + EMPLASTNAME AS FullName ,EMPLOYEEDESIGNATION,DIVISION,CAST (LASTWOR_DATE as date) as LASTWOR_DATE
FROM
employeeMaster
WHERE
empcode = '${empCode}'`);
    const result3 = await sequelize.query(`select
(select top 1 EMPFIRSTNAME + ' ' + EMPLASTNAME AS FullName from EMPLOYEEMASTER em where em.empcode = et.EmpCode) as Emp_Name,
(select top 1 Misc_Name from Misc_Mst where Misc_Type = 85 and misc_code = CurrtBranch) as CurrtBranch_name,
(select top 1 Misc_Name from Misc_Mst where Misc_Type = 85 and misc_code = TransferTo) as TransferTo_name, CAST(CreatedAt AS DATE) AS NewCreatedAt
from EmployeeTransfers et where et.EmpCode = '${empCode}'`);
    const result4 = await sequelize.query(`select
  et.UTD,
  et.EmpCode,
  (select top 1 EMPFIRSTNAME + ' ' + EMPLASTNAME AS FullName from EMPLOYEEMASTER em where em.empcode = et.EmpCode) as Emp_Name,
  et.Laft_Date,
  et.Reason,
  et.CreatedAt
from EmployeeSeparation et 
where et.EmpCode = '${empCode}'`);
    res.status(200).send({
      success: true,
      result: result[0],
      result1: result1[0][0],
      result2: result2[0],
      result3: result3[0],
      result4: result4[0],
    });
  } catch (error) {
    console.log(error);
    return res
      .status(404)
      .send({ success: false, message: "No Assets Assigned", error });
  } finally {
    await sequelize.close();
  }
};

exports.SeparationSave = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const empCode = req.body.Formdata.EmpCode;
    const Laft_Date = req.body.Formdata.Laft_Date;
    const CreatedBy = req.body.Formdata.CreatedBy;
    const Reason = req.body.Formdata.Reason && req.body.Formdata.Reason.trim() ? `'${req.body.Formdata.Reason}'` : 'NULL';
    await sequelize.query(
      `update employeemaster set LASTWOR_DATE='${Laft_Date}',CREATED_BY='${CreatedBy}' where empCode='${empCode}' `
    );
    await sequelize.query(`insert into EmployeeSeparation (EmpCode, Laft_Date, CreatedBy, Reason) values
('${empCode}','${Laft_Date}','${CreatedBy}', ${Reason}) `);
    res.status(200).send({ success: true });
  } catch (error) {
    console.log(error);
    return res
      .status(404)
      .send({ success: false, message: "No Assets Assigned", error });
  } finally {
    await sequelize.close();
  }
};

exports.excelimportSep = async function (req, res, next) {
  const sequelize = await dbname(req, req.headers.compcode);
  const t = await sequelize.transaction();
  const CreatedBy = req.body.user;
  try {
    if (!req.files) {
      return res.status(400).json({ Message: "No file uploaded." });
    }
    console.log(req.files);
    const excelFile = req.files[0];
    const workbook = xlsx.read(excelFile.buffer, {
      type: "buffer",
      cellDates: true,
    });
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const data = xlsx.utils.sheet_to_json(sheet);
    if (!data?.length) {
      await sequelize.close();
      return res
        .status(500)
        .send({ Message: "No data found in Excel or may be Invalid format" });
    }
    function adjustToIST(dateStr) {
      const date = new Date(dateStr);
      date.setHours(date.getHours() + 5);
      date.setMinutes(date.getMinutes() + 31);
      const ISTDateStr = date.toISOString();
      return ISTDateStr.slice(0, 10);
    }
    // Process each row in the Excel sheet
    for (const row of data) {
      const empCode = row.EMPCODE.toString();
      const lastWorkDate = adjustToIST(row.LASTWOR_DATE);
      if (!empCode || !lastWorkDate) {
        console.log(
          `Missing data for EmpCode or LASTWOR_DATE in row: ${JSON.stringify(
            row
          )}`
        );
      }
      // Update database
      await sequelize.query(
        `UPDATE employeemaster
SET LASTWOR_DATE = :lastWorkDate
WHERE empCode = :empCode`,
        {
          replacements: { empCode, lastWorkDate },
          transaction: t,
        }
      );
      await sequelize.query(`insert into EmployeeSeparation (EmpCode, Laft_Date,CreatedBy) values
('${empCode}','${lastWorkDate}','${CreatedBy}') `);
    }
    // Commit transaction
    await t.commit();
    // Respond with success
    res.status(200).json({ Message: "Excel data imported successfully." });
  } catch (error) {
    await t.rollback();
    console.error("Error during Excel import:", error.message);
    res.status(500).json({
      Message: "An error occurred during file import.",
      Error: error.message,
    });
  } finally {
    if (req.file && req.file.path) {
      fs.unlinkSync(req.file.path);
    }
    await sequelize.close();
  }
};

function getModuleNameSimple() {
  const err = new Error();
  const stack = err.stack.split("\n");
  const routeLines = stack.filter(line => line.includes("\\routes\\") || line.includes("/routes/"));
  if (!routeLines.length) return "Unknown";

  const routeLine = routeLines[routeLines.length - 1];
  const parts = routeLine.split(/routes[\\/]/);
  if (parts.length < 2) return "Unknown";

  return parts[1].split(":")[0].replace(".js", "");
}

async function SendWhatsAppMessgae(
  DLR_ID,
  number1,
  template,
  parameter,
  flag = "CHECK",
  tokenex,
  ImageId = null,
) {
  try {
    // return []
    const sequelize = await dbname('', DLR_ID);
    const [compKeyData] = await sequelize.query(`SELECT WHATSAPP_DEALER_CODE FROM COMP_KEYDATA`);

    if (compKeyData && compKeyData.length > 0 && compKeyData[0].WHATSAPP_DEALER_CODE == 1) {
      console.log("Blocked: WHATSAPP_DEALER_CODE is 1");
      return {
        Status: false,
        Message: "WhatsApp blocked by WHATSAPP_DEALER_CODE"
      };
    }

    //Get Module Name
    const moduleName = getModuleNameSimple();
    console.log("Detected Module Name:", moduleName);

    if (moduleName) {
      const [moduleRights] = await sequelize.query(`SELECT DISTINCT Module_Code, Flag FROM WhatsappRights WHERE LOWER(Module_Name) = LOWER('${moduleName}')`);

      if (moduleRights.length > 0) {
        console.log(`Blocked by WhatsappRights for module: ${moduleName}`);
        return {
          Status: false,
          Message: `WhatsApp blocked — module '${moduleName}' exists in WhatsappRights`
        };
      }
    }
  } catch (error) {
    console.log("Error checking WhatsApp rules:", error);
    return {
      Status: false,
      Message: "Error while checking WhatsApp permissions"
    };
  }

  const numbersArray = Array.isArray(number1) ? number1 : [number1];
  let results = [];

  for (let oneNumber of numbersArray) {
    let res;
    if (flag == "DONTCHECK") {
      res = await SendWhatsAppMessgae_Direct(DLR_ID, oneNumber, template, parameter, tokenex, ImageId);
    } else {
      res = await SendWhatsAppMessgae_CheckLogic(DLR_ID, oneNumber, template, parameter, tokenex, ImageId)
    }
    results.push({
      number: oneNumber,
      status: res ? "SENT" : "FAILED",
    });
  }

  return results;
}
exports.sendOtp = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  const empcode = req.body.empcode;
  const Laft_Date = req.body.Formdata.Laft_Date;
  const CreatedBy = req.body.Formdata.CreatedBy;
  try {
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const companyQuery = `SELECT comp_name FROM comp_mst`;
    const company = await sequelize.query(companyQuery);
    // Query to get the mobile number
    const mobileQuery = `SELECT misc_dtl1
FROM Misc_Mst
WHERE misc_type = 85
AND Misc_Code = (
SELECT TOP 1 location
FROM EMPLOYEEMASTER
WHERE empcode = '${empcode}'
)
AND export_type < 3`;
    const result = await sequelize.query(mobileQuery);
    if (!result[0]?.[0]?.misc_dtl1) {
      throw new Error("Mobile number not found for the given employee code.");
    }
    const mobileNumber = result[0][0].misc_dtl1;
    function adjustToIST(dateStr) {
      const date = new Date(dateStr);
      date.setHours(date.getHours() + 5);
      date.setMinutes(date.getMinutes() + 30);
      const day = String(date.getDate()).padStart(2, "0");
      const month = String(date.getMonth() + 1).padStart(2, "0");
      const year = date.getFullYear();
      return `${day}-${month}-${year}`;
    }
    // Send WhatsApp message
    const messageResponse = await SendWhatsAppMessgae(
      req.headers.compcode,
      mobileNumber.toString(),
      "last_work_date",
      [
        { type: "text", text: otp },
        { type: "text", text: CreatedBy },
        { type: "text", text: empcode },
        { type: "text", text: adjustToIST(Laft_Date) },
        { type: "text", text: company[0][0].comp_name },
      ]
    );
    res.status(200).send({
      Status: true,
      Message: "OTP generated successfully",
      Otp: otp,
    });
  } catch (err) {
    console.error("Error in sendOtp:", err);
    res.status(500).send({
      Status: false,
      Message: "Error occurred while generating OTP",
      Error: err.message,
    });
  } finally {
    await sequelize.close();
  }
};

exports.findMasters = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const MiscMst = _MiscMst(sequelize, DataTypes);
    const EmpMst = _Employeemaster(sequelize, DataTypes);
    const Sal_Region = await MiscMst.findAll({
      attributes: [
        ["misc_code", "value"],
        ["misc_name", "label"],
      ],
      where: {
        misc_type: 91,
        Export_Type: { [Op.lt]: 3 }
      },
    });

    const SECTION = await MiscMst.findAll({
      attributes: [
        ["misc_code", "value"],
        ["misc_name", "label"],
      ],
      where: {
        misc_type: 81,
        Export_Type: { [Op.lt]: 3 }
      },
    });

    const DIVISION = await MiscMst.findAll({
      attributes: [
        ["misc_code", "value"],
        ["misc_name", "label"],
      ],
      where: {
        misc_type: 68,
        Export_Type: { [Op.lt]: 3 }
      },
    });

    const LOCATION = await MiscMst.findAll({
      attributes: [
        ["misc_code", "value"],
        ["misc_name", "label"],
      ],
      where: {
        misc_type: 85,
        Export_Type: { [Op.lt]: 3 }
      },
    });

    const EMP_SHIFT = await MiscMst.findAll({
      attributes: [
        ["misc_code", "value"],
        [
          sequelize.literal(
            `misc_name COLLATE SQL_Latin1_General_CP1_CI_AS + ' - ' +
             misc_add1 COLLATE SQL_Latin1_General_CP1_CI_AS + ' - ' +
             misc_add2 COLLATE SQL_Latin1_General_CP1_CI_AS`
          ),
          "label",
        ],
      ],
      where: {
        misc_type: 90,
        Export_Type: { [Op.lt]: 3 }
      },
    });
    // const EMPLOYEEDESIGNATION = await EmpMst.findAll({
    //   attributes: [
    //     [
    //       Sequelize.fn("DISTINCT", Sequelize.col("EMPLOYEEDESIGNATION")),
    //       "value",
    //     ],
    //     [Sequelize.col("EMPLOYEEDESIGNATION"), "label"],
    //   ],
    //   where: {
    //     EMPLOYEEDESIGNATION: {
    //       [Sequelize.Op.ne]: "", // not equal to empty string
    //       [Sequelize.Op.not]: null, // not null
    //     },
    //   },
    //   raw: true,
    // });

    const empDesignations = await EmpMst.findAll({
      attributes: [
        [
          Sequelize.fn("DISTINCT", Sequelize.col("EMPLOYEEDESIGNATION")),
          "value",
        ],
        [Sequelize.col("EMPLOYEEDESIGNATION"), "label"],
      ],
      where: {
        EMPLOYEEDESIGNATION: {
          [Sequelize.Op.ne]: "", // not equal to empty string
          [Sequelize.Op.not]: null, // not null
        },
      },
      raw: true,
    });


    const miscDesignations = await MiscMst.findAll({
      attributes: [
        [Sequelize.fn("DISTINCT", Sequelize.col("Misc_Name")), "value"],
        ["Misc_Name", "label"],
      ],
      where: {
        misc_type: 95,
        Export_Type: { [Op.lt]: 3 },
        Misc_Name: {
          [Op.ne]: "",
          [Op.not]: null,
        },
      },
      raw: true,
    });


    let EMPLOYEEDESIGNATION = [...empDesignations, ...miscDesignations];

    // Remove duplicate values (based on "value")
    EMPLOYEEDESIGNATION = EMPLOYEEDESIGNATION.filter(
      (item, index, self) =>
        index === self.findIndex((t) => t.value === item.value)
    );

    const ASSETS = await MiscMst.findAll({
      attributes: [
        ["Misc_Code", "value"],
        ["Misc_Name", "label"],
      ],
      where: {
        misc_type: 602,
        Export_Type: { [Op.lt]: 3 }
      },
    });

    const CITY = await MiscMst.findAll({
      attributes: [
        [Sequelize.cast(Sequelize.col("misc_code"), "VARCHAR"), "value"],
        ["misc_name", "label"],
      ],
      where: {
        misc_type: 1,
        Export_Type: { [Op.lt]: 3 }
      },
    });

    const BANKDATA = await MiscMst.findAll({
      attributes: [
        ["Misc_Name", "value"],
        ["Misc_Name", "label"],
        ["misc_type", "misc_type"],
      ],
      where: {
        misc_type: {
          [Op.in]: [8, 59],
        },
        [Op.and]: [
          where(fn("ISNULL", col("export_type"), 0), {
            [Op.lt]: 3,
          }),
          {
            Misc_Name: {
              [Op.and]: [
                { [Op.ne]: "" },
                { [Op.not]: null },
              ],
            },
          },
        ],
      },
      order: [
        ["misc_type", "ASC"], // 8 pehle, 59 baad me
        ["Misc_Name", "ASC"],
      ],
      raw: true,
    });

    const BANK = Object.values(
      BANKDATA.reduce((acc, item) => {
        if (!acc[item.value]) {
          acc[item.value] = {
            value: item.value,
            label: item.label,
          };
        }

        return acc;
      }, {})
    );


    const STATE = await MiscMst.findAll({
      attributes: [
        [Sequelize.cast(Sequelize.col("misc_code"), "VARCHAR"), "value"], // Cast misc_code to INTEGER
        ["misc_name", "label"],
      ],
      where: {
        misc_type: 3,
        Export_Type: { [Op.lt]: 3 }
      },
    });
    const CLUSTERS = await sequelize.query(
      `select cast(misc_Code as varchar) as value , misc_name as label,Misc_Type from misc_mst where export_type < 3 and misc_type in (625,626,627,628)`
    );

    const PFPERC = await MiscMst.findAll({
      attributes: [
        ["Misc_Name", "value"],
        ["Misc_Name", "label"],
      ],
      where: {
        misc_type: 654,
        [Op.and]: [
          where(fn("ISNULL", col("export_type"), 0), { [Op.lt]: 3 }) // ✅ handles null + less than 3
        ],
      },
    });

    const Marital_Status = await MiscMst.findAll({
      attributes: [
        [Sequelize.cast(Sequelize.col("misc_code"), "VARCHAR"), "value"], // Cast misc_code to INTEGER
        ["misc_name", "label"],
      ],
      where: {
        misc_type: 657,
        Export_Type: { [Op.lt]: 3 }
      },
    });

    const CLUSTER1 = await MiscMst.findAll({
      attributes: [
        [Sequelize.cast(Sequelize.col("misc_code"), "VARCHAR"), "value"],
        ["misc_name", "label"],
      ],
      where: {
        misc_type: 626,
        Export_Type: { [Op.lt]: 3 }
      }
    });
    const CHANNEL1 = await MiscMst.findAll({
      attributes: [
        [Sequelize.cast(Sequelize.col("misc_code"), "VARCHAR"), "value"],
        ["misc_name", "label"],
      ],
      where: {
        misc_type: 627,
        Export_Type: { [Op.lt]: 3 }
      }
    });

    const District = await MiscMst.findAll({
      attributes: [
        [Sequelize.cast(Sequelize.col("misc_code"), "VARCHAR"), "value"],
        ["misc_name", "label"],
      ],
      where: {
        misc_type: 2,
        Export_Type: { [Op.lt]: 3 }
      },
    });

    const EmpPunchType = await MiscMst.findAll({
      attributes: [
        [Sequelize.cast(Sequelize.col("Misc_Abbr"), "VARCHAR"), "value"],
        ["misc_name", "label"],
      ],
      where: {
        misc_type: 662,
        Export_Type: { [Op.lt]: 3 }
      },
    });

    const GETLEAVETYPE = `
    select cast(misc_Code as varchar) as value , misc_name as label
    from misc_mst
    where misc_type = 92 and Assessable_Column in (1 , 2 ,3 ,4)
  `;
    const [LEAVETYPE] = await sequelize.query(GETLEAVETYPE);

    const [Notice_Period] = await sequelize.query(
      `select misc_name as value , misc_name as label from misc_mst where ISNULL(EXPORT_TYPE, 0) < 3 and misc_type = 666`
    );

    const [Sepration_Mode] = await sequelize.query(
      `select misc_name as value , misc_name as label from misc_mst where ISNULL(EXPORT_TYPE, 0) < 3 and misc_type = 667`
    );

    const [Exit_Interview] = await sequelize.query(
      `select misc_name as value , misc_name as label from misc_mst where ISNULL(EXPORT_TYPE, 0) < 3 and misc_type = 668`
    );

    const [Resigned_Status] = await sequelize.query(
      `select misc_name as value , misc_name as label from misc_mst where ISNULL(EXPORT_TYPE, 0) < 3 and misc_type = 669`
    );

    const [Sepration_Cat] = await sequelize.query(
      `select misc_name as value , misc_name as label from misc_mst where ISNULL(EXPORT_TYPE, 0) < 3 and misc_type = 670`
    );

    const [GradeMstData] = await sequelize.query(
      `select misc_name as value , misc_name as label from misc_mst where ISNULL(EXPORT_TYPE, 0) < 3 and misc_type = 672`
    );

    let data = {
      Sal_Region,
      SECTION,
      DIVISION,
      LOCATION,
      EMP_SHIFT,
      EMPLOYEEDESIGNATION,
      ASSETS,
      CITY,
      STATE,
      CLUSTERS,
      BANK,
      PFPERC,
      Marital_Status,
      CLUSTER1,
      CHANNEL1,
      District,
      EmpPunchType,
      LEAVETYPE,
      Notice_Period,
      Sepration_Mode,
      Exit_Interview,
      Resigned_Status,
      Sepration_Cat,
      GradeMstData
    };
    res.status(200).send({ success: true, data: data });
  } catch (err) {
  } finally {
    await sequelize.close();
  }
};

exports.findAll = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const branch = req.body.branch; // e.g. could be 2, or [2,3], etc.
    console.log(req.body, "branchbranchbranch");

    let branchCondition = "";

    // ✅ If branch is provided and not empty, add condition
    if (branch) {
      const locationQuery = `
      select Misc_Code from Misc_Mst where Misc_Type  = 85 and Misc_HOD in (${branch})`;
      console.log(locationQuery, "locationQuery");
      const [results] = await sequelize.query(locationQuery);

      const miscCodes = results.map((row) => row.Misc_Code).join(",");

      branchCondition = ` AND LOCATION IN (${miscCodes})`;
    }

    // Build your main query dynamically
    const query = `
      SELECT
        [EMPCODE] AS [value],
        CONCAT(EMPCODE, ' ', EMPFIRSTNAME, ' ', EMPLASTNAME) AS [label]
      FROM [dbo].[EMPLOYEEMASTER] AS [Employeemaster]
      WHERE export_type < 3
        AND LASTWOR_DATE IS NULL
        ${branchCondition}
    `;

    console.log(query, "final query >>>>");

    const data = await sequelize.query(query);

    const Location = await sequelize.query(`
      SELECT
        CAST(Misc_Code AS VARCHAR) AS value,
        Misc_Name AS label  
      FROM Misc_Mst
      WHERE misc_type = 85
        AND export_type < 3;
    `);

    if (!data) {
      return res.status(500).send({ success: false, message: "No data found" });
    }

    return res.status(200).send({
      success: true,
      data: data[0],
      Location: Location[0],
    });
  } catch (e) {
    console.log(e);
    res.status(500).send({ success: false, message: e.message });
  } finally {
    await sequelize.close();
  }
};

exports.downloadSeparationSample = async function (req, res) {
  try {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Separation_Sample");

    // Headers set karein aur proper width / space provide karein
    worksheet.columns = [
      { header: "EMPCODE", key: "EMPCODE", width: 20 },
      { header: "LASTWOR_DATE", key: "LASTWOR_DATE", width: 22 },
    ];

    // Header styling: dark green color, bold white text, aur centered alignment
    const headerRow = worksheet.getRow(1);
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF006400" }, // Dark Green
      };
      cell.alignment = { vertical: "middle", horizontal: "center" };
    });
    headerRow.height = 24;

    // Sample data rows add karein
    worksheet.addRow({
      EMPCODE: "EMP001",
      LASTWOR_DATE: "2026-10-31",
    });
    worksheet.addRow({
      EMPCODE: "EMP002",
      LASTWOR_DATE: "2026-11-15",
    });

    // Response headers set karein file download ke liye
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      "attachment; filename=Separation_Sample.xlsx"
    );

    // Excel buffer generate karke send karein
    const excelBuffer = await workbook.xlsx.writeBuffer();
    return res.status(200).send(excelBuffer);
  } catch (error) {
    console.error("Error generating sample excel:", error.message);
    return res.status(500).json({
      Message: "Failed to download sample file.",
      Error: error.message,
    });
  }
};

exports.getMispunchInOutDocument = async function (req, res) {

  const sequelize = await dbname(req, req.headers.compcode);
  const { emp_code, date_from, date_to } = req.body;

  try {
    let whereConditions = [];
    let parameters = {};

    // ✅ Mandatory condition
    whereConditions.push(`columndoc_type = :doc_type`);
    parameters.doc_type = "Misspunch";

    // ✅ Employee code validation
    if (!emp_code || emp_code.trim() === "") {
      return res.status(400).send({
        Status: "false",
        Message: "Employee Code is required! Please select an employee.",
        Result: null,
      });
    }

    // ✅ Safe parameter binding
    whereConditions.push(`EMP_CODE = :emp_code`);
    parameters.emp_code = emp_code;

    // ✅ Date filters
    if (date_from && date_from !== "") {
      whereConditions.push(`CAST(dateOffice AS DATE) >= :date_from`);
      parameters.date_from = date_from;
    }

    if (date_to && date_to !== "") {
      whereConditions.push(`CAST(dateOffice AS DATE) <= :date_to`);
      parameters.date_to = date_to;
    }

    // ✅ Final WHERE clause
    const whereClause =
      whereConditions.length > 0
        ? `WHERE ${whereConditions.join(" AND ")}`
        : "";

    // ✅ Query
    const query = `
      SELECT
        misspunch_inout,
        DOC_PATH,
        EMP_CODE,
        DOC_NAME,
        columndoc_type,
        dateOffice,
        Created_Date,
        Utd,
        Seq_No,
        refindex,
        export_type
      FROM EMP_DOCS
      ${whereClause}
      ORDER BY
        Utd DESC,
        dateOffice DESC,
        Created_Date DESC
    `;


    // ✅ Execute query safely
    const [results] = await sequelize.query(query, {
      replacements: parameters,
    });

    // ✅ Separate IN & OUT images
    const inImages = results.filter(
      (row) => Number(row.misspunch_inout) === 1
    );

    const outImages = results.filter(
      (row) => Number(row.misspunch_inout) === 2
    );

    // ✅ Success response
    return res.send({
      Status: "true",
      Message: "Success",
      Result: {
        all: results,
        in: inImages,
        out: outImages,
        totalCount: results.length,
        inCount: inImages.length,
        outCount: outImages.length,
      },
    });

  } catch (err) {
    console.error("getMispunchInOutDocument Error =>", err);

    return res.status(500).send({
      Status: "false",
      Message: "Error occurred while fetching documents.",
      Error: err.message,
    });

  } finally {
    // ✅ Close DB connection safely
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.getEmployeeIdCard = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);

  try {
    const { empcode } = req.query;

    const [result] = await sequelize.query(`
      SELECT
    EM.EMPCODE,
    LTRIM(RTRIM(EM.EMPFIRSTNAME + ' ' + ISNULL(EM.EMPLASTNAME,''))) AS EMPLOYEENAME,
    EM.EMPLOYEEDESIGNATION,
    EM.MOBILENO,
    EM.EMERGENCYNO,
    EM.CURRENTADDRESS1,
    EM.CORPORATEMAILID,
    EM.BLOODGROUP,
    CAST(EM.DOB AS DATE) AS DOB,
    CAST(EM.CURRENTJOINDATE AS DATE) AS DOJ,

    M85.Misc_Name AS LOCATION,
    M68.Misc_Name AS DEPARTMENT,

    GM.Godw_Name,
    GM.Godw_Add1,
    GM.Godw_Add2,
    GM.Godw_Add3,
    GM.Mob_No,
    GM.GST_No,
    GM.PAN_No,
    CK.Comp_Logo,      -- if your company logo is stored here
    CM.Comp_Name,      -- if your company logo is stored here

    ED.DOC_PATH

FROM EMPLOYEEMASTER EM

OUTER APPLY (
    SELECT TOP 1 Misc_Name
    FROM Misc_Mst
    WHERE Misc_Type = 85
      AND Misc_Code = EM.LOCATION
) M85

OUTER APPLY (
    SELECT TOP 1 Misc_Name
    FROM Misc_Mst
    WHERE Misc_Type = 68
      AND Misc_Code = EM.DIVISION
) M68

OUTER APPLY (
    SELECT TOP 1 DOC_PATH
    FROM EMP_DOCS
    WHERE EMP_CODE = EM.EMPCODE
      AND columndoc_type = 'EMPLOYEE'
       AND Seq_No = 1
    ORDER BY Seq_No
) ED

LEFT JOIN Godown_Mst GM
    ON GM.Godw_Code = EM.LOCATION
   AND (GM.Export_Type < 3 OR GM.Export_Type = 50)

LEFT JOIN COMP_KEYDATA CK
    ON CK.Comp_Code = GM.Comp_Code

LEFT JOIN comp_mst CM
    ON CM.Comp_Code = GM.Comp_Code
WHERE EM.EMPCODE='${empcode}'
    `);

    if (!result.length) {
      return res.status(404).json({
        status: false,
        message: "Employee not found",
      });
    }

    const employee = result[0];

    const BASE_URL =
      process.env.DOC_BASE_URL ||
      process.env.NEXT_PUBLIC_imagepath ||
      "https://erp.autovyn.com/backend/fetch?filePath=";

    employee.photo = employee.DOC_PATH
      ? `${BASE_URL}${encodeURIComponent(
        employee.DOC_PATH.replace(/\\/g, "/")
      )}`
      : "/profile.png";

    employee.companyLogo = employee.Comp_Logo
      ? `${BASE_URL}${encodeURIComponent(
        employee.Comp_Logo.replace(/\\/g, "/")
      )}`
      : "/logo.png";

    return res.json({
      status: true,
      data: employee,
    });

  } catch (err) {
    console.log(err);

    return res.status(500).json({
      status: false,
      message: err.message,
    });

  } finally {
    await sequelize.close();
  }
};

//TOLD BY PULKIT SIR TO CHANGE THIS QUERY
exports.findallemp = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);

  try {
    const branch = req.body.branch;
    let locationFilter = branch; // Default = branch

    if (branch) {
      const locationQuery = `
        SELECT Misc_Code
        FROM Misc_Mst
        WHERE Misc_Type = 85
        AND Misc_Code IN (${branch})
      `;

      const [results] = await sequelize.query(locationQuery);

      if (results.length > 0) {
        locationFilter = results
          .map((row) => row.Misc_Code)
          .filter(Boolean)
          .join(",");
      }
    }

    const query = `
      SELECT
        EMPCODE AS value,
        CONCAT(
          EMPCODE,' ',
          EMPFIRSTNAME,' ',
          ISNULL(EMPLASTNAME,'')
        ) AS label
      FROM EMPLOYEEMASTER
      WHERE export_type < 3
        AND LOCATION IN (${locationFilter})
        AND LASTWOR_DATE IS NULL
    `;

    console.log(query, "Employee Query");

    const [data] = await sequelize.query(query);

    return res.status(200).send({
      success: true,
      data,
    });
  } catch (e) {
    console.log(e);
    return res.status(500).send({
      success: false,
      message: e.message,
    });
  } finally {
    await sequelize.close();
  }
};

exports.importasset = async function (req, res, next) {
  const sequelize = await dbname(req, req.headers.compcode);
  const t = await sequelize.transaction();

  try {
    const Insu_Data = _AssetIssue(sequelize, DataTypes);
    const excelFile = req.files["excel"][0]; // Accessing the uploaded file

    if (!excelFile) {
      await sequelize.close();
      return res.status(400).send({ Message: "No file uploaded" });
    }

    const user = req.body.user;
    const branch = req.body.branch;

    const workbook = xlsx.read(excelFile.buffer, {
      type: "buffer",
      cellDates: true,
    });

    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const sheetHeaders = xlsx.utils.sheet_to_json(sheet, { header: 1 })[0];
    const expectedHeaders = [
      "Emp.Code",
      "Asset Category",
      "IT Category",
      "SERIAL NO",
      "ASSET CODE",
      "ASSET NAME",
      "ASSET TYPE",
      "ISSUE DATE",
      "RETURN DATE",
      "LOST DATE",
      "REMARK",
      "UPLOAD IMAGE",
    ];

    const isHeadersMatch =
      sheetHeaders.length === expectedHeaders.length &&
      sheetHeaders.every((header, index) => header === expectedHeaders[index]);

    if (!isHeadersMatch) {
      await sequelize.close();
      return res.status(400).send({
        Message:
          "Invalid Excel format! Please upload the file with the correct template.",
      });
    }

    const transformedData = xlsx.utils.sheet_to_json(sheet, { defval: "" });

    if (!transformedData.length) {
      await sequelize.close();
      return res
        .status(500)
        .send({ Message: "No data found in Excel or may be Invalid format" });
    }

    const renameKeys = (obj) => {
      const keyMap = {
        "Emp.Code": "Emp_Code",
        "Asset Category": "Asset_category",
        "IT Category": "It_category",
        "SERIAL NO": "Asset_Serial_no",
        "ASSET CODE": "Aset_Code",
        "ASSET NAME": "Aset_Name",
        "ASSET TYPE": "Asset_Type",
        "ISSUE DATE": "Issue_Date",
        "RETURN DATE": "Revoke_Date",
        "LOST DATE": "Lost_Date",
        REMARK: "Revoke_Rem",
        "UPLOAD IMAGE": "uploaded_document",
      };

      return Object.keys(obj).reduce((acc, key) => {
        const newKey = keyMap[key] || key; // Use the new key if found, otherwise keep the original key

        // Handle Policy_No as string without single quotes
        if (newKey === "Policy_No") {
          acc[newKey] = String(obj[key]).replace(/'/g, "");
        }
        // Handle Sales_Date with safe parsing
        else if (["Issue_Date", "Revoke_Date", "Lost_Date"].includes(newKey)) {
          const parsed =
            obj[key] instanceof Date
              ? adjustToIST(obj[key])
              : parseDate(obj[key]);
          acc[newKey] = parsed;
        }
        // Convert empty strings to null, otherwise convert to string
        else {
          // Trim string values and convert empty strings to null
          const rawValue = obj[key];
          if (typeof rawValue === "string") {
            const trimmed = rawValue.trim();
            acc[newKey] = trimmed === "" ? null : trimmed;
          } else {
            acc[newKey] = rawValue === "" ? null : rawValue;
          }
        }

        return acc;
      }, {});
    };

    const data = transformedData.map(renameKeys);

    function adjustToIST(dateStr) {
      try {
        const date = new Date(dateStr);
        date.setHours(date.getHours() + 5);
        date.setMinutes(date.getMinutes() + 31);
        const ISTDateStr = date.toISOString();
        return ISTDateStr.slice(0, 10);
      } catch (err) {
        return parseDate(dateStr);
      }
    }

    function parseDate(dateStr) {
      if (!dateStr) return null;

      if (dateStr instanceof Date) {
        const date = new Date(dateStr);
        date.setDate(date.getDate() + 1); // ✅ Add 1 day
        return date;
      }

      if (typeof dateStr === "string") {
        const parts = dateStr.split("/");
        if (parts.length === 3) {
          const [day, month, year] = parts;
          const date = new Date(`${year}-${month}-${day}`);
          if (!isNaN(date.getTime())) {
            date.setDate(date.getDate() + 1); // ✅ Add 1 day
            return date;
          }
        }
      }

      return null;
    }

    const empCodesData = data
      .map((obj) => obj.Emp_Code)
      .filter((val) => val !== null && val !== undefined && val !== "");

    const assetCodesData = data
      .map((obj) => obj.Aset_Code)
      .filter((val) => val !== null && val !== undefined && val !== "");

    const serialNosData = data
      .map((obj) => obj.Asset_Serial_no)
      .filter((val) => val !== null && val !== undefined && val !== "");

    // Fetch existing records from DB to check duplicates
    const existingEmpCodes = empCodesData.length
      ? await sequelize.query(
        `SELECT DISTINCT Emp_Code FROM Asset_Issue WHERE Emp_Code IN (:empCodesData)`,
        {
          replacements: { empCodesData },
          type: sequelize.QueryTypes.SELECT,
        }
      )
      : [];

    const existingAssetCodes = assetCodesData.length
      ? await sequelize.query(
        `SELECT DISTINCT Aset_Code FROM Asset_Issue WHERE Aset_Code IN (:assetCodesData)`,
        {
          replacements: { assetCodesData },
          type: sequelize.QueryTypes.SELECT,
        }
      )
      : [];

    const existingSerialNos = serialNosData.length
      ? await sequelize.query(
        `SELECT DISTINCT Asset_Serial_no FROM Asset_Issue WHERE Asset_Serial_no IN (:serialNosData)`,
        {
          replacements: { serialNosData },
          type: sequelize.QueryTypes.SELECT,
        }
      )
      : [];

    // Track duplicates inside the Excel file itself
    const excelEmpCodeCounts = {};
    const excelAssetCodeCounts = {};
    const excelSerialCounts = {};

    data.forEach((obj) => {
      if (obj.Emp_Code) {
        const e = obj.Emp_Code.toString().trim();
        excelEmpCodeCounts[e] = (excelEmpCodeCounts[e] || 0) + 1;
      }
      if (obj.Aset_Code) {
        const a = obj.Aset_Code.toString().trim();
        excelAssetCodeCounts[a] = (excelAssetCodeCounts[a] || 0) + 1;
      }
      if (obj.Asset_Serial_no) {
        const s = obj.Asset_Serial_no.toString().trim();
        excelSerialCounts[s] = (excelSerialCounts[s] || 0) + 1;
      }
    });

    const ErroredData = [];
    const CorrectData = [];

    data.forEach((obj) => {
      let oldObj = { ...obj };
      const rejectionReasons = [];

      // ── 1. Emp Code Validation ─────────────────────────────
      if (!obj.Emp_Code || !obj.Emp_Code.toString().trim()) {
        rejectionReasons.push("Emp Code cannot be empty", " | ");
      }

      // ── 2. Asset Code Validation ───────────────────────────
      if (!obj.Aset_Code || !obj.Aset_Code.toString().trim()) {
        rejectionReasons.push("Asset Code cannot be empty", " | ");
      } else {
        const assetCodeVal = obj.Aset_Code.toString().trim();
        const isDuplicateInDb = existingAssetCodes.some(
          (item) => item.Aset_Code?.toString().trim() === assetCodeVal
        );
        const isDuplicateInExcel = excelAssetCodeCounts[assetCodeVal] > 1;

        if (isDuplicateInDb || isDuplicateInExcel) {
          rejectionReasons.push(`Duplicate Asset Code ${assetCodeVal}`, " | ");
        }
      }

      // ── 3. Serial Number Validation ────────────────────────
      const isFixedType =
        String(obj.Asset_Type || "").trim().toLowerCase() === "fixed";

      if (isFixedType && (!obj.Asset_Serial_no || !obj.Asset_Serial_no.toString().trim())) {
        rejectionReasons.push("Serial Number cannot be empty for Fixed Asset", " | ");
      } else if (obj.Asset_Serial_no && obj.Asset_Serial_no.toString().trim()) {
        const serialVal = obj.Asset_Serial_no.toString().trim();
        const isDuplicateInDb = existingSerialNos.some(
          (item) => item.Asset_Serial_no?.toString().trim() === serialVal
        );
        const isDuplicateInExcel = excelSerialCounts[serialVal] > 1;

        if (isDuplicateInDb || isDuplicateInExcel) {
          rejectionReasons.push(`Duplicate serial Number ${serialVal}`, " | ");
        }
      }

      if (rejectionReasons.length > 0) {
        ErroredData.push({
          ...oldObj,
          rejectionReasons: rejectionReasons.join(""),
        });
      } else {
        obj.Created_by = user;
        obj.location = branch;
        CorrectData.push(obj);
      }
    });
    console.log(data, "cccc");
    // console.log("CorrectData entry:", obj);
    console.log("User:", user);

    const InsuData1 = await Insu_Data.bulkCreate(CorrectData, {
      transaction: t,
    });
    await t.commit();
    const workbook1 = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(
      workbook1,
      xlsx.utils.json_to_sheet(CorrectData || []),
      "Imported Data"
    );
    xlsx.utils.book_append_sheet(
      workbook1,
      xlsx.utils.json_to_sheet(ErroredData || []),
      "Non Imported Data"
    );

    // Write the workbook1 to a buffer
    const buffer = xlsx.write(workbook1, { type: "buffer", bookType: "xlsx" });

    // Convert buffer to Base64 string
    const base64File = Buffer.from(buffer).toString("base64");

    // Send the Base64 file with metadata
    res.status(200).json({
      Type: CorrectData.length > 0 ? "success" : "warning",
      Inserted: CorrectData.length,
      NonInserted: ErroredData.length,
      Total: data.length,
      Message:
        CorrectData.length > 0
          ? `${CorrectData.length} Records Inserted`
          : "Data Is Not Valid To Import",
      File: base64File, // Base64-encoded file content
      FileName: "asset.xlsx", // Filename
    });
  } catch (error) {
    if (t && !t.finished) {
      await t.rollback();
    }
    console.error("Error during file import:", error);
    res.status(500).json({ Message: "An error occurred during file import." });
  } finally {
    await sequelize.close();
  }
};

exports.importformatmini1 = async function (req, res) {
  const sequelize = await dbname(req, req.query.compcode);
  try {
    let reportName = "Insurance Excel Import";
    const Headeres = [
      "Emp.Code",
      "Asset Category",
      "IT Category",
      "SERIAL NO",
      "ASSET CODE",
      "ASSET NAME",
      "ASSET TYPE",
      "ISSUE DATE",
      "RETURN DATE",
      "LOST DATE",
      "REMARK",
      "UPLOAD IMAGE",
    ];

    const workbook = new ExcelJS.Workbook();

    // === Sheet1 ===
    const worksheet1 = workbook.addWorksheet("Sheet1");

    const headerRow = worksheet1.addRow(Headeres);
    headerRow.height = 26;
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } }; // white font color
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF006400" }, // dark green background color
      };
      cell.alignment = { vertical: "middle", horizontal: "center" };
    });

    worksheet1.addRow(); // Empty rows
    worksheet1.addRow();

    const columnWidthMap = {
      "Emp.Code": 18,
      "Asset Category": 22,
      "IT Category": 22,
      "SERIAL NO": 24,
      "ASSET CODE": 24,
      "ASSET NAME": 30,
      "ASSET TYPE": 20,
      "ISSUE DATE": 20,
      "RETURN DATE": 20,
      "LOST DATE": 20,
      "REMARK": 28,
      "UPLOAD IMAGE": 24,
    };

    worksheet1.columns.forEach((column, index) => {
      const headerName = Headeres[index];
      column.width = columnWidthMap[headerName] || 24;
    });

    // === Sheet2 ===
    const worksheet2 = workbook.addWorksheet("Sheet2");

    // Header for Sheet2
    const sheet2Header = ["Asset Category", "IT Category"];
    const headerRow2 = worksheet2.addRow(sheet2Header);
    headerRow2.height = 26;
    headerRow2.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF4B0082" }, // indigo
      };
      cell.alignment = { vertical: "middle", horizontal: "center" };
    });

    // Fetch IT Category values from DB
    const IT_Categories = await sequelize.query(
      `SELECT misc_name FROM Misc_Mst WHERE misc_type = '653'`
    );
    const itCategoryArray = IT_Categories[0]?.map((obj) => obj.misc_name);

    // ✅ New logic to structure Sheet2
    if (itCategoryArray && itCategoryArray.length > 0) {
      worksheet2.addRow(["IT", itCategoryArray[0]]); // First row with IT

      for (let i = 1; i < itCategoryArray.length; i++) {
        worksheet2.addRow([i === 1 ? "NONIT" : "", itCategoryArray[i]]);
      }
    }

    // Adjust column width for Sheet2
    worksheet2.columns.forEach((column) => {
      let maxWidth = 0;
      column.eachCell({ includeEmpty: true }, (cell) => {
        const columnWidth = cell.value ? cell.value.toString().length : 12;
        maxWidth = Math.max(maxWidth, columnWidth);
      });
      column.width = Math.max(maxWidth + 8, 24);
    });

    // Send file to client
    res
      .status(200)
      .setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="Asset_Import_Template.xlsx"'
    );
    return workbook.xlsx
      .write(res)
      .then(() => {
        res.end();
      })
      .catch((error) => {
        console.error("Error creating workbook:", error);
        res.status(500).send("Internal Server Error");
      });
  } catch (e) {
    console.log(e);
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Sheet1");

    res
      .status(200)
      .setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="Excel_import_Template.xlsx"'
    );
    return workbook.xlsx
      .write(res)
      .then(() => {
        res.end();
      })
      .catch((error) => {
        console.error("Error creating fallback workbook:", error);
        res.status(500).send("Internal Server Error");
      });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.ApproverViewLocTransfr = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const empcode = req.body.Appr_Code;
    const DateFrom = req.body.DateFrom;
    const DateTo = req.body.DateTo;
    const loc_code = req.body.loc_code;
    const query = `
SELECT
outer_data.*,
-- ✅ Branch Name from misc_mst
(SELECT TOP 1 Misc_Name FROM Misc_Mst
WHERE Misc_Type = 85 AND Misc_Code = outer_data.CurrtBranch
AND ISNULL(Export_Type, 0) < 3) AS CurrtBranchName,
(SELECT TOP 1 Misc_Name FROM Misc_Mst
WHERE Misc_Type = 85 AND Misc_Code = outer_data.TransferTo
AND ISNULL(Export_Type, 0) < 3) AS TransferToName
FROM (
select
iif((SELECT top 1 empcode FROM Approval_Matrix WHERE '${empcode}'
IN (approver1_A, approver1_B) and module_code = 'EMP_LOC_TRANSFER' and EmployeeTransfers.CreatedBy
collate database_default = empcode collate database_default) is not null ,Appr_1_Stat,
iif((SELECT top 1 empcode FROM Approval_Matrix WHERE '${empcode}'
IN (approver2_A, approver2_B) and module_code = 'EMP_LOC_TRANSFER' and EmployeeTransfers.CreatedBy
collate database_default = empcode collate database_default) is not null , Appr_2_Stat,
iif((SELECT top 1 empcode FROM Approval_Matrix WHERE '${empcode}'
IN (approver3_A, approver3_B) and module_code = 'EMP_LOC_TRANSFER' and EmployeeTransfers.CreatedBy
collate database_default = empcode collate database_default) is not null,Appr_3_Stat,null))) as status_khud_ka,
(select top 1 concat(EMPFIRSTNAME , ' ' , EMPLASTNAME) FROM employeemaster
where empcode = (
select iif(Appr_1_Code is not null,Appr_1_Code,
(select iif(Approver1_A = '${empcode}', Approver1_A, iif(Approver1_B = '${empcode}',Approver1_B,Approver1_A))
from Approval_Matrix where module_code = 'EMP_LOC_TRANSFER'
and EmployeeTransfers.CreatedBy collate database_default = empcode collate database_default))
) and Export_Type < 3) as apr1_name,
(select top 1 concat(EMPFIRSTNAME , ' ' , EMPLASTNAME) FROM employeemaster
where empcode = (
select iif(Appr_2_Code is not null,Appr_2_Code,
(select iif(Approver2_A = '${empcode}', Approver2_A, iif(Approver2_B = '${empcode}',Approver2_B,Approver2_A))
from Approval_Matrix where module_code = 'EMP_LOC_TRANSFER'
and EmployeeTransfers.CreatedBy collate database_default = empcode collate database_default))
) and Export_Type < 3) as apr2_name,
(select top 1 concat(EMPFIRSTNAME , ' ' , EMPLASTNAME) FROM employeemaster
where empcode = (
select iif(Appr_3_Code is not null,Appr_3_Code,
(select iif(Approver3_A = '${empcode}',Approver3_A,iif(Approver3_B = '${empcode}',Approver3_B,Approver3_A))
from Approval_Matrix where module_code = 'EMP_LOC_TRANSFER'
and EmployeeTransfers.CreatedBy collate database_default = empcode collate database_default))
) and Export_Type < 3) as apr3_name,
iif(fin_appr is null,
iif((SELECT top 1 empcode FROM Approval_Matrix WHERE '${empcode}'
IN (approver1_A, approver1_B) and module_code = 'EMP_LOC_TRANSFER'
and EmployeeTransfers.CreatedBy collate database_default = empcode collate database_default) is not null,
Appr_1_Stat,
iif((SELECT top 1 1 as result FROM Approval_Matrix WHERE '${empcode}'
IN (approver2_A, approver2_B) and module_code = 'EMP_LOC_TRANSFER'
and EmployeeTransfers.CreatedBy collate database_default = empcode collate database_default) is not null,
iif(Appr_1_Stat is null ,1,Appr_2_Stat),
iif((SELECT top 1 1 as result FROM Approval_Matrix WHERE '${empcode}'
IN (approver3_A, approver3_B) and module_code = 'EMP_LOC_TRANSFER'
and EmployeeTransfers.CreatedBy collate database_default = empcode collate database_default) is not null,
iif(Appr_2_Stat is null ,1,Appr_3_Stat),
1)
)
),
1) as status_appr,
iif(fin_appr is null,
iif(Appr_1_Stat is null ,1,
iif(Appr_2_Stat is null , 2,
iif(Appr_3_Stat is null,3,3))),
4) as stat,
(SELECT CONCAT(EMPFIRSTNAME,' ', EMPLASTNAME) FROM EMPLOYEEMASTER
WHERE EMPLOYEEMASTER.EMPCODE = EmployeeTransfers.EMPCODE) AS EMPLOYEENAME,
(SELECT CONCAT(EMPCODE, '-', EMPFIRSTNAME,' ', EMPLASTNAME) FROM EMPLOYEEMASTER
WHERE EMPLOYEEMASTER.EMPCODE = EmployeeTransfers.CreatedBy) AS REQYESTEDEMPNAME,
CAST(CreatedAt AS DATE) AS REQUESTDATE,
*
from EmployeeTransfers
where cast(CreatedAt as date) BETWEEN '${DateFrom}' AND '${DateTo}'
and CreatedBy in (
select empcode from approval_matrix
where '${empcode}' IN (approver1_A, approver1_B, approver2_A, approver2_B, approver3_A, approver3_B)
)
) as outer_data
where (status_khud_ka is not null and status_appr is not null)
or (status_khud_ka is null and status_appr is null)
order by status_appr
`;
    console.log(query, "queryquery");
    const result = await sequelize.query(query);
    res.status(200).send({
      Status: true,
      Message: "Success",
      Query: "",
      Result: result[0],
    });
  } catch (e) {
    console.error(e);
    res.status(500).send({
      Status: false,
      Message: e.message
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.GetEmployeeLocation = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const empCode = req.body.empCode;
    console.log(empCode, "req.body.empCode");
    const result =
      await sequelize.query(`select Misc_Code as value ,    Misc_Name as label from Misc_Mst where Misc_Type=85 and misc_code not in (SELECT
LOCATION
FROM
employeeMaster
WHERE
empcode = '${empCode}')`);
    const result2 =
      await sequelize.query(`select Misc_Code as value ,    Misc_Name as label from Misc_Mst where Misc_Type=85 and misc_code in (SELECT
LOCATION
FROM
employeeMaster
WHERE
empcode = '${empCode}')`);
    const result1 = await sequelize.query(`SELECT
LOCATION,
EMPFIRSTNAME + ' ' + EMPLASTNAME AS FullName ,EMPLOYEEDESIGNATION,DIVISION,CAST (LASTWOR_DATE as date) as LASTWOR_DATE
FROM
employeeMaster
WHERE
empcode = '${empCode}'`);
    const result3 = await sequelize.query(`select
(select top 1 EMPFIRSTNAME + ' ' + EMPLASTNAME AS FullName from EMPLOYEEMASTER em where em.empcode = et.EmpCode) as Emp_Name,
(select top 1 Misc_Name from Misc_Mst where Misc_Type = 85 and misc_code = CurrtBranch) as CurrtBranch_name,
(select top 1 Misc_Name from Misc_Mst where Misc_Type = 85 and misc_code = TransferTo) as TransferTo_name,
CAST(CreatedAt AS DATE) AS NewCreatedAt,
et.Reason
from EmployeeTransfers et where et.EmpCode = '${empCode}'`);
    const result4 = await sequelize.query(` select
(select top 1 EMPFIRSTNAME + ' ' + EMPLASTNAME AS FullName from EMPLOYEEMASTER em where em.empcode = et.EmpCode) as Emp_Name
from EmployeeSeparation et where et.EmpCode = '${empCode}'`);
    res.status(200).send({
      success: true,
      result: result[0],
      result1: result1[0][0],
      result2: result2[0],
      result3: result3[0],
      result4: result4[0],
    });
  } catch (error) {
    console.log(error);
    return res
      .status(404)
      .send({ success: false, message: "No Assets Assigned", error });
  } finally {
    await sequelize.close();
  }
};