const { dbname } = require("../utils/dbconfig");

exports.PreviewCompOff = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    console.log(req.headers.compcode, "req.headers.compcode")
    const { empCode, locations } = req.body; // locations: array of location codes (optional)
    const data = await getCompOffEligibleData(sequelize, null, {
      empCodeFilter: empCode || null,
      locationFilter: Array.isArray(locations) ? locations : []
    });
    res.status(200).send({ Status: true, Result: data });
  } catch (error) {
    res.status(500).send({ Status: false, Message: error.message });
  } finally {
    if (sequelize) await sequelize.close();
  }
};



async function getCompOffEligibleData(
  sequelize,
  transaction,
  {
    empCodeFilter = null,
    locationFilter = []
  } = {}
) {
//   const {
//     customMonth,
//     customYear,
//     fromDate,
//     toDate
//   } = await getCurrentCustomMonth(sequelize, transaction);

  const fromDate = "2026-06-01";
  const toDate   = "2026-06-30";
  const customMonth = "June";
  const customYear = 2026;

  const [keyRows] = await sequelize.query(
    `SELECT CO_FULL_HOUR, CO_HALF_HOURS FROM COMP_KEYDATA`,
    { transaction }
  );

  const coFullHour = parseFloat(keyRows[0]?.CO_FULL_HOUR);
  const coHalfHour = parseFloat(keyRows[0]?.CO_HALF_HOURS);

  if (!coFullHour || !coHalfHour) {
    throw new Error(
      "CO_FULL_HOUR / CO_HALF_HOURS not configured in COMP_KEYDATA"
    );
  }

  // =====================================================
  // EMPLOYEE FILTER
  // =====================================================

  const normalizedEmpCodes = Array.isArray(empCodeFilter)
    ? empCodeFilter
      .filter(
        x =>
          x !== null &&
          x !== undefined &&
          String(x).trim() !== ""
      )
      .map(x => String(x).trim())
    : String(empCodeFilter || "")
      .split(",")
      .map(x => x.trim())
      .filter(Boolean);

  const whereEmp = normalizedEmpCodes.length
    ? `AND RTRIM(a.EMP_CODE) IN (${normalizedEmpCodes
      .map(code => `'${code.replace(/'/g, "''")}'`)
      .join(",")})`
    : "";

  // =====================================================
  // LOCATION FILTER
  // =====================================================

  const normalizedLocations = Array.isArray(locationFilter)
    ? locationFilter
      .filter(
        x =>
          x !== null &&
          x !== undefined &&
          String(x).trim() !== ""
      )
      .map(x => Number(x))
      .filter(x => !Number.isNaN(x))
    : [];

  const whereLoc = normalizedLocations.length
    ? `AND e.LOCATION IN (${normalizedLocations.join(",")})`
    : "";


  const replacements = {
    fromDate,
    toDate,
    coFullHour,
    coHalfHour,
    empCodeFilter
  };



  const [dayRows] = await sequelize.query(
    `
  SELECT
      a.EMP_CODE,
      CONCAT(e.EMPFIRSTNAME, ' ', e.EMPLASTNAME) AS EMPNAME,
      e.LOCATION,
      CAST(a.DATEOFFICE AS DATE) AS WorkDate,
      a.HOURSWORKED,
      CASE
        WHEN a.HOURSWORKED >= :coFullHour THEN 1
        WHEN a.HOURSWORKED >= :coHalfHour THEN 0.5
        ELSE 0
      END AS DayCO

  FROM attendancetable a

  INNER JOIN EMPLOYEEMASTER e
      ON RTRIM(e.EMPCODE) = RTRIM(a.EMP_CODE)

  WHERE CAST(a.DATEOFFICE AS DATE) BETWEEN :fromDate AND :toDate
    AND RTRIM(a.STATUS) = 'WO'

    AND a.HOURSWORKED IS NOT NULL
    AND a.HOURSWORKED > 0

    ${whereEmp}
    ${whereLoc}

  ORDER BY
      a.EMP_CODE,
      WorkDate
  `,
    {
      replacements,

      transaction
    }
  );



  const empMap = {};

  for (const row of dayRows) {
    if (Number(row.DayCO) <= 0) {
      continue;
    }

    const empCode = String(row.EMP_CODE).trim();

    if (!empMap[empCode]) {
      empMap[empCode] = {
        empCode,
        empName: String(row.EMPNAME || "").trim(),
        location: row.LOCATION,
        totalCO: 0,
        dates: []
      };
    }

    empMap[empCode].totalCO += Number(row.DayCO);

    const workDate = row.WorkDate
      ? String(row.WorkDate).substring(0, 10)
      : null;

    empMap[empCode].dates.push({
      date: workDate,
      hoursWorked: Number(row.HOURSWORKED),
      coValue: Number(row.DayCO)
    });
  }

  const employees = Object.values(empMap);

  console.log("\n========== EMPLOYEE CO ==========");

  employees.forEach(emp => {
    console.log({
      empCode: emp.empCode,
      empName: emp.empName,
      location: emp.location,
      totalCO: emp.totalCO,
      dates: emp.dates
    });
  });

  console.log("==================================\n");

  return {
    customMonth,
    customYear,
    fromDate,
    toDate,
    coFullHour,
    coHalfHour,
    employees
  };
}