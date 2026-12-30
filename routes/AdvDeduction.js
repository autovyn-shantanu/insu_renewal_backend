const { dbname } = require("../utils/dbconfig");

exports.cancle = async function (req, res) {
  let sequelize
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const tran_id = req.body.UTD;
    console.log(`select APPR_1_STATUS from Advance_Mst where utd='${tran_id}'`)
    const result = await sequelize.query(
      `select APPR_1_STATUS from Advance_Mst where utd='${tran_id}'`
    );

    const status = result[0][0].APPR_1_STATUS;
    if (status == null || status == 0) {
      await sequelize.query(`delete from Advance_Mst where utd='${tran_id}'`);
      await sequelize.query(
        `delete from Advance_Dtl where tran_id='${tran_id}'`
      );
      res.status(200).send({
        status:true,
        message:"loan request cancle successfully",
        data:result
      });
    } else {
      res.status(404).send("cannot Cancle Request");
    }
  } catch (e) {
    console.log(e);
    return res.status(500).send({
      Status: false,
      Message: e?.message || "Internal Server Error",
     
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};






exports.insertData = async function (req, res) {
  let sequelize;
  try {

    const advanceMst = req.body.AdvanceMst;
    const advanceDtl = req.body.AdvanceDtl;
    sequelize = await dbname(req, req.headers.compcode);
    const empCodeToCheck = advanceMst.OnBehalfEmpCode;
    const incomingTenure = Number(advanceMst.TENURE_MONTH);

    // basic safety check
    if (!incomingTenure || incomingTenure <= 0) {
      return res.status(400).json({
        status: false,
        message: "Invalid TENURE_MONTH"
      });
    }

    // fetch allowed tenure from comp_keydata
    const [tenureResult] = await sequelize.query(`
  SELECT ISNULL(SET_TENURE_MONTH, 6)  AS SET_TENURE_MONTH FROM comp_keydata
`);

    const maxTenure = Number(tenureResult[0]?.SET_TENURE_MONTH);

    // comparison
    if (incomingTenure > maxTenure) {
      return res.status(400).json({
        status: false,
        message: `Tenure cannot exceed ${maxTenure} months`
      });
    }

    const [installmentCheck] = await sequelize.query(`
  SELECT
      CASE
          WHEN EXISTS (
              SELECT 1
              FROM SALARYFILE sf1
              LEFT JOIN EMP_DED ed1
                ON ed1.Emp_Id = sf1.Emp_Code
               AND ed1.Mnth = sf1.SalMnth
               AND ed1.Yr = sf1.SalYear
               AND ed1.Ded_Type = 11
              WHERE sf1.Emp_Code = '${empCodeToCheck}'
                AND (
                     ISNULL(sf1.LOAN, 0) <> ISNULL(ed1.Ded_Amt, 0)
                     OR sf1.LOAN < 0
                    )
          )
          THEN 1
          ELSE 0
      END AS INSTALLMENT_NOT_GIVEN
`);

    if (installmentCheck[0].INSTALLMENT_NOT_GIVEN == 1) {
      return res.status(400).json({
        status: false,
        message: "Previous loan installment not fully paid. New loan cannot be raised."
      });
    }

    const result = await sequelize.query(`
    SELECT EMPCODE from user_tbl
    WHERE User_Code = ${advanceMst.user_code}
    AND
    Module_Code = 10 AND Export_Type = 1`);
    const result1 = await sequelize.query(
      `Select EMPCODE,SRNO,location,Reporting_1,Reporting_2,Reporting_3 from EMPLOYEEMASTER where EMPCODE = '${result[0][0].EMPCODE}' and export_type<3`
    );
    const EMPCODE = result[0][0].EMPCODE;
    const SRNO = result1[0][0].SRNO;
    const LOC_CODE = advanceMst.LOC_CODE ? `'${advanceMst.LOC_CODE}'` : null;
    const TRAN_TYPE = advanceMst.TRAN_TYPE ? `'${advanceMst.TRAN_TYPE}'` : null;
    const REQ_AMOUNT = advanceMst.REQ_AMOUNT ? `'${advanceMst.REQ_AMOUNT}'` : null;
    const TENURE_MONTH = advanceMst.TENURE_MONTH ? `'${advanceMst.TENURE_MONTH}'` : null;
    const REPAYMENT_START_DATE = advanceMst.REPAYMENT_START_DATE ? `'${advanceMst.REPAYMENT_START_DATE}'` : null;
    const Reason = advanceMst.Reason ? `'${advanceMst.Reason}'` : null;
    const OnBehalfEmpCode = advanceMst.OnBehalfEmpCode ? `'${advanceMst.OnBehalfEmpCode}'` : null;
    const MobileNo = advanceMst.MobileNo ? `'${advanceMst.MobileNo}'` : null;
    const Designation = advanceMst.Designation ? `'${advanceMst.Designation}'` : null;
    const Emp_Location = advanceMst.Emp_Location ? `'${advanceMst.Emp_Location}'` : null;


    await sequelize.query(`
    INSERT into Advance_Mst
    (EMPCODE,SRNO,TRAN_TYPE,REQ_AMOUNT,TENURE_MONTH,
    REPAYMENT_START_DATE,
    LOC_CODE, CREATED_BY,Reason, OnBehalfEmpCode, MobileNo, Designation, Emp_Location)
    values
    ('${EMPCODE}',${SRNO},${TRAN_TYPE},${REQ_AMOUNT},${TENURE_MONTH},
    ${REPAYMENT_START_DATE},
    ${LOC_CODE},${advanceMst.user_code},${Reason}, ${OnBehalfEmpCode}, ${MobileNo}, ${Designation}, ${Emp_Location})`);

    const AdvDtl_Tran_id = await sequelize.query(
      `SELECT top 1 Utd
      FROM advance_mst
      WHERE empcode = '${EMPCODE}'
        AND REQ_AMOUNT=${REQ_AMOUNT}
        AND TRAN_TYPE = ${TRAN_TYPE} order by Utd desc
      `
    );

    for (let i = 0; i < advanceDtl.length; i++) {
      console.log(`insert into advance_dtl (Tran_id,ino,inst_date,inst_amt,Rem_Bal,PYMT_Recvd,created_by)
      values ('${AdvDtl_Tran_id[0][0].Utd}',${advanceDtl[i].INO},'${advanceDtl[i].INST_DATE}','${advanceDtl[i].INST_AMT}','${advanceDtl[i].REM_BAL}','${advanceDtl[0].PYMT_RECVD}','${advanceMst.user_code}')`);
      await sequelize.query(`insert into advance_dtl (Tran_id,ino,inst_date,inst_amt,Rem_Bal,PYMT_Recvd,created_by)
        values ('${AdvDtl_Tran_id[0][0].Utd}',${advanceDtl[i].INO},'${advanceDtl[i].INST_DATE}','${advanceDtl[i].INST_AMT}','${advanceDtl[i].REM_BAL}','${advanceDtl[0].PYMT_RECVD}','${advanceMst.user_code}')`);
    }

    res.status(200).send({
      status:true,
      message:"request generate successfully",
      data:result

    });
  } catch (err) {
    console.log(err);
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};




exports.LoanRequest = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    
    console.log(`select top 1 Gross_Salary from SALARYSTRUCTURE where emp_code = '${req.query.Empcode}' and ISNULL(Export_Type, 0) <3`)
    const gross_salary =
      await sequelize.query(`select top 1 Gross_Salary from SALARYSTRUCTURE where emp_code = '${req.query.Empcode}' and ISNULL(Export_Type, 0) <3`);

    const allreq =
      await sequelize.query(`SELECT UTD,REQUEST_DATE,REQ_AMOUNT,SANC_AMOUNT,
    CASE
        WHEN APPR_1_STATUS IS NULL THEN 'Pending at Approver 1'
        WHEN APPR_1_STATUS = 2 THEN 'Rejected by Approver 1'
        WHEN APPR_2_STATUS IS NULL THEN 'Pending at Approver 2'
        WHEN APPR_2_STATUS = 2 THEN 'Rejected by Approver 2'
        WHEN APPR_3_STATUS IS NULL THEN 'Pending at Approver 3'
        WHEN APPR_3_STATUS = 2 THEN 'Rejected by Approver 3'
        WHEN FINAL_APPRV = 1 THEN 'Approved'
    END AS Status
FROM Advance_Mst
WHERE EMPCODE = (SELECT top 1 EMPCODE from user_tbl
  WHERE User_Code = ${req.query.user_code}
  AND
  Module_Code = 10 AND Export_Type <3) order by REQUEST_DATE desc;`);

    const LASTWOR_DATE =
      await sequelize.query(`select LASTWOR_DATE from EMPLOYEEMASTER where empcode= (SELECT top 1 EMPCODE from user_tbl
    WHERE User_Code = ${req.query.user_code}
    AND
    Module_Code = 10 AND Export_Type <3);`);

    const result = await sequelize.query(`
    SELECT EMPCODE from user_tbl
    WHERE User_Code = ${req.query.user_code}
    AND
    Module_Code = 10 AND Export_Type = 1`);


    const getApprovelNameQuery = `
SELECT
    CASE
        WHEN a.approver1_A IS NOT NULL AND a.approver1_A <> ''
        THEN CONCAT(e1.EMPFIRSTNAME, ' (', a.approver1_A, ')')
        ELSE ''
    END AS Approver1,

    CASE
        WHEN a.approver2_A IS NOT NULL AND a.approver2_A <> ''
        THEN CONCAT(e2.EMPFIRSTNAME, ' (', a.approver2_A, ')')
        ELSE ''
    END AS Approver2,

    CASE
        WHEN a.approver3_A IS NOT NULL AND a.approver3_A <> ''
        THEN CONCAT(e3.EMPFIRSTNAME, ' (', a.approver3_A, ')')
        ELSE ''
    END AS Approver3
FROM Approval_Matrix a
LEFT JOIN EmployeeMaster e1 ON e1.EmpCode = a.approver1_A
LEFT JOIN EmployeeMaster e2 ON e2.EmpCode = a.approver2_A
LEFT JOIN EmployeeMaster e3 ON e3.EmpCode = a.approver3_A
WHERE a.module_code = :module_code
  AND a.empcode = :empcode;

`;

    const [getApprovelNameResult] = await sequelize.query(
      getApprovelNameQuery,
      {
        replacements: {
          module_code: 'loan',
          empcode: result[0][0].EMPCODE
        }
      }
    );

    console.log(getApprovelNameResult, "getApprovelNameResult");


    res.status(200).send({
      allreq: allreq[0],
      gross_salary: gross_salary[0][0] ? gross_salary[0][0].Gross_Salary : null,
      data: LASTWOR_DATE[0],
      rep1: getApprovelNameResult[0].Approver1,
      rep2: getApprovelNameResult[0].Approver2,
      rep3: getApprovelNameResult[0].Approver3,

    });
   } catch (e) {
    console.log(e);
    return res.status(500).send({
      Status: false,
      Message: e?.message || "Internal Server Error",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};





