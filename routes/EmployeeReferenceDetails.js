const { dbname } = require("../utils/dbconfig");

exports.getEmpDetailsForTransfer = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const { EmpCode } = req.body;
    if (!EmpCode) {
      await sequelize.close();
      return res.status(400).send({ success: false, message: "EmpCode is required" });
    }

    // ✅ Get employee data
    const empData = await sequelize.query(
      `SELECT
         EMPCODE,
         EmpType,
         CASE
           WHEN EmpType = 1 THEN 'Regular'
           WHEN EmpType = 2 THEN 'Casual'
           WHEN EmpType = 3 THEN 'Apprentice'
           ELSE CAST(EmpType AS VARCHAR)
         END as EmpType_Name,
         EMPLOYEEDESIGNATION,
         MOBILE_NO,
         DIVISION,
         SECTION,
         LOCATION,
         CURRENTJOINDATE,
         EMPFIRSTNAME,
         EMPLASTNAME
       FROM EMPLOYEEMASTER
       WHERE EMPCODE = :EmpCode`,
      { replacements: { EmpCode }, type: sequelize.QueryTypes.SELECT }
    );

    if (!empData || empData.length === 0) {
      await sequelize.close();
      return res.status(200).send({ success: false, message: "No employee found for this code" });
    }

    const emp = empData[0];

    // ✅ Get Location Name (ONLY if numeric - FIX)
    let locationName = emp.LOCATION;
    if (emp.LOCATION && !isNaN(emp.LOCATION)) {
      const locData = await sequelize.query(
        `SELECT Godw_Name FROM Godown_Mst WHERE Godw_Code = :locCode`,
        { replacements: { locCode: emp.LOCATION }, type: sequelize.QueryTypes.SELECT }
      );
      if (locData && locData.length > 0) {
        locationName = locData[0].Godw_Name;
      }
    }

    // ✅ Get Department Name (ONLY if numeric - FIX)
    let deptName = emp.DIVISION;
    if (emp.DIVISION && !isNaN(emp.DIVISION)) {
      const deptData = await sequelize.query(
        `SELECT Misc_Name FROM Misc_Mst WHERE Misc_Code = :deptCode AND Misc_Type = 68`,
        { replacements: { deptCode: emp.DIVISION }, type: sequelize.QueryTypes.SELECT }
      );
      if (deptData && deptData.length > 0) {
        deptName = deptData[0].Misc_Name;
      }
    }

    // ✅ Get Section Name (ONLY if numeric - FIX)
    let sectionName = emp.SECTION;
    if (emp.SECTION && !isNaN(emp.SECTION)) {
      const secData = await sequelize.query(
        `SELECT Misc_Name FROM Misc_Mst WHERE Misc_Code = :secCode AND Misc_Type = 81`,
        { replacements: { secCode: emp.SECTION }, type: sequelize.QueryTypes.SELECT }
      );
      if (secData && secData.length > 0) {
        sectionName = secData[0].Misc_Name;
      }
    }

    // ✅ Dropdown options - NAME as Value
    const designationList = await sequelize.query(
      `SELECT DISTINCT EMPLOYEEDESIGNATION as value, EMPLOYEEDESIGNATION as label
       FROM EMPLOYEEMASTER WHERE EMPLOYEEDESIGNATION IS NOT NULL`,
      { type: sequelize.QueryTypes.SELECT }
    );
   
    const locationList = await sequelize.query(
      `SELECT Godw_Name as value, Godw_Name as label
       FROM Godown_Mst WHERE Export_Type < 3`,
      { type: sequelize.QueryTypes.SELECT }
    );
   
    const departmentList = await sequelize.query(
      `SELECT Misc_Name as value, Misc_Name as label
       FROM Misc_Mst WHERE Misc_Type = 68 AND Export_Type < 3`,
      { type: sequelize.QueryTypes.SELECT }
    );
   
    const sectionList = await sequelize.query(
      `SELECT Misc_Name as value, Misc_Name as label
       FROM Misc_Mst WHERE Misc_Type = 81 AND Export_Type < 3`,
      { type: sequelize.QueryTypes.SELECT }
    );

    await sequelize.close();

    return res.status(200).send({
      success: true,
      basicInfo: {
        Emp_Code: emp.EMPCODE,
        Emp_Name: `${emp.EMPFIRSTNAME || ''} ${emp.EMPLASTNAME || ''}`.trim(),
        Designation: emp.EMPLOYEEDESIGNATION,
        Location: locationName,        // ✅ Name
        Department: deptName,           // ✅ Name
        Section: sectionName,           // ✅ Name
        DOJ: emp.CURRENTJOINDATE,
        Mobile_No: emp.MOBILE_NO,
        Emp_Type: emp.EmpType_Name,     // ✅ Name (Regular/Casual/Apprentice)
      },
      dropdowns: {
        designation: designationList,
        location: locationList,
        department: departmentList,
        section: sectionList,
      },
    });
  } catch (error) {
    await sequelize?.close();
    console.log("Error in getEmpDetailsForTransfer:", error);
    return res.status(500).send({ success: false, message: "Internal Server Error" });
  }
};

exports.saveEmpTransfer = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  const t = await sequelize.transaction();
  try {
    const {
      EmpCode,
      Prev_Designation, Prev_Location, Prev_Department, Prev_Section,
      New_Designation, New_Location, New_Department, New_Section,
      Changed_By: bodyChangedBy,
    } = req.body;
 const Changed_By =
  req.body?.Changed_By?.toString().trim() ||
  req.headers?.name?.toString().trim()
    if (!EmpCode || !New_Designation || !New_Location || !New_Department || !New_Section) {
      await t.rollback();
      await sequelize.close();
      return res.status(400).send({ success: false, message: "All fields are required" });
    }

    // ✅ SIRF Emp_Transfer_Log me save karo - EMPLOYEEMASTER me KUCH CHANGE NAHI
    await sequelize.query(
      `INSERT INTO Emp_Transfer_Log
        (Emp_Code, Prev_Designation, Prev_Location, Prev_Department, Prev_Section,
         New_Designation, New_Location, New_Department, New_Section, Changed_By, Changed_On)
       VALUES
        (:EmpCode, :Prev_Designation, :Prev_Location, :Prev_Department, :Prev_Section,
         :New_Designation, :New_Location, :New_Department, :New_Section, :Changed_By, GETDATE())`,
      {
        replacements: {
          EmpCode, Prev_Designation, Prev_Location, Prev_Department, Prev_Section,
          New_Designation, New_Location, New_Department, New_Section, Changed_By,
        },
        transaction: t,
      }
    );

    //  REMOVE: EMPLOYEEMASTER update
    // await sequelize.query(
    //   `UPDATE EMPLOYEEMASTER
    //    SET EMPLOYEEDESIGNATION = :New_Designation,
    //        LOCATION = :New_Location,
    //        DIVISION = :New_Department,
    //        SECTION = :New_Section
    //    WHERE EMPCODE = :EmpCode`,
    //   {
    //     replacements: { New_Designation, New_Location, New_Department, New_Section, EmpCode },
    //     transaction: t,
    //   }
    // );

    await t.commit();
    await sequelize.close();
    return res.status(200).send({ success: true, message: "Transfer saved successfully" });
  } catch (error) {
    await t.rollback();
    await sequelize?.close();
    console.log("Error in saveEmpTransfer:", error);
    return res.status(500).send({ success: false, message: "Internal Server Error" });
  }
};

exports.getEmpTransferHistory = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const { EmpCode } = req.body;

    // ========== ALL EMPLOYEES HISTORY (Agar EmpCode nahi diya) ==========
    if (!EmpCode) {
      const history = await sequelize.query(
        `SELECT * FROM Emp_Transfer_Log ORDER BY Changed_On DESC`,
        { type: sequelize.QueryTypes.SELECT }
      );

      const formattedHistory = [];
      for (const h of history) {
        let prevLocName = h.Prev_Location;
        let newLocName = h.New_Location;
        let prevDeptName = h.Prev_Department;
        let newDeptName = h.New_Department;
        let prevSecName = h.Prev_Section;
        let newSecName = h.New_Section;

        if (h.Prev_Location && !isNaN(h.Prev_Location)) {
          const locData = await sequelize.query(
            `SELECT Godw_Name FROM Godown_Mst WHERE Godw_Code = :code`,
            { replacements: { code: h.Prev_Location }, type: sequelize.QueryTypes.SELECT }
          );
          if (locData && locData.length > 0) prevLocName = locData[0].Godw_Name;
        }

        if (h.New_Location && !isNaN(h.New_Location)) {
          const locData = await sequelize.query(
            `SELECT Godw_Name FROM Godown_Mst WHERE Godw_Code = :code`,
            { replacements: { code: h.New_Location }, type: sequelize.QueryTypes.SELECT }
          );
          if (locData && locData.length > 0) newLocName = locData[0].Godw_Name;
        }

        if (h.Prev_Department && !isNaN(h.Prev_Department)) {
          const deptData = await sequelize.query(
            `SELECT Misc_Name FROM Misc_Mst WHERE Misc_Code = :code AND Misc_Type = 68`,
            { replacements: { code: h.Prev_Department }, type: sequelize.QueryTypes.SELECT }
          );
          if (deptData && deptData.length > 0) prevDeptName = deptData[0].Misc_Name;
        }

        if (h.New_Department && !isNaN(h.New_Department)) {
          const deptData = await sequelize.query(
            `SELECT Misc_Name FROM Misc_Mst WHERE Misc_Code = :code AND Misc_Type = 68`,
            { replacements: { code: h.New_Department }, type: sequelize.QueryTypes.SELECT }
          );
          if (deptData && deptData.length > 0) newDeptName = deptData[0].Misc_Name;
        }

        if (h.Prev_Section && !isNaN(h.Prev_Section)) {
          const secData = await sequelize.query(
            `SELECT Misc_Name FROM Misc_Mst WHERE Misc_Code = :code AND Misc_Type = 81`,
            { replacements: { code: h.Prev_Section }, type: sequelize.QueryTypes.SELECT }
          );
          if (secData && secData.length > 0) prevSecName = secData[0].Misc_Name;
        }

        if (h.New_Section && !isNaN(h.New_Section)) {
          const secData = await sequelize.query(
            `SELECT Misc_Name FROM Misc_Mst WHERE Misc_Code = :code AND Misc_Type = 81`,
            { replacements: { code: h.New_Section }, type: sequelize.QueryTypes.SELECT }
          );
          if (secData && secData.length > 0) newSecName = secData[0].Misc_Name;
        }

        formattedHistory.push({
          ...h,
          Prev_Location: prevLocName,
          New_Location: newLocName,
          Prev_Department: prevDeptName,
          New_Department: newDeptName,
          Prev_Section: prevSecName,
          New_Section: newSecName,
        });
      }

      await sequelize.close();
      return res.status(200).send({
        success: true,
        history: formattedHistory
      });
    }

    // ========== SINGLE EMPLOYEE HISTORY (Agar EmpCode diya) ==========
    const empData = await sequelize.query(
      `SELECT
         EMPCODE,
         EmpType,
         CASE
           WHEN EmpType = 1 THEN 'Regular'
           WHEN EmpType = 2 THEN 'Casual'
           WHEN EmpType = 3 THEN 'Apprentice'
           ELSE CAST(EmpType AS VARCHAR)
         END as EmpType_Name,
         EMPLOYEEDESIGNATION,
         MOBILE_NO,
         DIVISION,
         SECTION,
         LOCATION,
         CURRENTJOINDATE,
         EMPFIRSTNAME,
         EMPLASTNAME
       FROM EMPLOYEEMASTER WHERE EMPCODE = :EmpCode`,
      { replacements: { EmpCode }, type: sequelize.QueryTypes.SELECT }
    );

    if (!empData || empData.length === 0) {
      await sequelize.close();
      return res.status(200).send({ success: false, message: "No employee found" });
    }

    const emp = empData[0];

    // Get Location Name
    let locationName = emp.LOCATION;
    if (emp.LOCATION && !isNaN(emp.LOCATION)) {
      const locData = await sequelize.query(
        `SELECT Godw_Name FROM Godown_Mst WHERE Godw_Code = :locCode`,
        { replacements: { locCode: emp.LOCATION }, type: sequelize.QueryTypes.SELECT }
      );
      if (locData && locData.length > 0) locationName = locData[0].Godw_Name;
    }

    // Get Department Name
    let deptName = emp.DIVISION;
    if (emp.DIVISION && !isNaN(emp.DIVISION)) {
      const deptData = await sequelize.query(
        `SELECT Misc_Name FROM Misc_Mst WHERE Misc_Code = :deptCode AND Misc_Type = 68`,
        { replacements: { deptCode: emp.DIVISION }, type: sequelize.QueryTypes.SELECT }
      );
      if (deptData && deptData.length > 0) deptName = deptData[0].Misc_Name;
    }

    // Get Section Name
    let sectionName = emp.SECTION;
    if (emp.SECTION && !isNaN(emp.SECTION)) {
      const secData = await sequelize.query(
        `SELECT Misc_Name FROM Misc_Mst WHERE Misc_Code = :secCode AND Misc_Type = 81`,
        { replacements: { secCode: emp.SECTION }, type: sequelize.QueryTypes.SELECT }
      );
      if (secData && secData.length > 0) sectionName = secData[0].Misc_Name;
    }

    // Get Transfer History
    const history = await sequelize.query(
      `SELECT * FROM Emp_Transfer_Log WHERE Emp_Code = :EmpCode ORDER BY Changed_On DESC`,
      { replacements: { EmpCode }, type: sequelize.QueryTypes.SELECT }
    );

    // Convert Codes to Names
    const formattedHistory = [];
    for (const h of history) {
      let prevLocName = h.Prev_Location;
      let newLocName = h.New_Location;
      let prevDeptName = h.Prev_Department;
      let newDeptName = h.New_Department;
      let prevSecName = h.Prev_Section;
      let newSecName = h.New_Section;

      if (h.Prev_Location && !isNaN(h.Prev_Location)) {
        const locData = await sequelize.query(
          `SELECT Godw_Name FROM Godown_Mst WHERE Godw_Code = :code`,
          { replacements: { code: h.Prev_Location }, type: sequelize.QueryTypes.SELECT }
        );
        if (locData && locData.length > 0) prevLocName = locData[0].Godw_Name;
      }

      if (h.New_Location && !isNaN(h.New_Location)) {
        const locData = await sequelize.query(
          `SELECT Godw_Name FROM Godown_Mst WHERE Godw_Code = :code`,
          { replacements: { code: h.New_Location }, type: sequelize.QueryTypes.SELECT }
        );
        if (locData && locData.length > 0) newLocName = locData[0].Godw_Name;
      }

      if (h.Prev_Department && !isNaN(h.Prev_Department)) {
        const deptData = await sequelize.query(
          `SELECT Misc_Name FROM Misc_Mst WHERE Misc_Code = :code AND Misc_Type = 68`,
          { replacements: { code: h.Prev_Department }, type: sequelize.QueryTypes.SELECT }
        );
        if (deptData && deptData.length > 0) prevDeptName = deptData[0].Misc_Name;
      }

      if (h.New_Department && !isNaN(h.New_Department)) {
        const deptData = await sequelize.query(
          `SELECT Misc_Name FROM Misc_Mst WHERE Misc_Code = :code AND Misc_Type = 68`,
          { replacements: { code: h.New_Department }, type: sequelize.QueryTypes.SELECT }
        );
        if (deptData && deptData.length > 0) newDeptName = deptData[0].Misc_Name;
      }

      if (h.Prev_Section && !isNaN(h.Prev_Section)) {
        const secData = await sequelize.query(
          `SELECT Misc_Name FROM Misc_Mst WHERE Misc_Code = :code AND Misc_Type = 81`,
          { replacements: { code: h.Prev_Section }, type: sequelize.QueryTypes.SELECT }
        );
        if (secData && secData.length > 0) prevSecName = secData[0].Misc_Name;
      }

      if (h.New_Section && !isNaN(h.New_Section)) {
        const secData = await sequelize.query(
          `SELECT Misc_Name FROM Misc_Mst WHERE Misc_Code = :code AND Misc_Type = 81`,
          { replacements: { code: h.New_Section }, type: sequelize.QueryTypes.SELECT }
        );
        if (secData && secData.length > 0) newSecName = secData[0].Misc_Name;
      }

      formattedHistory.push({
        ...h,
        Prev_Location: prevLocName,
        New_Location: newLocName,
        Prev_Department: prevDeptName,
        New_Department: newDeptName,
        Prev_Section: prevSecName,
        New_Section: newSecName,
      });
    }

    await sequelize.close();

    return res.status(200).send({
      success: true,
      basicInfo: {
        Emp_Code: emp.EMPCODE,
        Emp_Name: `${emp.EMPFIRSTNAME || ''} ${emp.EMPLASTNAME || ''}`.trim(),
        Designation: emp.EMPLOYEEDESIGNATION,
        Location: locationName,
        Department: deptName,
        Section: sectionName,
        DOJ: emp.CURRENTJOINDATE,
        Mobile_No: emp.MOBILE_NO,
        Emp_Type: emp.EmpType_Name,
      },
      history: formattedHistory
    });
  } catch (error) {
    await sequelize?.close();
    console.log("Error in getEmpTransferHistory:", error);
    return res.status(500).send({ success: false, message: "Internal Server Error" });
  }
};