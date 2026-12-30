const path = require("path");

const { dbname } = require("../utils/dbconfig");
const FormData = require("form-data");
const { UUIDV4 } = require("sequelize");






exports.WOApproverView = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  let response = { Status: false, Message: "" };

  try {
    const empcode = req.body.Appr_Code;
    const DateFrom = req.body.DateFrom;
    const DateTo = req.body.DateTo;
    const isSelf = req.body.isSelf || "0";
    console.log(req.body);

    let resultQuery;

    // ---------------------------------------------------
    // *************** SELF REQUESTS ********************
    // ---------------------------------------------------
    if (isSelf == "1") {
      resultQuery = `
      select *
      from (
        select
        iif(
            (select top 1 empcode from Approval_Matrix 
             where '${empcode}' in (approver1_A, approver1_B) 
             and module_code = 'Shift' 
             and WO_Changes_dtl.Created_by collate database_default = empcode collate database_default) is not null,
        Appr_1_Stat,
            iif(
                (select top 1 empcode from Approval_Matrix 
                 where '${empcode}' in (approver2_A, approver2_B) 
                 and module_code = 'Shift' 
                 and WO_Changes_dtl.Created_by collate database_default = empcode collate database_default) is not null,
            Appr_2_Stat,
                iif(
                    (select top 1 empcode from Approval_Matrix 
                     where '${empcode}' in (approver3_A, approver3_B) 
                     and module_code = 'Shift' 
                     and WO_Changes_dtl.Created_by collate database_default = empcode collate database_default) is not null,
                Appr_3_Stat,
                null
            )
        ) ) as status_khud_ka,

        (select top 1 concat(EMPFIRSTNAME,' ',EMPLASTNAME)
         from employeemaster
         where empcode =
            (select top 1 iif(Appr_1_Code is not null, Appr_1_Code,
                (select top 1 iif(Approver1_A='${empcode}',Approver1_A,
                        iif(Approver1_B='${empcode}',Approver1_B,Approver1_A))
                 from Approval_Matrix where module_code='Shift' 
                 and WO_Changes_dtl.Created_by collate database_default = empcode collate database_default))
            ) and Export_Type < 3
        ) as apr1_name,

        (select top 1 concat(EMPFIRSTNAME,' ',EMPLASTNAME)
         from employeemaster
         where empcode =
            (select top 1 iif(Appr_2_Code is not null, Appr_2_Code,
                (select top 1 iif(Approver2_A='${empcode}',Approver2_A,
                        iif(Approver2_B='${empcode}',Approver2_B,Approver2_A))
                 from Approval_Matrix where module_code='Shift' 
                 and WO_Changes_dtl.Created_by collate database_default = empcode collate database_default))
            ) and Export_Type < 3
        ) as apr2_name,

        (select top 1 concat(EMPFIRSTNAME,' ',EMPLASTNAME)
         from employeemaster
         where empcode =
            (select top 1 iif(Appr_3_Code is not null, Appr_3_Code,
                (select top 1 iif(Approver3_A='${empcode}',Approver3_A,
                        iif(Approver3_B='${empcode}',Approver3_B,Approver3_A))
                 from Approval_Matrix where module_code='Shift' 
                 and WO_Changes_dtl.Created_by collate database_default = empcode collate database_default))
            ) and Export_Type < 3
        ) as apr3_name,

        iif(
            Fin_Appr is null,
            iif(
                (select top 1 empcode from Approval_Matrix 
                 where '${empcode}' in (approver1_A,approver1_B)
                 and module_code='Shift'
                 and WO_Changes_dtl.Created_by collate database_default = empcode collate database_default
                ) is not null,
                Appr_1_Stat,
                iif(
                    (select top 1 empcode from Approval_Matrix 
                     where '${empcode}' in (approver2_A,approver2_B)
                     and module_code='Shift'
                     and WO_Changes_dtl.Created_by collate database_default = empcode collate database_default
                    ) is not null,
                    iif(Appr_1_Stat is null,1,Appr_2_Stat),
                    iif(
                        (select top 1 empcode from Approval_Matrix 
                         where '${empcode}' in (approver3_A,approver3_B)
                         and module_code='Shift'
                         and WO_Changes_dtl.Created_by collate database_default = empcode collate database_default
                        ) is not null,
                        iif(Appr_2_Stat is null,1,Appr_3_Stat),
                        1
                    )
                )
            ),
            1
        ) as status_appr,

        iif(Fin_Appr = 0,
            iif(Appr_1_Stat = 0,1,
            iif(Appr_2_Stat = 0,2,
            iif(Appr_3_Stat = 0,3,3))),
        4) as stat,

        (select top 1 concat(EMPFIRSTNAME,' ',EMPLASTNAME,' - ',EMPCODE)
         from employeemaster where empcode = WO_Changes_dtl.EMPCODE) as Employee_Name,

        Change_Date as Effective_Date,

        (select EMPLOYEEDESIGNATION 
         from employeemaster where empcode = WO_Changes_dtl.EMPCODE) as EMPLOYEEDESIGNATION,

        *
        from WO_Changes_dtl
        where cast(Created_date as date) between '${DateFrom}' and '${DateTo}'
          and export_type < 3
          and Created_by = '${empcode}'
      ) as x
      order by x.Tran_id desc
      `;
    }

    // ---------------------------------------------------
    // ************** NON-SELF REQUESTS ******************
    // ---------------------------------------------------
    else {
      resultQuery = `
      select * from ( select iif(
            (select top 1 empcode from Approval_Matrix 
             where '${empcode}' in (approver1_A, approver1_B) 
             and module_code = 'Shift' 
             and WO_Changes_dtl.Created_by collate database_default = empcode collate database_default) is not null,
        Appr_1_Stat,
            iif(
                (select top 1 empcode from Approval_Matrix 
                 where '${empcode}' in (approver2_A, approver2_B) 
                 and module_code = 'Shift' 
                 and WO_Changes_dtl.Created_by collate database_default = empcode collate database_default) is not null,
            Appr_2_Stat,
                iif(
                    (select top 1 empcode from Approval_Matrix 
                     where '${empcode}' in (approver3_A, approver3_B) 
                     and module_code = 'Shift' 
                     and WO_Changes_dtl.Created_by collate database_default = empcode collate database_default) is not null,
                Appr_3_Stat,
                null
            )
        ) ) as status_khud_ka,
        (select top 1 concat(EMPFIRSTNAME,' ',EMPLASTNAME)
         from employeemaster where empcode =
            (select top 1 iif(Appr_1_Code is not null,Appr_1_Code,
                (select top 1 iif(Approver1_A='${empcode}',Approver1_A,
                        iif(Approver1_B='${empcode}',Approver1_B,Approver1_A))
                 from Approval_Matrix where module_code='Shift'
                 and WO_Changes_dtl.EMPCODE collate database_default = empcode collate database_default))
            )
            and Export_Type < 3
        ) as apr1_name,

        (select top 1 concat(EMPFIRSTNAME,' ',EMPLASTNAME)
         from employeemaster where empcode =
            (select top 1 iif(Appr_2_Code is not null,Appr_2_Code,
                (select top 1 iif(Approver2_A='${empcode}',Approver2_A,
                        iif(Approver2_B='${empcode}',Approver2_B,Approver2_A))
                 from Approval_Matrix where module_code='Shift'
                 and WO_Changes_dtl.EMPCODE collate database_default = empcode collate database_default))
            )
            and Export_Type < 3
        ) as apr2_name,

        (select top 1 concat(EMPFIRSTNAME,' ',EMPLASTNAME)
         from employeemaster where empcode =
            (select top 1 iif(Appr_3_Code is not null,Appr_3_Code,
                (select top 1 iif(Approver3_A='${empcode}',Approver3_A,
                        iif(Approver3_B='${empcode}',Approver3_B,Approver3_A))
                 from Approval_Matrix where module_code='Shift'
                 and WO_Changes_dtl.EMPCODE collate database_default = empcode collate database_default))
            )
            and Export_Type < 3
        ) as apr3_name,

        iif(
            Fin_Appr is null,
            iif(
                (select top 1 empcode from Approval_Matrix 
                 where '${empcode}' in (approver1_A,approver1_B)
                 and module_code='Shift'
                 and WO_Changes_dtl.EMPCODE collate database_default = empcode collate database_default
                ) is not null,
                Appr_1_Stat,
                iif(
                    (select top 1 empcode from Approval_Matrix 
                     where '${empcode}' in (approver2_A,approver2_B)
                     and module_code='Shift'
                     and WO_Changes_dtl.EMPCODE collate database_default = empcode collate database_default
                    ) is not null,
                    iif(Appr_1_Stat is null,1,Appr_2_Stat),
                    iif(
                        (select top 1 empcode from Approval_Matrix 
                         where '${empcode}' in (approver3_A,approver3_B)
                         and module_code='Shift'
                         and WO_Changes_dtl.EMPCODE collate database_default = empcode collate database_default
                        ) is not null,
                        iif(Appr_2_Stat is null,1,Appr_3_Stat),
                        1
                    )
                )
            ),
            1
        ) as status_appr,

        iif(Fin_Appr = 0,
            iif(Appr_1_Stat = 0,1,
            iif(Appr_2_Stat = 0,2,
            iif(Appr_3_Stat = 0,3,3))),
        4) as stat,

        (select top 1 concat(EMPFIRSTNAME,' ',EMPLASTNAME,' - ',EMPCODE)
         from employeemaster where empcode = WO_Changes_dtl.EMPCODE) as Employee_Name,

        Change_Date as Effective_Date,

        (select EMPLOYEEDESIGNATION 
         from employeemaster where empcode = WO_Changes_dtl.EMPCODE) as EMPLOYEEDESIGNATION,

        *
            from WO_Changes_dtl
        where 
          export_type < 3
          -- ❌ Yahan se 'and Fin_Appr = 0' HATA DIYA HAI (taaki 0, 1, 2 teeno aaye)
          and (
            -- Approver 1: apne sabhi employees ka data dekhega (Pending, Approved, Rejected)
            (WO_Changes_dtl.empcode collate database_default in (
                SELECT empcode collate database_default FROM Approval_Matrix 
                WHERE '${empcode}' IN (approver1_A, approver1_B) and module_code = 'Shift'
            ))
            or 
            -- Approver 2: jab Approver 1 ne action le liya ho YA request finalize ho chuki ho
            (WO_Changes_dtl.empcode collate database_default in (
                SELECT empcode collate database_default FROM Approval_Matrix 
                WHERE '${empcode}' IN (approver2_A, approver2_B) and module_code = 'Shift'
            ) 
             and (Appr_1_Stat != 0 or Fin_Appr in (1, 2)))
            or
            -- Approver 3: jab Approver 2 ne action le liya ho YA request finalize ho chuki ho
            (WO_Changes_dtl.empcode collate database_default in (
                SELECT empcode collate database_default FROM Approval_Matrix 
                WHERE '${empcode}' IN (approver3_A, approver3_B) and module_code = 'Shift'
            ) 
             and (Appr_2_Stat != 0 or Fin_Appr in (1, 2)))
          )
      ) as t
      where (status_khud_ka is not null and status_appr is not null)
         or (status_khud_ka is null and status_appr is null)
      order by Tran_id desc
      `;
    }

    const result = await sequelize.query(resultQuery);

    console.log(result);

    return res.status(200).send({
      Status: true,
      Message: "Success",
      Result: result[0],
    });
  } catch (e) {
    console.error(e);
    return res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching WO data",
    });
  } finally {
    if (sequelize) await sequelize.close();
  }
};

exports.applyWOChange = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  const t = await sequelize.transaction();

  try {
    const body = req.body;

    const empcode = body.EmpCode;
    const requestDate = body.RequestDate; // yyyy-mm-dd
    const prevWO = body.CurrentWO;
    const newWO = body.NewWO;            // Day Name
    const newWOValue = body.NewWOValue;  // 0-6
    const applicableDate = body.ApplicableDate; // yyyy-mm-dd
    const companyCode = body.CompanyCode;

    const createdBy = empcode;
    const location = req.headers.location || ""; // if you send from mobile


    console.log("WO Change Body:", body);

    // -----------------------------------
    // 1. CHECK IF REQUEST ALREADY EXISTS
    // -----------------------------------
    const existing = await sequelize.query(
      `SELECT TOP 1 Tran_id
       FROM WO_Changes_dtl
       WHERE EMPCODE = :empcode
         AND Change_Date = :changeDate
         AND export_type = 1`,
      {
        replacements: { empcode, changeDate: applicableDate },
        type: sequelize.QueryTypes.SELECT,
        transaction: t,
      }
    );

    // -----------------------------------
    // 2. IF EXISTS → UPDATE EXPORT_TYPE (33)
    // -----------------------------------
    if (existing.length > 0) {
      await sequelize.query(
        `UPDATE WO_Changes_dtl
         SET export_type = 33
         WHERE Tran_id = :tran`,
        {
          replacements: { tran: existing[0].Tran_id },
          transaction: t,
        }
      );
    }

    // -----------------------------------
    // 3. INSERT NEW WO CHANGE REQUEST
    // -----------------------------------
    await sequelize.query(
      `INSERT INTO WO_Changes_dtl
       (EMPCODE, Change_Date, Prev_WO, New_WO, Remark,Reason,
        Appr_1_Code, Appr_1_Stat, Appr_1_Rem, Appr_1_date,
        Appr_2_Code, Appr_2_Stat, Appr_2_Rem, Appr_2_date,
        Appr_3_Code, Appr_3_Stat, Appr_3_Rem, Appr_3_date,
        Fin_Appr,
        Created_by, location, export_type, Created_date)
       VALUES
       (:empcode, :changeDate, :prevWO, :newWOValue, :remark,:Reason,
        NULL, 0, NULL, NULL,
        NULL, 0, NULL, NULL,
        NULL, 0, NULL, NULL,
        0,
        :createdBy, :location, 1, GETDATE()
       )`,
      {
        replacements: {
          empcode,
          changeDate: applicableDate,
          prevWO,
          newWOValue,
          remark: `WO changed from ${prevWO} to ${newWOValue}`,
          createdBy,
          Reason: body?.Reason || "",
          location,
        },
        transaction: t,
      }
    );

    // -----------------------------------
    // COMMIT TRANSACTION
    // -----------------------------------
    await t.commit();

    return res.status(200).send({
      Status: true,
      Message: "Weekly Off Change Request Submitted Successfully",
      Query: "WOChangeRequest",
    });

  } catch (error) {
    console.error("WO ERROR:", error);
    if (t) await t.rollback();
    if (!t.finished) await t.rollback();
    return res.status(500).send({
      Status: false,
      Message: "Error while submitting Weekly Off change request",
    });

  } finally {
    if (!t.finished) await t.rollback();
    if (sequelize) await sequelize.close();
  }
};

exports.ApproveWOReq = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  let response = {
    Status: false,
    Message: "",
  };
  try {
    const Appr_Code = req.body.Appr_Code;
    const Tran_Id = req.body.Tran_Id;
    const ApproveOrRej = req.body.ApproveOrRej;
    const Remark = req.body.Remark;
    const EMPCODE = req.body.EMPCODE;



    console.log(req.body);

    const a = await sequelize.query(
      `SELECT top 1 * from Approval_Matrix where empcode = '${EMPCODE}' and module_code='Shift'`
    );

    const [b] = await sequelize.query(
      `select * from WO_Changes_dtl where tran_id = ${Tran_Id}`
    );

    console.log("a", a);

    if (a[0]?.length > 0) {
      let ApprovalLevel = 0;
      const approver1_A = a[0][0].approver1_A?.toUpperCase();
      const approver2_A = a[0][0].approver2_A?.toUpperCase();
      const approver3_A = a[0][0].approver3_A?.toUpperCase();
      const approver1_B = a[0][0].approver1_B?.toUpperCase();
      const approver2_B = a[0][0].approver2_B?.toUpperCase();
      const approver3_B = a[0][0].approver3_B?.toUpperCase();

      if (
        approver1_A?.toUpperCase().trim() == Appr_Code?.toUpperCase().trim() ||
        approver1_B?.toUpperCase().trim() == Appr_Code?.toUpperCase().trim()
      ) {
        ApprovalLevel = 1;
      } else if (
        approver2_A?.toUpperCase().trim() == Appr_Code?.toUpperCase().trim() ||
        approver2_B?.toUpperCase().trim() == Appr_Code?.toUpperCase().trim()
      ) {
        ApprovalLevel = 2;
      } else if (
        approver3_A?.toUpperCase().trim() == Appr_Code.toUpperCase().trim() ||
        approver3_B?.toUpperCase().trim() == Appr_Code?.toUpperCase().trim()
      ) {
        ApprovalLevel = 3;
      }

      if (ApproveOrRej == 1) {
        var asd = ApprovalLevel == 1 ? 1 : ApprovalLevel - 1;
        let result1 = ``;
        console.log("ApprovalLevel", ApprovalLevel)
        if (ApprovalLevel == 1) {
          result1 = `UPDATE WO_Changes_dtl 
        SET Appr_${ApprovalLevel}_Stat = 1,
        Appr_${ApprovalLevel}_date = GETDATE(),
        Appr_${ApprovalLevel}_Code = '${Appr_Code}', 
        Appr_${ApprovalLevel}_Rem = '${Remark}' 
        WHERE  Tran_Id = ${Tran_Id} and Appr_${ApprovalLevel}_Stat = 0 and Fin_Appr = 0`;
        } else {
          result1 = `UPDATE WO_Changes_dtl 
        SET Appr_${ApprovalLevel}_Stat = 1,
        Appr_${ApprovalLevel}_date = GETDATE(),
        Appr_${ApprovalLevel}_Code = '${Appr_Code}', 
        Appr_${ApprovalLevel}_Rem = '${Remark}' 
        WHERE  Tran_Id = ${Tran_Id} and Appr_${ApprovalLevel}_Stat = 0 and Appr_${asd}_Stat is not null`;
        }
        await sequelize.query(result1);
        if (ApprovalLevel == 1) {
          response.Message = "Approval 1 Updated Successfully";
        } else if (ApprovalLevel == 2) {
          response.Message = "Approval 2 Updated Successfully";
        } else if (ApprovalLevel == 3) {
          response.Message = "Approval 3 Updated Successfully";
        }
        let Finalresult = ``;
        if (ApprovalLevel == 3) {
          Finalresult = await sequelize.query(`UPDATE WO_Changes_dtl 
                                    SET Fin_Appr = 1
                                    WHERE  Tran_id IN (${Tran_Id}) and Fin_Appr = 0
`);

          response.Message = "Final Approval Done";
          await sequelize.query(`INSERT INTO Emp_WO (Tran_id, EMPCODE, Applicable_date, Prev_wo, New_wo, Created_date)
            VALUES ('${Tran_Id}','${EMPCODE}','${b[0].Change_Date}','${b[0].Prev_WO}','${b[0].New_WO}', GETDATE())`);
        } else if (
          ApprovalLevel == 2 &&
          !a[0][0].approver3_A &&
          !a[0][0].approver3_B
        ) {
          Finalresult = await sequelize.query(`UPDATE WO_Changes_dtl 
                                    SET Fin_Appr = 1
                                    WHERE  Tran_id IN (${Tran_Id}) and Fin_Appr = 0`);

          response.Message = "Final Approval Done";
          await sequelize.query(`INSERT INTO Emp_WO (Tran_id, EMPCODE, Applicable_date, Prev_wo, New_wo, Created_date)
            VALUES ('${Tran_Id}','${EMPCODE}','${b[0].Change_Date}','${b[0].Prev_WO}','${b[0].New_WO}', GETDATE())`);
        } else if (
          ApprovalLevel == 1 &&
          !a[0][0].approver3_A &&
          !a[0][0].approver3_B &&
          !a[0][0].approver2_A &&
          !a[0][0].approver2_B
        ) {
          Finalresult = await sequelize.query(`UPDATE WO_Changes_dtl 
                                    SET Fin_Appr = 1
                                    WHERE  Tran_id IN (${Tran_Id}) and Fin_Appr = 0`);

          response.Message = "Final Approval Done";
          await sequelize.query(`INSERT INTO Emp_WO (Tran_id, EMPCODE, Applicable_date, Prev_wo, New_wo, Created_date)
            VALUES ('${Tran_Id}','${EMPCODE}','${b[0].Change_Date}','${b[0].Prev_WO}','${b[0].New_WO}', GETDATE())`);
        }
      } else {
        var asd = ApprovalLevel == 1 ? 1 : ApprovalLevel - 1;
        let result2 = ``;
        if (ApprovalLevel == 1) {
          result2 = `UPDATE WO_Changes_dtl 
        SET Appr_${ApprovalLevel}_Stat = 2,
        Appr_${ApprovalLevel}_date = GETDATE(),
        Appr_${ApprovalLevel}_Code = '${Appr_Code}', 
        Appr_${ApprovalLevel}_Rem = '${Remark}' ,
          Fin_Appr = 2
        WHERE  Tran_Id = ${Tran_Id} and Appr_${ApprovalLevel}_Stat = 0 and Fin_Appr = 0`;
        } else {
          result2 = `UPDATE WO_Changes_dtl 
        SET Appr_${ApprovalLevel}_Stat = 2,
        Appr_${ApprovalLevel}_date = GETDATE(),
        Appr_${ApprovalLevel}_Code = '${Appr_Code}', 
        Appr_${ApprovalLevel}_Rem = '${Remark}',
        Fin_Appr = 2
        WHERE  Tran_Id = ${Tran_Id} and Appr_${ApprovalLevel}_Stat = 0 and Appr_${asd}_Stat is not null`;
        }
        await sequelize.query(result2);

        response.Message = "Final Rejection completed";
      }
    }
    res.status(200).send({
      Status: true,
      Message: response.Message,
      Query: "",
      Result: {},
    });
  } catch (e) {
    console.error(e);
    res.status(500).send({
      Status: false,
      Message: "Error occurred while Updating Status data",
      Query: "",
      Result: {},
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.getCurrentWO = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const candCode = req.body.EMPCODE;

    if (!candCode) {
      return res.status(400).send({
        Status: false,
        Message: "EMPCODE is required",
      });
    }

    // 1. Pehle check karo ki kya koi latest approved entry Emp_WO me hai
    const [latestWO] = await sequelize.query(`
      SELECT TOP 1 New_wo 
      FROM Emp_WO 
      WHERE EMPCODE = :candCode 
      ORDER BY Tran_id DESC
    `, { replacements: { candCode } });

    let currentWO = null;

    if (latestWO && latestWO.length > 0 && latestWO[0].New_wo != null) {
      currentWO = latestWO[0].New_wo;
    } else {
      // 2. Agar Emp_WO me nahi mila, tab EMPLOYEEMASTER se lo
      const [empMaster] = await sequelize.query(`
        SELECT TOP 1 WEEKLYOFF 
        FROM EMPLOYEEMASTER 
        WHERE empcode = :candCode
      `, { replacements: { candCode } });

      if (empMaster && empMaster.length > 0) {
        currentWO = empMaster[0].WEEKLYOFF;
      }
    }

    return res.status(200).send({
      Status: true,
      Message: "Success",
      CurrentWO: currentWO,
    });
  } catch (e) {
    console.error("getCurrentWO Error:", e);
    return res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching data",
      CurrentWO: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};
function cleanSegment(seg) {
  return String(seg ?? "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

function istDateParts(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const parts = new Intl.DateTimeFormat("en-CA", {
    time: "Asia/Kolkata",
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
    const code = uploadDealer(dealer);
    if (!code) console.warn("[buildUploadPath] empty dealer code for folder", folder);
    segments.push(code);
  }
  const folders = Array.isArray(folder) ? folder : [folder];
  for (const f of folders) segments.push(cleanSegment(f));
  if (dated) segments.push(MM, DD);
  const joined = segments.filter((s) => s !== "").join("/");
  return trailingSlash ? `${joined}/` : joined;
}



function uploadDealer(compCode) {
  return String(compCode ?? "").split("-")[0].trim().toUpperCase();
}

async function uploadImagesTravel(files, Comp_Code, Created_by) {
  try {
    let dataArray = [];
    console.log(files);

    await Promise.all(
      files?.map(async (file, index) => {
        const customPath = buildUploadPath({ dealer: Comp_Code, folder: "TRAVEL" });
        const ext = path.extname(file.originalname);
        // Generate randomUUID
        const randomUUID = UUIDV4();

        // Append extension to randomUUID
        const fileName = randomUUID + ext;
        console.log(fileName);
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
          console.log(`Image uploaded successfully`);
        } catch (error) {
          console.error(`Error uploading image ${index}:`, error.message);
        }
        const data = {
          SRNO: index,
          EMP_CODE: Created_by,
          Created_by: Created_by,
          DOC_NAME: file.originalname,
          misspunch_inout: index,
          columndoc_type: "TRAVEL",
          DOC_PATH: `${customPath}${fileName}`,
        };
        console.log(data, "data");
        dataArray.push(data);
      })
    );

    console.log(dataArray, "dataArray");
    return dataArray;
  } catch (e) {
    console.log(e);
  }
}

exports.addTravelExpense = async function (req, res) {
  console.log("jiiiiiiii");
  const sequelize = await dbname(req, req.headers.compcode);
  const t = await sequelize.transaction();
  try {
    const empCode = req.body.empCode;
    const empName = req.body.empName;
    const remark = req.body.remark;
    const date = req.body.date;
    const expenseArray = JSON.parse(req.body.expenseArray);
    const missingFields = [];
    if (!empCode) missingFields.push("empCode");
    if (!empName) missingFields.push("empName");
    if (!remark) missingFields.push("remark");
    if (!date) missingFields.push("date");
    if (!expenseArray) missingFields.push("expenseArray");

    if (missingFields.length > 0) {
      return res.status(500).json({
        error: "One or more required fields are missing.",
        missingFields,
      });
    }
    const maxTranIdResult = await sequelize.query(
      `SELECT ISNULL(MAX(tran_id), 0)+1 AS max_tran_id FROM TRAVEL_MST;`
    );
    const maxTranId = maxTranIdResult[0][0].max_tran_id;
    const EMP_DOCS_data = await uploadImagesTravel(
      req.files,
      req.headers?.compcode?.split("-")[0].toUpperCase(),
      req.body.empCode
    );
    console.log(EMP_DOCS_data);
    const values = EMP_DOCS_data.map(
      (doc, index) =>
        `('${maxTranId}', '${doc.DOC_NAME}', '${doc.DOC_PATH}', '${doc.columndoc_type
        }', '${req.body.date}', ${parseInt(doc.misspunch_inout) + 1})`
    ).join(",");

    // Construct the query
    const query = `
      INSERT INTO EMP_DOCS (EMP_CODE, DOC_NAME, DOC_PATH, columndoc_type, dateOffice, misspunch_inout)
      VALUES ${values};
    `;
    console.log(query, "query");

    await sequelize.query(
      `INSERT INTO TRAVEL_MST
      (tran_id, empcode, emp_name,
      desig_code,
      Created_By, Created_Date, Export_Type, Spl_Remark, inv_Date)
      VALUES
      (${maxTranId}, '${empCode}', '${empName}',
      (SELECT TOP 1 misc_code FROM misc_mst WHERE misc_name = (SELECT TOP 1 EMPLOYEEDESIGNATION FROM EMPLOYEEMASTER WHERE empcode = '${empCode}') AND misc_type = 95),
      '${empName}', GETDATE(), 1, '${remark}', '${date}');`,
      { transaction: t }
    );



    for (let i = 0; i < expenseArray.length; i++) {
      const expense = expenseArray[i];
      console.log(expense);
      var jj = i + 1;


      const expType = expense.miscCode && expense.miscCode !== "null" ? Number(expense.miscCode) : null;

      const locCode = !isNaN(Number(expense.expenseLocation)) && expense.expenseLocation !== ""
        ? Number(expense.expenseLocation)
        : null;

      await sequelize.query(
        `INSERT INTO travel_dtl
          (Tran_id, SrNo, Emp_Code, Exp_Date, Exp_Type,
          Exp_Limit, Expenses, Loc_Code, ServerId,
          Export_Type, Remark)
          VALUES
          (${maxTranId}, ${jj}, '${empCode}', '${expense.expenseDate}', 
         COALESCE(${expType}, (SELECT TOP 1 Misc_Code FROM Misc_Mst WHERE Misc_Type = 611 AND Misc_Name = '${expense.expenseHead}')),          
         '${expense.expLimit}','${expense.expenseAmount}', ${locCode}, 1,
          1, '${expense.expenseRemark}');`,
        { transaction: t }
      );
    }
    await sequelize.query(query, { transaction: t });
    await t.commit();
    // return;
    res.status(200).send({ Status: true, Message: "DATA SAVED" });
  } catch (e) {
    console.log(e);
    if (!t.finished) await t.rollback();
    res.status(500).json({ Status: false, Message: e.message });
  } finally {

    if (!t.finished) await t.rollback();

    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.getExpenseTypeList = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const candCode = req.query.candCode;
    if (candCode == "" || candCode == undefined || candCode == null) {
      return res.status(500).send({
        Status: false,
        Message: "Emp Code is mandatory",
      });
    }

    const Result =
      await sequelize.query(`select Misc_Code,Misc_Name ,ISNULL((select top 1 MISC_NAME from misc_mst where misc_type=613 and m.Misc_Code = misc_hod
      and
       Misc_Desig = (
          SELECT TOP 1 CAST(misc_code AS VARCHAR(255)) -- Adjust the length as needed
          FROM MISC_MST m1
          WHERE MISC_TYPE = '95'
          AND m1.MISC_NAME = (
              SELECT TOP 1 EMPLOYEEDESIGNATION
              FROM EMPLOYEEMASTER
              WHERE EMPCODE = '${candCode}'
          ))),m.misc_abbr) as exp_limit,'TE' as Is_MP from misc_mst m where misc_type=611`);

    const EMPLOYEEDATA =
      await sequelize.query(`SELECT TOP 1 EMPLOYEEDESIGNATION , concat(EMPFIRSTNAME collate database_default,' ',EMPLASTNAME collate database_default) as empName
    FROM EMPLOYEEMASTER
    WHERE EMPCODE = '${candCode}'`);

    res.status(200).send({
      Status: true,
      Query: "",
      Message: "Success",
      Result: Result[0],
      EMPLOYEEDATA: EMPLOYEEDATA[0][0],
    });
  } catch (e) {
    console.log(e);
    return res.status(500).send({
      Status: false,
      Message: "Error Executing action",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.getGatePassEmployeeGuard = async function (req, res) {
const sequelize = await dbname(req, req.headers.compcode);
try {
const empCode = req.query.empCode;
const platform = req.query.platform || 'mobile';
const userLocation = req.query.userLocation;
const isLatest = req.query.isLatest == 1 ? 1 : 0;
const Status = req.query.Status;
console.log(req.query)
if (!empCode) {
return res.status(500).send({
Status: false,
Message: "empCode is mandatory",
});
}
// ==================================================
// 🎯 VERSION DECISION (ONLY ONE PATH WILL RUN)
// ==================================================
if (isLatest === 1 && Status != null) {
// ================= NEW APP LOGIC =================
let locationFilter;
if (platform === 'web' && userLocation) {
locationFilter = `= '${userLocation}'`;
} else {
locationFilter = `= (select top 1 LOCATION from EMPLOYEEMASTER where empcode = '${empCode}')`;
}
let query = "";
if (Status == 1) {
query = `SELECT * from(
SELECT dg.,(select top 1 LOCATION from EMPLOYEEMASTER where empcode = dg.EMPCODE) as Location,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_1_CODE_A) as APPR_BY_1A,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_2_CODE_A) as APPR_BY_2A,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_3_CODE_A) as APPR_BY_3A,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_1_CODE_B) as APPR_BY_1B,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_2_CODE_B) as APPR_BY_2B,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_3_CODE_B) as APPR_BY_3B,
(SELECT MISC_NAME FROM MISC_MST WHERE MISC_TYPE = 85 AND MISC_CODE = dg.INTERBRANCH_LOC AND ISNULL(EXPORT_TYPE , 0) < 3) AS INTERBRANCH_LOCATION,
(SELECT MISC_NAME FROM MISC_MST WHERE MISC_TYPE = 85 AND MISC_CODE = dg.LOC_CODE AND ISNULL(EXPORT_TYPE , 0) < 3) AS FROM_LOCATION,
(SELECT TOP 1 DOC_PATH
FROM EMP_DOCS
WHERE EMP_CODE = dg.EMPCODE
AND columndoc_type = 'employee'
AND SEQ_NO = 1
AND ISNULL(export_type, 0) < 3
ORDER BY Created_Date DESC) AS PROFILE
FROM DIG_GP dg
INNER JOIN EmployeeMaster AS em ON em.EmpCode collate database_default = dg.EmpCode collate database_default
WHERE CAST(dg.REQ_DATE AS DATE) = CAST(GETDATE() AS DATE)
AND FINAL_STAT = 'Y'
) as h
WHERE LOC_CODE ${locationFilter} and ACT_OUT_TIME is null and is_active = 1 ORDER BY utd desc`;
// result = await sequelize.query(query);
}
if (Status == 2) {
query = `SELECT * from(
SELECT dg.,(select top 1 LOCATION from EMPLOYEEMASTER where empcode = dg.EMPCODE) as Location,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_1_CODE_A) as APPR_BY_1A,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_2_CODE_A) as APPR_BY_2A,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_3_CODE_A) as APPR_BY_3A,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_1_CODE_B) as APPR_BY_1B,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_2_CODE_B) as APPR_BY_2B,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_3_CODE_B) as APPR_BY_3B,
(SELECT MISC_NAME FROM MISC_MST WHERE MISC_TYPE = 85 AND MISC_CODE = dg.INTERBRANCH_LOC AND ISNULL(EXPORT_TYPE , 0) < 3) AS INTERBRANCH_LOCATION,
(SELECT MISC_NAME FROM MISC_MST WHERE MISC_TYPE = 85 AND MISC_CODE = dg.LOC_CODE AND ISNULL(EXPORT_TYPE , 0) < 3) AS FROM_LOCATION,
(SELECT TOP 1 DOC_PATH
FROM EMP_DOCS
WHERE EMP_CODE = dg.EMPCODE
AND columndoc_type = 'employee'
AND SEQ_NO = 1
AND ISNULL(export_type, 0) < 3
ORDER BY Created_Date DESC) AS PROFILE
FROM DIG_GP dg
INNER JOIN EmployeeMaster AS em ON em.EmpCode collate database_default = dg.EmpCode collate database_default
WHERE CAST(dg.REQ_DATE AS DATE) = CAST(GETDATE() AS DATE)
AND FINAL_STAT = 'Y'
) as h
WHERE ACT_OUT_TIME IS NOT NULL
AND ACT_IN_TIME IS NULL
and is_active = 1
AND (
-- If InterBranch_Loc is not null and differs from LOC_CODE, prioritize InterBranch_Loc
(InterBranch_Loc IS NOT NULL AND InterBranch_Loc <> LOC_CODE
AND InterBranch_Loc ${locationFilter}
)
-- Otherwise, check if LOC_CODE matches the logged-in branch
OR (InterBranch_Loc IS NULL OR InterBranch_Loc = LOC_CODE)
AND LOC_CODE ${locationFilter}
)
ORDER BY utd desc`;
// result = await sequelize.query(query);
}
if (Status == 3) {
query = `SELECT * from(
SELECT dg.,(select top 1 LOCATION from EMPLOYEEMASTER where empcode = dg.EMPCODE) as Location,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_1_CODE_A) as APPR_BY_1A,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_2_CODE_A) as APPR_BY_2A,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_3_CODE_A) as APPR_BY_3A,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_1_CODE_B) as APPR_BY_1B,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_2_CODE_B) as APPR_BY_2B,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_3_CODE_B) as APPR_BY_3B,
(SELECT MISC_NAME FROM MISC_MST WHERE MISC_TYPE = 85 AND MISC_CODE = dg.INTERBRANCH_LOC AND ISNULL(EXPORT_TYPE , 0) < 3) AS INTERBRANCH_LOCATION,
(SELECT MISC_NAME FROM MISC_MST WHERE MISC_TYPE = 85 AND MISC_CODE = dg.LOC_CODE AND ISNULL(EXPORT_TYPE , 0) < 3) AS FROM_LOCATION,
(SELECT TOP 1 DOC_PATH
FROM EMP_DOCS
WHERE EMP_CODE = dg.EMPCODE
AND columndoc_type = 'employee'
AND SEQ_NO = 1
AND ISNULL(export_type, 0) < 3
ORDER BY Created_Date DESC) AS PROFILE
FROM DIG_GP dg
INNER JOIN EmployeeMaster AS em ON em.EmpCode collate database_default = dg.EmpCode collate database_default
WHERE CAST(dg.REQ_DATE AS DATE) = CAST(GETDATE() AS DATE)
AND FINAL_STAT = 'Y'
) as h
WHERE ACT_OUT_TIME IS NOT NULL
AND ACT_IN_TIME IS NOT NULL
AND (
-- If InterBranch_Loc is not null and differs from LOC_CODE, prioritize InterBranch_Loc
(InterBranch_Loc IS NOT NULL AND InterBranch_Loc <> LOC_CODE
AND InterBranch_Loc ${locationFilter}
)
-- Otherwise, check if LOC_CODE matches the logged-in branch
OR (InterBranch_Loc IS NULL OR InterBranch_Loc = LOC_CODE)
AND LOC_CODE ${locationFilter}
)
ORDER BY utd desc`;
// result = await sequelize.query(query);
}
console.log(query)
const result = await sequelize.query(query);
console.log(result)
return res.status(200).send({
Status: true,
Message: "Success (New Logic)",
Result: result[0],
});
} else {
// ================= OLD APP LOGIC =================
let locationFilter;
if (platform === 'web' && userLocation) {
locationFilter = `= '${userLocation}'`;
} else {
locationFilter = `= (select top 1 LOCATION from EMPLOYEEMASTER where empcode = '${empCode}')`;
}
const query = `SELECT * from(
SELECT dg.,
(select top 1 LOCATION from EMPLOYEEMASTER where empcode = dg.EMPCODE) as Location,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_1_CODE_A) as APPR_BY_1A,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_2_CODE_A) as APPR_BY_2A,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_3_CODE_A) as APPR_BY_3A,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_1_CODE_B) as APPR_BY_1B,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_2_CODE_B) as APPR_BY_2B,
(select top 1 concat(title,' ',empfirstname,' ',EMPLASTNAME) from EMPLOYEEMASTER where empcode=dg.APPR_3_CODE_B) as APPR_BY_3B
FROM DIG_GP dg
INNER JOIN EmployeeMaster em ON em.EmpCode collate database_default = dg.EmpCode collate database_default
WHERE CAST(dg.REQ_DATE AS DATE) = CAST(GETDATE() AS DATE)
AND FINAL_STAT = 'Y'
) as h
WHERE Location ${locationFilter}
ORDER BY utd desc`;
const result = await sequelize.query(query);
return res.status(200).send({
Status: true,
Message: "Success (Old Logic)",
Result: result[0],
});
}
} catch (e) {
console.error(e);
res.status(500).send({ Status: false, Message: "Server Error" });
} finally {
if (sequelize) await sequelize.close();
}
};







exports.gatePassInOut = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);

  try {
    const isLatest = req.query.isLatest == 1 ? 1 : 0;
    const UTD = req.query.UTD;
    const candCode = req.query.GEL_EMPCODE;
    const TYPE = req.query.TYPE;
    console.log(req.query)

    let result;

    // =================================================
    // 🔥 NEW LOGIC (UPPER ONE — COMPLEX BUSINESS RULES)
    // =================================================
    // if (isLatest === 1) {

    let resultData = await sequelize.query(
      `select RETURN_STAT,GP_TYPE from dig_gp where utd=${UTD}`
    );

    let rows = resultData[0];
    let returnStat = rows.length > 0 ? rows[0].RETURN_STAT : 0;
    let GPType = rows.length > 0 ? rows[0].GP_TYPE : 0;

    if (TYPE == "IN") {
      result = await sequelize.query(`
      update DIG_GP
      set ACT_IN_TIME = getdate(),
          IN_BY = '${candCode}',
          IS_ACTIVE = 0
      where utd ='${UTD}' AND ACT_IN_TIME IS NULL
    `);

      // ===== Naya block: employee ke phone ko silent FCM bhejo taaki trip auto-end ho =====
      // try {
      //   const gpRows = await sequelize.query(
      //     `SELECT EMPCODE FROM DIG_GP WHERE UTD = ${UTD}`
      //   );
      //   const employeeCode = gpRows[0] && gpRows[0].length > 0 ? gpRows[0][0].EMPCODE : null;

      //   if (employeeCode) {
      //     const tokenRows = await sequelize.query(
      //       `SELECT FCM_TockenId FROM EMPLOYEEMASTER WHERE EMPCODE = '${employeeCode}'`
      //     );
      //     const fcmToken = tokenRows[0] && tokenRows[0].length > 0 ? tokenRows[0][0].FCM_TockenId : null;

      //     if (fcmToken) {
      //       // IMPORTANT: "notification" block jaan-boojh kar NAHI bheja - agar bheja to
      //       // background/killed app me Android system tray khud handle kar leta hai aur
      //       // onMessageReceived() tab tak nahi chalta jab tak user tap na kare. Data-only
      //       // message hamesha turant onMessageReceived() tak pahunchta hai, bina tap ke.
      //       const message = {
      //         token: fcmToken,
      //         data: {
      //           type: "GATEPASS_TRIP_END",
      //           utd: String(UTD),
      //         },
      //         android: {
      //           priority: "high",
      //         },
      //       };
      //       const fcmResult = await sendNotification(message);
      //       console.log("GATEPASS_TRIP_END FCM sent:", fcmResult);
      //     } else {
      //       console.warn("No FCM token found for employee:", employeeCode);
      //     }
      //   }
      // } catch (fcmErr) {
      //   // FCM failure isse gate-pass ki asli IN-marking ko fail nahi karni chahiye -
      //   // wo already upar successfully ho chuki hai. Sirf log karo.
      //   console.error("Error sending GATEPASS_TRIP_END FCM:", fcmErr.message);
      // }
    } else if (TYPE == "OUT") {

      if (returnStat == 0 && GPType != 2) {
        result = await sequelize.query(`
            update DIG_GP
            set ACT_OUT_TIME = getdate(),
                OUT_BY = '${candCode}',
                IS_ACTIVE = 0
            where utd ='${UTD}' AND ACT_OUT_TIME IS NULL
          `);
      } else {
        result = await sequelize.query(`
            update DIG_GP
            set ACT_OUT_TIME = getdate(),
                OUT_BY = '${candCode}'
            where utd ='${UTD}' AND ACT_OUT_TIME IS NULL
          `);
      }
    }

    // }
    // =================================================
    // 🧓 OLD LOGIC (LOWER SIMPLE ONE)
    // =================================================
    // else {

    //   if (TYPE == "IN") {
    //     result = await sequelize.query(
    //       `update DIG_GP
    //        set ACT_IN_TIME = getdate(), APPR_1_CODE_B = '${candCode}'
    //        where utd ='${UTD}' AND ACT_IN_TIME IS NULL`
    //     );
    //   } else if (TYPE == "OUT") {
    //     result = await sequelize.query(
    //       `update DIG_GP
    //        set ACT_OUT_TIME = getdate(), APPR_2_CODE_B = '${candCode}'
    //        where utd ='${UTD}' AND ACT_OUT_TIME IS NULL`
    //     );
    //   }
    // }

    res.status(200).send({
      Status: true,
      Message: "Success",
      Result: result?.[0]?.[0] || null,
    });

  } catch (e) {
    console.error(e);
    res.status(500).send({
      Status: false,
      Message: "Error occurred while updating",
      Result: null,
    });
  } finally {
    if (sequelize) await sequelize.close();
  }
};