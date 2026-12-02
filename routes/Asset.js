const { dbname } = require("../utils/dbconfig");

exports.EmployeeData = async function (req, res) {
  let sequelize
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const EmpCode = req.body.EmpCode;

    const res1 = await sequelize.query(
      `select mobile_no,CORPORATEMAILID,EMPLOYEEDESIGNATION,(select top 1 Misc_name from Misc_Mst where misc_code=LOCATION and Misc_Type=85 and Export_Type<3)as EMPLOCATION
from EMPLOYEEMASTER where empcode = '${EmpCode}'`
    );

    const DocumentNo =
      await sequelize.query(`SELECT CAST(ISNULL(MAX(tran_id) + 1, 1) AS VARCHAR) AS DocumentNo
    FROM Product_Issue;`);

    console.log(DocumentNo, "DocumentNo");
    res.status(200).send({
      res1: res1[0][0],
      DocumentNo: DocumentNo[0][0].DocumentNo,
    });
  } catch (err) {
    console.log(err);
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};