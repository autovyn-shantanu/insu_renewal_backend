const { DataTypes, UUIDV4 } = require("sequelize");
const { _DOC_UPLOAD } = require("../models/DocUpload");
const { _EmpDocs } = require("../models/EmpDocs");
const { dbname } = require("../utils/dbconfig");
const path = require("path");
const FormData = require("form-data");
const axios = require('axios');
const { FILE_UPLOAD_BASE_URL } = require("../config/envConfig");




async function uploadImages(
  files,
  Comp_Code,
  Created_by,
  keywords,
  RefId,
  DocType,
  EmpCode,
  filepath,
  srno
) {
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error("No document files received.");
  }

  const toArray = (value, count) => {
    if (Array.isArray(value)) return value;

    if (value === undefined || value === null || value === "") {
      return Array(count).fill("");
    }

    if (typeof value === "string") {
      try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) return parsed;
      } catch (_) {}
    }

    return Array(count).fill(value);
  };

  const keywordList = toArray(keywords, files.length);
  const srnoList = toArray(srno, files.length);

  return Promise.all(
    files.map(async (file, index) => {
      if (!file.buffer) {
        throw new Error(`File buffer missing: ${file.originalname}`);
      }

      // Keywords should contain the full name, e.g. PROFILE PHOTO.
      const keyword = String(keywordList[index] ?? "").trim();

      // SRNO must contain a numeric value, e.g. 1, 2, 3.
      const sequence = Number(srnoList[index]);

      if (!keyword) {
        throw new Error(
          `Keyword is missing for ${file.originalname}.`
        );
      }

      if (!Number.isInteger(sequence) || sequence < 1) {
        throw new Error(
          `Invalid SRNO for ${file.originalname}.`
        );
      }

      const customPath = `${Comp_Code}/${filepath || "Documents"}/`;
      const ext = path.extname(file.originalname);
      const fileName = `${UUIDV4()}${ext}`;

      const formData = new FormData();

      formData.append("photo", file.buffer, {
        filename: fileName,
        contentType: file.mimetype,
      });

      formData.append("customPath", customPath);

      const response = await axios.post(
        `${FILE_UPLOAD_BASE_URL}/upload-photo`,
        formData,
        {
          headers: formData.getHeaders(),
          timeout: 60000,
          maxBodyLength: Infinity,
        }
      );

      if (response.status < 200 || response.status >= 300) {
        throw new Error(
          `File upload failed: ${file.originalname}`
        );
      }

      return {
        SRNO: sequence,
        EmpCode,
        UploadedBy: Created_by,
        OriginalName: file.originalname,
        Keywords: keyword,
        RefId: RefId || null,
        DocType: DocType || null,
        SMBPath: `${customPath}${fileName}`,
        SrNo: sequence,
      };
    })
  );
}


/* =========================================================
   SAVE DOCUMENTS
========================================================= */

exports.save = async function (req, res) {
 
  const sequelize = await dbname(req, req.headers.compcode);

  const t = await sequelize.transaction();

  const EmpDocs = await _EmpDocs(sequelize, DataTypes);
  try {
    console.log("Received files:", req.body);
    const TranId = req.body.tran_id;
    const EMP_DOCS_data = await uploadImages(
      req.files,
      req.headers.compcode.split("-")[0].toUpperCase(),
      req.body.EmpCode,
      req.body.keywords,
      req.body.refId,
      req.body.doc_type,
      req.body.EmpCode,
      req.body.Misc_Abbr,
      req.body.SRNO
    );

    const Table_Name = req.body.Table_Name;

    // const EMP_DOCS_with_export_type = EMP_DOCS_data.map((doc) => ({
    //   ...doc,
    //   Export_Type: 1,
    //   TableField: TranId || null,
    // }));

    // const DocManage = await _DocManage(sequelize, DataTypes);
    const DocUpload = await _DOC_UPLOAD(sequelize, DataTypes);

    // const storeddata = await DocManage.bulkCreate(EMP_DOCS_with_export_type, {
    //   transaction: t,
    //   return: true,
    // });

 console.log("Table_Name:", req.body.Table_Name);
console.log("EmpDocs model:", typeof EmpDocs);


if (Table_Name === "EMPLOYEEMASTER") {
  for (const data of EMP_DOCS_data) {
    const empDocData = {
      EMP_CODE: data.EmpCode,
      DOC_NAME: data.OriginalName,
      DOC_PATH: data.SMBPath,
      columndoc_type: "EMPLOYEE",
      Created_Date: new Date(),
      Seq_No: data.SRNO,
      export_type: 1,
    };

    const [record, created] = await EmpDocs.findOrCreate({
      where: {
        EMP_CODE: empDocData.EMP_CODE,
        Seq_No: empDocData.Seq_No,
        columndoc_type: empDocData.columndoc_type,
      },
      defaults: empDocData,
      transaction: t,
    });

    console.log(record, created, "record, created");

    if (!created) {
      await record.update(
        {
          DOC_NAME: empDocData.DOC_NAME,
          DOC_PATH: empDocData.DOC_PATH,
        },
        {
          transaction: t,
        }
      );
    }
  }
}



    if (Table_Name !== "DOC_MANAGE") {
      let DocUploaddata = [];
      for (let object of EMP_DOCS_data) {
        console.log(object, "object")
        console.log(object.Keywords, "object.Keywords")
        let obj = {
          Doc_Type: req.body.Misc_Abbr,
          TRAN_ID: TranId || null,
          SRNO: object.SrNo,
          path: object.SMBPath,
          File_Name: object.OriginalName,
          User_Name: object.EmpCode,
          Upload_Date: new Date().toISOString(),
          Export_Type: 1,
          Keywords: object.Keywords,
        };
        console.log(obj, "obj")
        DocUploaddata.push(obj);
      }

      console.log(DocUploaddata, "doc");
      await DocUpload.bulkCreate(DocUploaddata, {
        transaction: t,
      });
    }

    await t.commit();

    return res.status(200).send({
      Status: "true",
      Result: {},
      Message: "Uploaded Successfully",
      Query: "",
    });
  } catch (error) {
  await t.rollback();

  console.error("Error in save API:", error);
  console.error("Error stack:", error.stack);

  let message = "Masters Not found";

  if (
    error.name === "SequelizeDatabaseError" &&
    error.message.includes("Invalid column name")
  ) {
    message = "Database column error: Please check column mappings.";
  } else if (
    error.name === "SequelizeDatabaseError" &&
    error.message.includes("Invalid object name")
  ) {
    message = "Database table error: Please check table name mapping.";
  } else if (error.message.includes("Cannot read properties")) {
    message = "Data mapping error: Field not found in input or response.";
  }

  return res.status(500).send({
    success: false,
    message,
    error: error.message,
  });
} finally {
  await sequelize.close();
}
}
