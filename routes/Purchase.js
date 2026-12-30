const { QueryTypes } = require("sequelize");
const { dbname } = require("../utils/dbconfig");
const {
  _Asset_Request,
  AssetRequestSchema,
} = require("../models/AssetRequest");
const {
  _Asset_Request_Dtl,
  AssetRequestdtlSchema,
} = require("../models/AssetRequestdtl");
const { Sequelize, DataTypes, literal, where } = require("sequelize");
const _POMst = require("../models/PO_Mst");
const _PoDtl = require("../models/PO_Dtl");
const { buildUploadPath } = require("../utils/uploadPath");
const { v4: uuidv4 } = require("uuid");
const path = require("path");
const FormData = require("form-data");
const axios = require("axios");
const { BASE_URL, FILE_UPLOAD_BASE_URL } = require("../config/envConfig");
const {
  _Product_Histroy,
  productHistorySchema,
} = require("../models/ProductHistory");
const { _Product_Issue_Dtl } = require("../models/product_issue_dtl");
const { _Product_Issue } = require("../models/ProductIssue");
const { assetProductSchema, _Asset_Product } = require("../models/AssetProduct");
const { _AssetGroupSubcategory, assetsGroupSubcategorySchema } = require("../models/AssetsGroupSubcategory");
const { assetsGroupSchema, _AssetGroup } = require("../models/AssetsGroup");
function emptyToNull(val) {
  if (val === undefined || val === null) return null;
  const str = String(val).trim();
  return str === "" ? null : str;
}

exports.savePRequest = async function (req, res) {
  let sequelize;
  let t;

  try {
    sequelize = await dbname(req, req.headers.compcode);
    t = await sequelize.transaction();

    const POMst = _POMst(sequelize, Sequelize.DataTypes);
    const PODtl = _PoDtl(sequelize, Sequelize.DataTypes);

    const formData = req.body?.PO_MST || {};
    const detailData = req.body?.PO_DTL || [];

    console.log("PO REQUEST BODY:", req.body);

    // ================= VALIDATION =================

    if (!formData.LOC_CODE && !formData.BRANCH_ID) {
      throw new Error("Branch is required");
    }

    if (!formData.REQUESTED_BY) {
      throw new Error("Requested By is required");
    }

    if (!detailData.length) {
      throw new Error("At least one item is required");
    }

    for (const item of detailData) {
      if (
        !item.ITEM_NAME &&
        !item.ITEM_ID &&
        !item.OTHER_ITEM
      ) {
        throw new Error("Item name is required");
      }

      if (!item.REQUEST_QTY || Number(item.REQUEST_QTY) <= 0) {
        throw new Error("Request quantity must be greater than zero");
      }
    }

    // ================= APPROVAL MATRIX =================

    const [matrixRows] = await sequelize.query(
      `
      SELECT TOP 1 *
      FROM Approval_Matrix
      WHERE empcode = :empCode
        AND module_code = 'Purchase_Request'
      `,
      {
        replacements: {
          empCode: formData.REQUESTED_BY
        },
        transaction: t
      }
    );

    if (!matrixRows.length) {
      throw new Error(
        "Purchase Request Approval Matrix not found for this employee"
      );
    }

    const matrix = matrixRows[0];
    const approvalLevels = [];

    for (let level = 1; level <= 3; level++) {
      const approverA = matrix[`approver${level}_A`];
      const approverB = matrix[`approver${level}_B`];

      const approver = approverA || approverB;

      if (approver) {
        approvalLevels.push({
          level,
          code: String(approver)
        });
      }
    }

    if (!approvalLevels.length) {
      throw new Error(
        "No approver configured in Purchase_Request Approval Matrix"
      );
    }

    const existingTranId = Number(formData.TRAN_ID) || null;
    let existingPR = null;
    if (existingTranId) {
      existingPR = await POMst.findOne({
        where: { TRAN_ID: existingTranId, TRAN_TYPE: 1 },
        transaction: t,
        raw: true,
      });
      if (!existingPR) {
        throw new Error("Purchase Request not found");
      }
      if (Number(existingPR.DOC_STATUS) !== 0) {
        throw new Error("Only Draft Purchase Requests can be updated");
      }
    }

    // ================= GENERATE PR NUMBER =================

    let docNo = existingPR?.DOC_NO || formData.DOC_NO;

    if (!existingPR) {
      const [numberResult] = await sequelize.query(
        `
        DECLARE @PREFIX NVARCHAR(50);
        DECLARE @MAX_NO INT;

        SELECT @PREFIX = Prefix_Code
        FROM Prefix_Name
        WHERE Prefix_Name = 'Purchase Request';

        IF @PREFIX IS NULL
        BEGIN
          THROW 50001, 'Purchase Request Prefix not found', 1;
        END;

        SELECT @MAX_NO = ISNULL(
          MAX(
            TRY_CONVERT(
              INT,
              SUBSTRING(DOC_NO, LEN(@PREFIX) + 1, 50)
            )
          ), 0
        )
        FROM PO_MST WITH (UPDLOCK, HOLDLOCK)
        WHERE TRAN_TYPE = 1
          AND LEFT(DOC_NO, LEN(@PREFIX)) = @PREFIX
          AND ISNULL(Export_Type, 0) < 3;

        SELECT
          @PREFIX + CAST(@MAX_NO + 1 AS NVARCHAR(20)) AS DOC_NO;
        `,
        { transaction: t }
      );

      docNo = numberResult[0]?.DOC_NO;

      if (!docNo) {
        throw new Error("Unable to generate Purchase Request Number");
      }
    }

    // ================= APPROVAL PAYLOAD =================

    const approvalPayload = {
      APPR_1_CODE: approvalLevels[0]?.code || null,
      APPR_1_STATUS: 1,

      APPR_2_CODE: approvalLevels[1]?.code || null,
      APPR_2_STATUS: null,

      APPR_3_CODE: approvalLevels[2]?.code || null,
      APPR_3_STATUS: null,

      NEXT_LEVEL_APPR_CODE: approvalLevels[0]?.code || null,
      CURRENT_APPR_LEVEL: 1,
      TOTAL_APPR_LEVELS: approvalLevels.length,
      APPR_PENDING_SINCE: Sequelize.literal("GETDATE()")
    };

    // ================= MASTER PAYLOAD =================

    const poMstPayload = {
      ...formData,
      ...approvalPayload,

      TRAN_TYPE: 1,
      DOC_NO: docNo,
      DOC_DATE: formData.DOC_DATE || Sequelize.literal("GETDATE()"),
      Export_Type: 1,
      DOCUMENT_PATH:
        !formData.DOCUMENT_PATH ||
          formData.DOCUMENT_PATH === '[""]' ||
          (Array.isArray(formData.DOCUMENT_PATH) && formData.DOCUMENT_PATH.length === 0)
          ? []
          : formData.DOCUMENT_PATH,
      LOC_CODE: formData.LOC_CODE || formData.BRANCH_ID,
      CREATED_BY: formData.CREATED_BY || req.headers.name,
      CREATED_AT: Sequelize.literal("GETDATE()"),
      MODIFIED_AT: existingPR ? Sequelize.literal("GETDATE()") : null,
    };

    console.log("PO MST PAYLOAD:", poMstPayload);

    // ================= CREATE OR UPDATE MASTER =================

    let TRAN_ID;
    if (existingPR) {
      TRAN_ID = existingTranId;
      delete poMstPayload.TRAN_ID;
      delete poMstPayload.DOC_NO;
      delete poMstPayload.CREATED_AT;
      delete poMstPayload.CREATED_BY;
      poMstPayload.MODIFIED_BY = formData.MODIFIED_BY || req.headers.name || "SYSTEM";

      await POMst.update(poMstPayload, {
        where: { TRAN_ID },
        transaction: t,
      });

      await PODtl.destroy({
        where: { TRAN_ID },
        transaction: t,
      });
    } else {
      delete poMstPayload.TRAN_ID;
      const mstResult = await POMst.create(
        poMstPayload,
        { transaction: t }
      );

      console.log("PO MST RESULT:", mstResult);

      TRAN_ID = mstResult.TRAN_ID;

      if (!TRAN_ID) {
        throw new Error("Purchase Request master save failed");
      }
      // PR ka root ID uska apna TRAN_ID hoga
      await POMst.update(
        { LINKED_TRAN_ID: TRAN_ID },
        {
          where: { TRAN_ID },
          transaction: t
        }
      );
    }

    // ================= DETAIL PAYLOAD =================

    for (let i = 0; i < detailData.length; i++) {
      const item = detailData[i];

      let resolvedItemId = item.ITEM_ID || item.Item_Id || item.UTD || null;
      const resolvedItemName =
        item.ITEM_NAME || item.Item_Name || null;

      if (!resolvedItemId && resolvedItemName) {
        const [newAsset] = await sequelize.query(
          `INSERT INTO Asset_Product (Name, Category, Subcategory, UOM1, Created_By, Location)
           OUTPUT INSERTED.UTD
           VALUES (:Name, :Category, :Subcategory, :UOM1, :Created_By, :Location)`,
          {
            replacements: {
              Name: resolvedItemName,
              Category: item.CATEGORY_ID || null,
              Subcategory: item.SUB_CATEGORY_ID || null,
              UOM1: item.UOM || null,
              Created_By: item.CREATED_BY || formData.CREATED_BY || req.headers.name || "SYSTEM",
              Location: formData.LOC_CODE || formData.BRANCH_ID || null,
            },
            transaction: t,
            type: sequelize.QueryTypes.SELECT,
          }
        );
        resolvedItemId = newAsset?.UTD || null;
      }

      const poDtlPayload = {
        ...item,

        TRAN_ID: TRAN_ID,
        SR_NO: item.SR_NO || i + 1,
        ITEM_ID: resolvedItemId,
        ITEM_NAME: resolvedItemName,

        REQUEST_QTY: Number(item.REQUEST_QTY) || 0,
        APPROVED_QTY: 0,
        ORDER_QTY: 0,

        ESTIMATED_RATE: Number(item.ESTIMATED_RATE) || 0,

        RECEIVED_QTY: 0,
        RETURN_QTY: 0,
        SHORT_QTY: 0,
        ACCEPTED_QTY: 0,
        PENDING_QTY: 0,

        CREATED_BY: item.CREATED_BY || formData.CREATED_BY || req.headers.name,
        CREATED_AT: Sequelize.literal("GETDATE()"),
        Export_Type: 1
      };
      delete poDtlPayload.UTD;

      console.log("PO DTL PAYLOAD:", poDtlPayload);

      await PODtl.create(
        poDtlPayload,
        { transaction: t }
      );
    }

    // ================= COMMIT =================

    await t.commit();

    return res.status(200).send({
      Status: true,
      Message: "Purchase Request saved successfully",
      TRAN_ID: TRAN_ID,
      DOC_NO: docNo,
      TOTAL_APPR_LEVELS: approvalLevels.length,
      NEXT_LEVEL_APPR_CODE: approvalLevels[0]?.code
    });

  } catch (error) {
    console.error("savePoRequest ERROR:", error);

    if (t && !t.finished) {
      try {
         await t.rollback(); 
        } catch  (e){}
    }

    return res.status(500).send({
      Status: false,
      Message: error.message || "Failed to save Purchase Request"
    });

  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};



exports.FillTabledataforAssetRequest = async function (req, res) {
  let sequelize;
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



exports.AssetRequestPoNumber = async function (req, res) {
  let sequelize
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const EmpCode = req.body.EmpCode;
    const TRAN_TYPE = Number(req.body.TRAN_TYPE || 1);
    let Module_Code = 'Purchase Request'
    if (TRAN_TYPE == 2) {
      Module_Code = 'Purchase Order'
    } else if (TRAN_TYPE == 3) {
      Module_Code = 'Goods Receipt Note'
    }

    else if (TRAN_TYPE == 4) {
      Module_Code = 'Branch Transfer'
    }

    console.log(Module_Code, "Module_Code")
    const result = await sequelize.query(`
      DECLARE @PREFIX NVARCHAR(50);
      DECLARE @MAX_NO INT;

      SELECT TOP 1 @PREFIX = Prefix_Code
      FROM Prefix_Name
      WHERE Prefix_Name = :Module_Code;

      IF @PREFIX IS NULL
      BEGIN
        THROW 50001, 'Prefix not found for selected module', 1;
      END;

      SELECT @MAX_NO = ISNULL(
        MAX(
          TRY_CAST(
            SUBSTRING(DOC_NO, LEN(@PREFIX) + 1, 50) AS INT
          )
        ), 0
      )
      FROM PO_MST
      WHERE TRAN_TYPE = :TRAN_TYPE
        AND DOC_NO LIKE @PREFIX + '%'
        AND ISNULL(Export_Type, 0) < 3;

      SELECT
        @PREFIX + CAST(@MAX_NO + 1 AS NVARCHAR(20)) AS PrNumber;
    `, {
      replacements: {
        Module_Code,
        TRAN_TYPE
      },
      type: sequelize.QueryTypes.SELECT
    });
    const EmpName = await sequelize.query(
      `SELECT concat(Empfirstname,' ',Emplastname)as EmpName from employeemaster where empcode='${EmpCode}'`
    );
    const [Department] = await sequelize.query(
      `select Misc_Name as label,CAST(Misc_Code AS VARCHAR) as value from Misc_Mst where Misc_Type=630 and Export_Type<3`
    );
    const [Branches] = await sequelize.query(
      `select CAST(Godw_Code AS VARCHAR) AS value , Godw_Name AS label FROM Godown_Mst WHERE  ISNULL(Export_type, 0) < 3`,
    );
    res.status(200).send({
      PrNumber: result[0]?.PrNumber || null,
      EmpName: EmpName[0][0]?.EmpName || null,
      Department: Department,
      Branches: Branches
    });
  } catch (e) {
    console.error(e);
    res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching data",
      Query: "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};



exports.uploadedImage = async function (req, res) {
  let sequelize
  try {
    sequelize = await dbname(req, req.headers.compcode);
    try {
      console.log(req.files, "req.files")
      if (req.files) {
        const EMP_DOCS_data = await uploadImage2(
          req.files,
          req.headers.compcode.split("-")[0].toUpperCase(),
          req.body.name
        );
        console.log(EMP_DOCS_data, "EMP_DOCS_data");
        res.status(200).send(EMP_DOCS_data[0].path);
      } else {
        res.status(200).send("No File Uploaded");
      }
    } catch (e) {
      console.log(e);
    }
  } catch (e) {
    console.log(e);
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};



async function uploadImage2(files, Comp_Code, Created_by) {
  try {
    let dataArray = [];
    // console.log(files);
    await Promise.all(
      files?.map(async (file, index) => {
        const customPath = buildUploadPath({ dealer: Comp_Code, folder: "AssetImage" });
        const ext = path.extname(file.originalname);
        // Generate randomUUID
        const randomUUID = uuidv4();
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
        // Doc_Type	TRAN_ID	SRNO	path	File_Name	User_Name	Upload_Date	Export_type
      })
    );
    return dataArray;
  } catch (e) {
    console.log(e);
  }
}

exports.PurchaseEntryAsset = async function (req, res) {
  let sequelize;
  try {
    const Asset_Type = req.body.Asset_Type;
    sequelize = await dbname(req, req.headers.compcode);
    let query;
    query = `SELECT CAST(id AS VARCHAR) AS value, name AS label,DEPARTMENT
      FROM Assets_Group`;
    if (Asset_Type) {
      query += ` where Asset_Type = ${Asset_Type}`;
    }

    const result = await sequelize.query(query);
    res.status(200).send(result[0]);
  } catch (e) {
    console.error(e);
    res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching data",
      Query: "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};



exports.paymentmode = async function (req, res, next) {
  let sequelize;
  const asset = req.body.asset;
  const UTD = req.body.UTD;
  const Location = req.body.Location;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    let ItemName;
    let VendorName;
    let PoNumber;
    let result1;
    let assets;
    let purchase_requestData;
    let purchase_request_Dtl_Data;
    let AssetSubcategory;
    let Asset_Type;
    let assetproductforpurchaseorder;
    const Location1 = req.body.Location1;
    const Location = req.body.Location;
    const branch = await sequelize.query(
      `select godw_code as value,godw_Name as label from godown_mst where export_type<3`
    );
    if (asset) {
      if (req.body.Req) {
        ItemName = await sequelize.query(`
        select id as value, name as label,Group_Id,
        (
          SELECT 
          SUM(CASE WHEN Tran_Type = 1 AND Source_Location in (${Location}) THEN Quantity ELSE 0 END)+
          SUM(CASE WHEN Tran_Type = 2 AND Source_Location in (${Location}) THEN Quantity ELSE 0 END) +
          SUM(CASE WHEN Tran_Type = 4 AND Source_Location in (${Location}) THEN Quantity ELSE 0 END) +
          SUM(CASE WHEN Tran_Type = 5 AND Source_Location in (${Location}) THEN Quantity ELSE 0 END) +
          SUM(CASE WHEN Tran_Type = 9 AND Source_Location in (${Location}) THEN Quantity ELSE 0 END)-
          SUM(CASE WHEN Tran_Type = 3 AND Source_Location in (${Location}) THEN Quantity ELSE 0 END) -
          SUM(CASE WHEN Tran_Type = 6 AND Source_Location in (${Location}) THEN Quantity ELSE 0 END) -
          SUM(CASE WHEN Tran_Type = 7 AND Source_Location in (${Location}) THEN Quantity ELSE 0 END) -
          SUM(CASE WHEN Tran_Type = 8 AND Source_Location in (${Location}) THEN Quantity ELSE 0 END) 
          FROM 
              Product_History
          WHERE 
              Product_History.subcategory = Assets_Group_Subcategory.id 
              AND Source_Location in (${Location})
      ) AS Available_Quantity
        from Assets_Group_Subcategory`);
        VendorName =
          await sequelize.query(`SELECT utd as value, Vendor_Name as label 
          FROM Product_Vendor 
          WHERE asset_product IN (SELECT utd FROM Asset_Product WHERE category = '${asset}')`);
      } else {
        assetproductforpurchaseorder =
          await sequelize.query(`select CAST(utd AS VARCHAR) as value, name as label, Subcategory, 
            (
          SELECT 
          SUM(CASE WHEN Tran_Type = 1 AND Source_Location in (${Location1}) THEN Quantity ELSE 0 END)+
          SUM(CASE WHEN Tran_Type = 2 AND Source_Location in (${Location1}) THEN Quantity ELSE 0 END) +
          SUM(CASE WHEN Tran_Type = 4 AND Source_Location in (${Location1}) THEN Quantity ELSE 0 END) +
          SUM(CASE WHEN Tran_Type = 5 AND Source_Location in (${Location1}) THEN Quantity ELSE 0 END) +
          SUM(CASE WHEN Tran_Type = 9 AND Source_Location in (${Location1}) THEN Quantity ELSE 0 END)-
          SUM(CASE WHEN Tran_Type = 3 AND Source_Location in (${Location1}) THEN Quantity ELSE 0 END) -
          SUM(CASE WHEN Tran_Type = 6 AND Source_Location in (${Location1}) THEN Quantity ELSE 0 END) -
          SUM(CASE WHEN Tran_Type = 7 AND Source_Location in (${Location1}) THEN Quantity ELSE 0 END) -
          SUM(CASE WHEN Tran_Type = 8 AND Source_Location in (${Location1}) THEN Quantity ELSE 0 END) 
          
          FROM 
              Product_History
          WHERE 
              Product_History.Asset_ID = Asset_Product.UTD 
              AND Source_Location = '${Location1}'
      ) AS Available_Quantity from Asset_Product where Category = '${asset}'`);

        ItemName =
          await sequelize.query(`select vendor_code from product_vendor where asset_product in
               (select UTD from Asset_Product where Category = '${asset}')`);

        AssetSubcategory = await sequelize.query(`
        SELECT 
    COALESCE(Purchase_Value, 0) - 
    SUM(COALESCE(Purchase_Request, 0) + COALESCE(Purchase_Order, 0) + COALESCE(Purchase_entry, 0)) AS final_value, 
    *
FROM (
    SELECT 
        AMP.Purchase_Value,
        (SELECT SUM(Total_Price)
         FROM Asset_Request_Dtl 
         WHERE Asset_Request_Dtl.Subcategory = AGS.Id 
           AND Fin_Appr = 1 
           AND Request_Id IN (
                SELECT tran_id 
                FROM Asset_Request 
                WHERE MONTH(Req_Date) = MONTH(GETDATE()) 
                  AND YEAR(Req_Date) = YEAR(GETDATE())
				  and tran_id is not null
           ) 
           AND tran_id NOT IN (
                SELECT PurchaseRequest_UTD 
                FROM Purchase_Order_Product_Details where PurchaseRequest_UTD is not null and Purchase_Id in (
				select Utd from Purchase_Order where Fin_Appr=1)
           )
        ) AS Purchase_Request,
        (SELECT SUM(Total_Price) 
         FROM Purchase_Order_Product_Details 
         WHERE Purchase_Order_Product_Details.Subcategory = AGS.Id 
           AND Purchase_Id IN (
                SELECT Utd 
                FROM Purchase_Order 
                WHERE Fin_Appr = 1 
                  AND MONTH(Req_Date) = MONTH(GETDATE()) 
                  AND YEAR(Req_Date) = YEAR(GETDATE())
				  and utd is not null
           ) 
           AND Utd NOT IN (
                SELECT popd 
                FROM PurchaseEntryDtl 
                WHERE Subcategory = AGS.Id
				and POPD is not null
           )
        ) AS Purchase_Order,
        (SELECT SUM(inv_amt) 
         FROM PurchaseEntryDtl 
         WHERE SubCategory = AGS.Id 
           AND TRAN_ID IN (
                SELECT TRAN_ID 
                FROM PurchaseEntryMst 
                WHERE MONTH(VOUCHER_DATE) = MONTH(GETDATE()) 
                  AND YEAR(VOUCHER_DATE) = YEAR(GETDATE())
           )
        ) AS Purchase_entry,
        name AS label,
        CAST(AGS.id AS VARCHAR) AS value,
        Group_Id,
        Series
    FROM 
        Assets_Group_Subcategory AGS
    LEFT JOIN 
        Asset_MonthWise_PurchaseValue AMP 
    ON 
        AMP.SubcategoryId = AGS.Id 
        AND AMP.Month = MONTH(GETDATE())
		 where AGS.Group_Id in (${asset})
) AS Ab 
GROUP BY 
    Purchase_Value, label, value, Group_Id, Series,purchase_request,Purchase_Order,Purchase_entry
`);
      }
      VendorName =
        await sequelize.query(`SELECT utd as value, Vendor_Name as label 
  FROM Product_Vendor 
  WHERE asset_product IN (SELECT utd FROM Asset_Product WHERE category = '${asset}')`);

      Asset_Type = await sequelize.query(`
    select Asset_Type  from Assets_Group where Id=${asset}`);
    } else {
      assets = await sequelize.query(
        `select CAST(id AS VARCHAR) as value,name as label from Assets_Group`
      );

      if (req.body.Req) {
        PoNumber = await sequelize.query(
          `SELECT 
      (SELECT Prefix_Code FROM Prefix_Name WHERE Prefix_Name = 'Inventory Issue') + CAST(ISNULL(MAX(utd) + 1, 1) AS VARCHAR) AS PoNumber
    FROM Purchase_Request`
        );
      } else {
        PoNumber = await sequelize.query(
          `SELECT 
          (SELECT Prefix_Code FROM Prefix_Name WHERE Prefix_Name = 'Purchase Order') + CAST(ISNULL(MAX(utd) + 1, 1) AS VARCHAR) AS PoNumber
        FROM Purchase_Order;`
        );
      }

      result1 = await sequelize.query(
        `SELECT Misc_Code AS value, Misc_Name AS label 
         FROM misc_mst 
         WHERE misc_type = 39 
           AND export_type < 3`
      );
      ItemName = await sequelize.query(`
        select id as value, name as label,Group_Id from Assets_Group_Subcategory`);
      if (Location) {
        ItemName = await sequelize.query(`
        SELECT 
        id AS value, 
        name AS label, 
        Group_Id,
        (
            SELECT 
            SUM(CASE WHEN Tran_Type = 1 AND Source_Location in (${Location}) THEN Quantity ELSE 0 END)+
            SUM(CASE WHEN Tran_Type = 2 AND Source_Location in (${Location}) THEN Quantity ELSE 0 END) +
            SUM(CASE WHEN Tran_Type = 4 AND Source_Location in (${Location}) THEN Quantity ELSE 0 END) +
			      SUM(CASE WHEN Tran_Type = 5 AND Source_Location in (${Location}) THEN Quantity ELSE 0 END) +
            SUM(CASE WHEN Tran_Type = 9 AND Source_Location in (${Location}) THEN Quantity ELSE 0 END)-
            SUM(CASE WHEN Tran_Type = 3 AND Source_Location in (${Location}) THEN Quantity ELSE 0 END) -
            SUM(CASE WHEN Tran_Type = 6 AND Source_Location in (${Location}) THEN Quantity ELSE 0 END) -
            SUM(CASE WHEN Tran_Type = 7 AND Source_Location in (${Location}) THEN Quantity ELSE 0 END) -
            SUM(CASE WHEN Tran_Type = 8 AND Source_Location in (${Location}) THEN Quantity ELSE 0 END) 
            
           FROM 
                Product_History
            WHERE 
                Product_History.SubCategory = Assets_Group_Subcategory.Id 
                AND Source_Location = '${Location}'
        ) AS Available_Quantity
    FROM 
        Assets_Group_Subcategory`);
      }
      if (UTD) {
        purchase_requestData = await sequelize.query(
          `select UTD,
              (SELECT Prefix_Code FROM Prefix_Name WHERE Prefix_Name = 'Inventory Issue') + CAST(purchase_request.UTD AS VARCHAR) AS Po,
          cast(Req_Date as date)as Req_Date,Contact_Number,Email,Address,City,State,Asset_Category,Location,LocationTo from purchase_request where utd=${UTD}`
        );
        const purchaseRequestDetails = await sequelize.query(
          `SELECT 
          UTD,
          Item,
          Item_Description,
          Quantity,
          Issue_Quantity,
          Unit_Price,
          Total_Price,
          Discount,
          Asset_Category,
          Location,
      
          (
              SELECT 
                  
              SUM(CASE WHEN Tran_Type = 1  THEN Quantity ELSE 0 END)+
                SUM(CASE WHEN Tran_Type = 2  THEN Quantity ELSE 0 END) +
                SUM(CASE WHEN Tran_Type = 4  THEN Quantity ELSE 0 END) +
                SUM(CASE WHEN Tran_Type = 5  THEN Quantity ELSE 0 END)+
                SUM(CASE WHEN Tran_Type = 9  THEN Quantity ELSE 0 END)-
                SUM(CASE WHEN Tran_Type = 3  THEN Quantity ELSE 0 END)-
                SUM(CASE WHEN Tran_Type = 6  THEN Quantity ELSE 0 END)-
                SUM(CASE WHEN Tran_Type = 7  THEN Quantity ELSE 0 END)-
                SUM(CASE WHEN Tran_Type = 8  THEN Quantity ELSE 0 END)
              FROM Product_History PH
              WHERE PH.SubCategory = PRPD.Item
                AND PH.Source_Location = PRPD.Location
          ) AS Available_Quantity,
          (SELECT TOP 1 Asset_Type 
           FROM Assets_Group AG
           WHERE AG.id = PRPD.Asset_Category
          ) AS Asset_Type
      FROM 
          Purchase_Req_Product_Details PRPD where PRPD.Purchase_Id=${UTD}`
        );
        purchase_request_Dtl_Data = purchaseRequestDetails[0];
        ItemName = await sequelize.query(`
          select id as value, name as label,Group_Id from Assets_Group_Subcategory`);
      }
    }
    const UOM = await sequelize.query(
      `SELECT CAST(Misc_Code AS VARCHAR) AS value, Misc_Name AS label  FROM Misc_Mst WHERE Misc_Type = 72 and export_type < 3`
    );
    res.status(200).send({
      PoNumber:
        PoNumber && PoNumber.length > 0 && PoNumber[0].length > 0
          ? PoNumber[0][0].PoNumber
          : [],
      result1: result1 ? result1[0] : [],
      asset: assets ? assets[0] : [],
      VendorName: VendorName ? VendorName[0] : [],
      Item: ItemName ? ItemName[0] : [],
      purchase_requestData: purchase_requestData
        ? purchase_requestData[0][0]
        : [],
      purchase_request_Dtl_Data: purchase_request_Dtl_Data
        ? purchase_request_Dtl_Data
        : [],
      AssetSubcategory: AssetSubcategory ? AssetSubcategory[0] : [],
      branch: branch[0],
      Asset_Type: Asset_Type ? Asset_Type[0][0] : [],
      assetproductforpurchaseorder: assetproductforpurchaseorder
        ? assetproductforpurchaseorder[0]
        : [],
      UOM: UOM[0],
    });
  } catch (err) {
    res.status(500).json({ error: "An error occurred during updating." });
    console.log(err);
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};



exports.FindItems = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const SubCategory = req.body.SubCategory;
    const Location = req.body.Location;
    const result = await sequelize.query(
      `select Name,UTD as Product_Code,
CASE 
        WHEN ITEM_TYPE IS  NULL THEN
		(select top 1 ITEM_TYPE from Assets_Group_Subcategory where id=Asset_Product.Subcategory) 
		else ITEM_TYPE
		END AS ITEM_TYPE, 
Description as Item_Description,
CASE 
        WHEN UOM1 IS  NULL THEN 
		(SELECT TOP 1 Misc_Name 
             FROM misc_mst 
             WHERE misc_code =(select top 1 UOM from Assets_Group_Subcategory where id=Asset_Product.Subcategory) 
               AND export_type < 3 
               AND misc_type = 72)
        ELSE  (SELECT TOP 1 Misc_Name 
             FROM misc_mst 
             WHERE CAST(misc_code AS VARCHAR(50)) = CAST(UOM1 AS VARCHAR(50))
               AND export_type < 3 
               AND misc_type = 72)
    END AS UOMName,
	CASE 
        WHEN UOM1 IS  NULL THEN 
		(select top 1 UOM from Assets_Group_Subcategory where id=Asset_Product.Subcategory)
		Else UOM1
		END AS UOM1,
      Unit_Rate as Unit_Price,
	 CASE 
  WHEN NULLIF(LTRIM(RTRIM(Asset_Nature)), '') IS NULL THEN 
    (select top 1 HSN from Assets_Group_Subcategory where id=Asset_Product.Subcategory)
  ELSE
    LTRIM(RTRIM(Asset_Nature))
END AS HSN,
	  0 as Discount,
      (
          SELECT 
          SUM(CASE WHEN Tran_Type = 1 AND Source_Location in  (${Location}) THEN Quantity ELSE 0 END)+
          SUM(CASE WHEN Tran_Type = 2 AND Source_Location in  (${Location}) THEN Quantity ELSE 0 END) +
          SUM(CASE WHEN Tran_Type = 4 AND Source_Location in  (${Location}) THEN Quantity ELSE 0 END) +
          SUM(CASE WHEN Tran_Type = 5 AND Source_Location in  (${Location}) THEN Quantity ELSE 0 END)+
          SUM(CASE WHEN Tran_Type = 9 AND Source_Location in  (${Location}) THEN Quantity ELSE 0 END)-
          SUM(CASE WHEN Tran_Type = 3 AND Source_Location in  (${Location}) THEN Quantity ELSE 0 END)-
          SUM(CASE WHEN Tran_Type = 6 AND Source_Location in  (${Location}) THEN Quantity ELSE 0 END)-
          SUM(CASE WHEN Tran_Type = 7 AND Source_Location in  (${Location}) THEN Quantity ELSE 0 END)-
          SUM(CASE WHEN Tran_Type = 8 AND Source_Location in  (${Location}) THEN Quantity ELSE 0 END)
          
          FROM 
              Product_History
          WHERE 
              Product_History.Asset_ID = Asset_Product.UTD 
              AND Source_Location in (${Location})
      ) AS Available_Quantity
         from Asset_Product where Subcategory=${SubCategory}`
    );
    res.status(200).send(result[0]);
  } catch (e) {
    console.error(e);
    res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching data",
      Query: "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};



exports.PurchaseRequestApprovalView = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);

  try {
    const { empcode, loc_code, from_date, to_date } = req.body;

    if (!empcode) {
      return res.status(400).send({
        Status: false,
        Message: "Employee code is required",
      });
    }

    const result = await sequelize.query(
      `
      SELECT
          PM.TRAN_ID,
          PM.TRAN_TYPE,
          PM.DOC_NO,
          PM.DOC_DATE,
          PM.REQUEST_TYPE,
          PM.FOR_EMPLOYEE,

          PM.DEPARTMENT_ID,
          DM.Misc_Name AS DEPARTMENT_NAME,

          PM.BRANCH_ID,
          B1.godw_Name AS BRANCH_NAME,

          PM.DELIVERY_BRANCH_ID,
          B2.godw_Name AS DELIVERY_BRANCH_NAME,

          PM.REQUESTED_BY,
          PM.ASSET_CATEGORY_ID,
          PM.SUB_TOTAL,
          PM.DISCOUNT_AMOUNT,
          PM.TAXABLE_AMOUNT,
          PM.GST_AMOUNT,
          PM.ROUND_OFF,
          PM.NET_AMOUNT,
          PM.DOC_STATUS,
          PM.REMARK,
          PM.DOCUMENT_PATH,
          PM.LOC_CODE,
          B3.godw_Name AS LOCATION_NAME,

          PM.CREATED_BY,
          PM.CREATED_AT,
          PM.CURRENT_APPR_LEVEL,
          PM.TOTAL_APPR_LEVELS,
          PM.NEXT_LEVEL_APPR_CODE,
          PM.APPR_PENDING_SINCE,

          DATEDIFF(HOUR, PM.APPR_PENDING_SINCE, GETDATE()) AS PENDING_HOURS,

          CASE
              WHEN PM.CURRENT_APPR_LEVEL = 1 THEN PM.APPR_1_CODE
              WHEN PM.CURRENT_APPR_LEVEL = 2 THEN PM.APPR_2_CODE
              WHEN PM.CURRENT_APPR_LEVEL = 3 THEN PM.APPR_3_CODE
          END AS CURRENT_APPROVER,

          CASE
              WHEN PM.CURRENT_APPR_LEVEL = 1 THEN PM.APPR_1_STATUS
              WHEN PM.CURRENT_APPR_LEVEL = 2 THEN PM.APPR_2_STATUS
              WHEN PM.CURRENT_APPR_LEVEL = 3 THEN PM.APPR_3_STATUS
          END AS CURRENT_APPROVAL_STATUS,
          PM.APPR_1_CODE,
          PM.APPR_1_STATUS,
          PM.APPR_1_DATE,
          PM.APPR_1_REMARK,

          PM.APPR_2_CODE,
          PM.APPR_2_STATUS,
          PM.APPR_2_DATE,
          PM.APPR_2_REMARK,

          PM.APPR_3_CODE,
          PM.APPR_3_STATUS,
          PM.APPR_3_DATE,
          PM.APPR_3_REMARK,

          PM.APPROVED_AT,
          PM.MODIFIED_BY,
          PM.MODIFIED_AT

      FROM PO_MST PM

      LEFT JOIN godown_mst B1
          ON B1.godw_code = PM.BRANCH_ID
          AND B1.Export_Type < 3

      LEFT JOIN godown_mst B2
          ON B2.godw_code = PM.DELIVERY_BRANCH_ID
          AND B2.Export_Type < 3

      LEFT JOIN godown_mst B3
          ON B3.godw_code = PM.LOC_CODE
          AND B3.Export_Type < 3

      LEFT JOIN Misc_Mst DM
          ON CAST(DM.Misc_Code AS VARCHAR) = CAST(PM.DEPARTMENT_ID AS VARCHAR)
          AND DM.Misc_Type = 630
          AND DM.Export_Type < 3

      WHERE
          PM.TRAN_TYPE = 1
          AND ISNULL(PM.Export_Type, 0) < 3
          AND PM.DOC_STATUS = 1
          AND PM.NEXT_LEVEL_APPR_CODE = :empcode
          AND (
              :loc_code IS NULL
              OR PM.LOC_CODE = :loc_code
          )
          AND (
              :from_date IS NULL
              OR CAST(PM.DOC_DATE AS DATE) >= CAST(:from_date AS DATE)
          )
          AND (
              :to_date IS NULL
              OR CAST(PM.DOC_DATE AS DATE) <= CAST(:to_date AS DATE)
          )

      ORDER BY PM.APPR_PENDING_SINCE ASC
      `,
      {
        replacements: {
          empcode,
          loc_code: loc_code || null,
          from_date: from_date || null,
          to_date: to_date || null,
        },
        type: Sequelize.QueryTypes.SELECT,
      }
    );

    const tranIds = result.map((item) => item.TRAN_ID);

    let detailData = [];

    if (tranIds.length > 0) {
      detailData = await sequelize.query(
        `
        SELECT *
        FROM PO_DTL
        WHERE TRAN_ID IN (:tranIds)
          AND ISNULL(Export_Type, 0) < 3
        ORDER BY TRAN_ID, SR_NO
        `,
        {
          replacements: { tranIds },
          type: Sequelize.QueryTypes.SELECT,
        }
      );
    }

    const finalData = result.map((item) => ({
      ...item,
      PO_DTL: detailData.filter(
        (detail) => String(detail.TRAN_ID) === String(item.TRAN_ID)
      ),
    }));

    return res.status(200).send({
      Status: true,
      Message: "Purchase Request Approval Data Fetched Successfully",
      Count: finalData.length,
      Data: finalData,
    });

  } catch (error) {
    console.error("PurchaseRequestApprovalView ERROR:", error);

    return res.status(500).send({
      Status: false,
      Message: "Error while fetching Purchase Request Approval Data",
      Error: error.message,
    });
  } finally {
    await sequelize.close();
  }
};

// exports.getPurchaseRequestView = async function (req, res) {
//   let sequelize;

//   try {
//     sequelize = await dbname(req, req.headers.compcode);

//     const POMst = _POMst(sequelize, Sequelize.DataTypes);
//     const PODtl = _PoDtl(sequelize, Sequelize.DataTypes);

//     const { from_date, to_date, search, doc_status } = req.body || {};

//     const where = {
//       TRAN_TYPE: 1,
//       Export_Type: { [Sequelize.Op.lt]: 3 },
//     };

//     if (doc_status !== undefined && doc_status !== null && doc_status !== "") {
//       where.DOC_STATUS = doc_status;
//     }

//     if (from_date && to_date) {
//       where.DOC_DATE = {
//         [Sequelize.Op.between]: [
//           new Date(from_date),
//           new Date(to_date + "T23:59:59"),
//         ],
//       };
//     }

//     const masterData = await POMst.findAll({
//       where,
//       order: [["TRAN_ID", "DESC"]],
//       raw: true,
//     });

//     let filteredData = masterData;

//     if (search) {
//       const searchText = String(search).toLowerCase();

//       filteredData = masterData.filter((item) =>
//         [
//           item.DOC_NO,
//           item.FOR_EMPLOYEE,
//           item.REQUESTED_BY,
//           item.CREATED_BY,
//         ].some((value) =>
//           String(value || "").toLowerCase().includes(searchText)
//         )
//       );
//     }

//     const tranIds = filteredData.map((item) => item.TRAN_ID);

//     let detailData = [];

//     if (tranIds.length) {
//       detailData = await PODtl.findAll({
//         where: {
//           TRAN_ID: { [Sequelize.Op.in]: tranIds },
//           Export_Type: { [Sequelize.Op.lt]: 3 },
//         },
//         order: [["SR_NO", "ASC"]],
//         raw: true,
//       });
//     }

//     const finalData = filteredData.map((item) => ({
//       ...item,
//       PO_DTL: detailData.filter(
//         (detail) => detail.TRAN_ID === item.TRAN_ID
//       ),
//     }));

//     return res.status(200).send({
//       Status: true,
//       Message: "Purchase Request Data Fetched Successfully",
//       Count: finalData.length,
//       Data: finalData,
//     });
//   } catch (error) {
//     console.error("getPurchaseRequestView ERROR:", error);

//     return res.status(500).send({
//       Status: false,
//       Message: error.message || "Error fetching Purchase Request",
//     });
//   } finally {
//     if (sequelize) await sequelize.close();
//   }
// };

exports.getPurchaseRequestView = async function (req, res) {
  let sequelize;

  try {
    sequelize = await dbname(req, req.headers.compcode);

    const POMst = _POMst(sequelize, Sequelize.DataTypes);
    const PODtl = _PoDtl(sequelize, Sequelize.DataTypes);

    const {
      from_date,
      to_date,
      search,
      doc_status,
      view_on_po_page,
    } = req.body || {};

    const where = {
      TRAN_TYPE: 1,
      Export_Type: { [Sequelize.Op.lt]: 3 },
    };

    // PO Page par sirf approved PR dikhani hain
    if (Number(view_on_po_page) === 1) {
      where.DOC_STATUS = 2;
    } else if (
      doc_status !== undefined &&
      doc_status !== null &&
      doc_status !== ""
    ) {
      where.DOC_STATUS = doc_status;
    }

    if (from_date && to_date) {
      where.DOC_DATE = {
        [Sequelize.Op.between]: [
          new Date(from_date),
          new Date(to_date + "T23:59:59"),
        ],
      };
    }

    const masterData = await POMst.findAll({
      where,
      order: [["TRAN_ID", "DESC"]],
      raw: true,
    });

    let filteredData = masterData;

    // PO Page: Already PO created PR exclude karo
    if (Number(view_on_po_page) === 1 && masterData.length) {
      const prTranIds = masterData.map((item) => item.TRAN_ID);
      // PR ke against already created PO check
      const existingPO = await POMst.findAll({
        where: {
          TRAN_TYPE: 2,
          REF_TRAN_ID: {
            [Sequelize.Op.in]: prTranIds,
          },
          DOC_STATUS: { [Sequelize.Op.ne]: 3 },
          Export_Type: { [Sequelize.Op.lt]: 3 },
        },
        attributes: ["REF_TRAN_ID"],
        raw: true,
      });

      const poCreatedPRIds = new Set(
        existingPO.map((item) => String(item.REF_TRAN_ID))
      );

      filteredData = masterData.filter(
        (item) =>
          (!item.LINKED_TRAN_ID ||
            Number(item.LINKED_TRAN_ID) === Number(item.TRAN_ID)) &&
          !poCreatedPRIds.has(String(item.TRAN_ID))
      );
    }
    // Search filter
    if (search) {
      const searchText = String(search).toLowerCase();
      filteredData = filteredData.filter((item) =>
        [
          item.DOC_NO,
          item.FOR_EMPLOYEE,
          item.REQUESTED_BY,
          item.CREATED_BY,
        ].some((value) =>
          String(value || "").toLowerCase().includes(searchText)
        )
      );
    }

    const tranIds = filteredData.map((item) => item.TRAN_ID);

    let detailData = [];
    const poByPrId = new Map();

    if (tranIds.length) {
      const [dtls, linkedPOs] = await Promise.all([
        PODtl.findAll({
          where: {
            TRAN_ID: { [Sequelize.Op.in]: tranIds },
            Export_Type: { [Sequelize.Op.lt]: 3 },
          },
          order: [["SR_NO", "ASC"]],
          raw: true,
        }),
        POMst.findAll({
          where: {
            TRAN_TYPE: 2,
            REF_TRAN_ID: { [Sequelize.Op.in]: tranIds },
            DOC_STATUS: { [Sequelize.Op.ne]: 3 },
            Export_Type: { [Sequelize.Op.lt]: 3 },
          },
          attributes: ["REF_TRAN_ID", "DOC_NO", "TRAN_ID"],
          order: [["TRAN_ID", "DESC"]],
          raw: true,
        }),
      ]);
      detailData = dtls;
      linkedPOs.forEach((po) => {
        const key = String(po.REF_TRAN_ID);
        if (!poByPrId.has(key) && po.DOC_NO) {
          poByPrId.set(key, po.DOC_NO);
        }
      });
    }

    const finalData = filteredData.map((item) => ({
      ...item,
      PO_NO: poByPrId.get(String(item.TRAN_ID)) || null,
      PO_DTL: detailData.filter(
        (detail) => detail.TRAN_ID === item.TRAN_ID
      ),
    }));

    return res.status(200).send({
      Status: true,
      Message: "Purchase Request Data Fetched Successfully",
      Count: finalData.length,
      Data: finalData,
    });
  } catch (error) {
    console.error("getPurchaseRequestView ERROR:", error);

    return res.status(500).send({
      Status: false,
      Message: error.message || "Error fetching Purchase Request",
    });
  } finally {
    if (sequelize) await sequelize.close();
  }
};

exports.updatePurchaseRequestApproval = async function (req, res) {
  let sequelize;
  let t;

  try {
    sequelize = await dbname(req, req.headers.compcode);
    t = await sequelize.transaction();
    const { tran_id, empcode, action, remark } = req.body;
    const actionType = String(action || "").trim().toUpperCase();

    if (!tran_id || !empcode || !actionType) {
      throw new Error("tran_id, empcode and action are required");
    }

    if (!["APPROVE", "HOLD", "REJECT"].includes(actionType)) {
      throw new Error("Invalid action");
    }

    if (!String(remark || "").trim()) {
      throw new Error("Remark is required");
    }

    const [purchase] = await sequelize.query(
      `
      SELECT *
      FROM PO_MST WITH (UPDLOCK, HOLDLOCK)
      WHERE TRAN_ID = :tran_id
        AND TRAN_TYPE = 1
        AND ISNULL(Export_Type, 0) < 3
      `,
      {
        replacements: { tran_id },
        type: Sequelize.QueryTypes.SELECT,
        transaction: t,
      }
    );

    if (!purchase) {
      throw new Error("Purchase Request not found");
    }

    if (![1, 4].includes(Number(purchase.DOC_STATUS))) {
      throw new Error("Purchase Request is not pending or on hold");
    }

    if (
      String(purchase.NEXT_LEVEL_APPR_CODE || "").toLowerCase() !==
      String(empcode).toLowerCase()
    ) {
      throw new Error("You are not authorized for this approval");
    }

    const level = Number(purchase.CURRENT_APPR_LEVEL);
    const totalLevels = Number(purchase.TOTAL_APPR_LEVELS);

    if (![1, 2, 3].includes(level)) {
      throw new Error("Invalid approval level");
    }

    const statusColumn = `APPR_${level}_STATUS`;
    const remarkColumn = `APPR_${level}_REMARK`;
    const dateColumn = `APPR_${level}_DATE`;

    const currentStatus = purchase[statusColumn] == null
      ? 1
      : Number(purchase[statusColumn]);

    // Pending (1), NULL (not processed yet), or Hold (4)
    if (![1, 4].includes(currentStatus)) {
      throw new Error("Current approval level is already processed");
    }

    const cleanRemark = String(remark).trim();

    let newDocStatus = 1;
    let nextApprover = purchase.NEXT_LEVEL_APPR_CODE;
    let nextLevel = level;

    if (actionType === "APPROVE") {
      if (level < totalLevels) {
        nextLevel = level + 1;
        nextApprover = purchase[`APPR_${nextLevel}_CODE`];

        if (!nextApprover) {
          throw new Error(`Level ${nextLevel} approver is not configured`);
        }

        newDocStatus = 1;
      } else {
        nextApprover = null;
        newDocStatus = 2;
      }
    }

    if (actionType === "HOLD") {
      newDocStatus = 4;
    }

    if (actionType === "REJECT") {
      newDocStatus = 3;
      nextApprover = null;
    }

    let approvalStatus = 1;

    if (actionType === "APPROVE") approvalStatus = 2;
    if (actionType === "HOLD") approvalStatus = 4;
    if (actionType === "REJECT") approvalStatus = 3;

    await sequelize.query(
      `
      UPDATE PO_MST
      SET
        ${statusColumn} = :approvalStatus,
        ${remarkColumn} = :remark,
        ${dateColumn} = GETDATE(),

        DOC_STATUS = :docStatus,
        CURRENT_APPR_LEVEL = :nextLevel,
        NEXT_LEVEL_APPR_CODE = :nextApprover,

        APPR_PENDING_SINCE =
          CASE WHEN :docStatus = 1 THEN GETDATE() ELSE NULL END,

        APPROVED_AT =
          CASE WHEN :docStatus = 2 THEN GETDATE() ELSE NULL END,

        MODIFIED_BY = :empcode,
        MODIFIED_AT = GETDATE()

      WHERE TRAN_ID = :tran_id
      `,
      {
        replacements: {
          tran_id,
          approvalStatus,
          remark: cleanRemark,
          docStatus: newDocStatus,
          nextLevel: actionType === "APPROVE" ? nextLevel : level,
          nextApprover,
          empcode,
        },
        transaction: t,
      }
    );

    // On final approval, copy requested qty into approved qty for all lines
    if (actionType === "APPROVE" && newDocStatus === 2) {
      await sequelize.query(
        `
        UPDATE PO_DTL
        SET
          APPROVED_QTY = REQUEST_QTY,
          MODIFIED_BY = :empcode,
          MODIFIED_AT = GETDATE()
        WHERE TRAN_ID = :tran_id
        `,
        {
          replacements: { tran_id, empcode },
          transaction: t,
        }
      );
    }

    await t.commit();

    return res.status(200).send({
      Status: true,
      Message: `${actionType} successful`,
      Data: {
        TRAN_ID: tran_id,
        DOC_STATUS: newDocStatus,
        CURRENT_APPR_LEVEL:
          actionType === "APPROVE" ? nextLevel : level,
        NEXT_LEVEL_APPR_CODE: nextApprover,
        ACTION: actionType,
      },
    });

  } catch (error) {
    if (t && !t.finished) await t.rollback();

    console.error("updatePurchaseRequestApproval ERROR:", error);

    return res.status(400).send({
      Status: false,
      Message: error.message,
    });

  } finally {
    if (sequelize) await sequelize.close();
  }
};

exports.getPurchaseRequestAuditTrail = async function (req, res) {
  try {
    const sequelize = await dbname(req, req.headers.compcode);
    const { tran_id } = req.body;

    if (!tran_id) {
      return res.status(400).send({
        Status: false,
        Message: "tran_id is required",
      });
    }

    const history = await sequelize.query(
      `
      SELECT *
      FROM (
          SELECT
              'CREATED' AS ACTION_TYPE,
              0 AS APPROVAL_LEVEL,
              CREATED_BY AS ACTION_BY,
              CREATED_AT AS ACTION_AT,
              REMARK,
              'Created' AS ACTION_STATUS
          FROM PO_MST
          WHERE TRAN_ID = :tran_id

          UNION ALL

          SELECT
              'APPROVAL' AS ACTION_TYPE,
              1 AS APPROVAL_LEVEL,
              APPR_1_CODE AS ACTION_BY,
              APPR_1_DATE AS ACTION_AT,
              APPR_1_REMARK AS REMARK,
              CASE APPR_1_STATUS
                  WHEN 1 THEN 'Pending'
                  WHEN 2 THEN 'Approved'
                  WHEN 3 THEN 'Rejected'
                  WHEN 4 THEN 'On Hold'
                  WHEN 5 THEN 'Sent Back'
              END AS ACTION_STATUS
          FROM PO_MST
          WHERE TRAN_ID = :tran_id
            AND APPR_1_DATE IS NOT NULL

          UNION ALL

          SELECT
              'APPROVAL',
              2,
              APPR_2_CODE,
              APPR_2_DATE,
              APPR_2_REMARK,
              CASE APPR_2_STATUS
                  WHEN 1 THEN 'Pending'
                  WHEN 2 THEN 'Approved'
                  WHEN 3 THEN 'Rejected'
                  WHEN 4 THEN 'On Hold'
                  WHEN 5 THEN 'Sent Back'
              END
          FROM PO_MST
          WHERE TRAN_ID = :tran_id
            AND APPR_2_DATE IS NOT NULL

          UNION ALL

          SELECT
              'APPROVAL',
              3,
              APPR_3_CODE,
              APPR_3_DATE,
              APPR_3_REMARK,
              CASE APPR_3_STATUS
                  WHEN 1 THEN 'Pending'
                  WHEN 2 THEN 'Approved'
                  WHEN 3 THEN 'Rejected'
                  WHEN 4 THEN 'On Hold'
                  WHEN 5 THEN 'Sent Back'
              END
          FROM PO_MST
          WHERE TRAN_ID = :tran_id
            AND APPR_3_DATE IS NOT NULL
      ) H
      ORDER BY ACTION_AT
      `,
      {
        replacements: { tran_id },
        type: Sequelize.QueryTypes.SELECT,
      }
    );

    return res.send({
      Status: true,
      Data: history,
    });
  } catch (error) {
    console.error("getPurchaseRequestAuditTrail ERROR:", error);
    return res.status(500).send({
      Status: false,
      Message: error.message,
    });
  }
};

exports.savePurchaseOrder = async function (req, res) {
  let sequelize;
  let t;

  try {
    sequelize = await dbname(req, req.headers.compcode);
    t = await sequelize.transaction();

    const POMst = _POMst(sequelize, Sequelize.DataTypes);
    const PODtl = _PoDtl(sequelize, Sequelize.DataTypes);

    const formData = req.body?.PO_MST || {};
    const detailData = req.body?.PO_DTL || [];
    const isDraft = Number(req.body?.PO_MST?.DOC_STATUS) === 0 || req.body?.isDraft === true;

    console.log("PURCHASE ORDER BODY:", req.body);

    // =====================================================
    // 1. BASIC VALIDATION
    // =====================================================

    const sourceType = Number(formData.SOURCE_TYPE);

    if (!Number.isInteger(sourceType)) {
      throw new Error("Valid Source Type is required");
    }

    // SOURCE_TYPE = 1 means PR based PO
    // Other values mean Direct PO

    let refTranId = null;

    if (sourceType === 1) {
      refTranId = Number(formData.REF_TRAN_ID);

      if (!Number.isInteger(refTranId) || refTranId <= 0) {
        throw new Error("Source Purchase Request is required");
      }
    }

    if (!formData.VENDOR_ID || !formData.VENDOR_NAME) {
      throw new Error("Vendor is required");
    }

    if (!Array.isArray(detailData) || !detailData.length) {
      throw new Error("At least one item is required");
    }

    // =====================================================
    // 2. SOURCE PR CHECK
    // ONLY SOURCE_TYPE = 1
    // =====================================================

    let sourcePR = null;
    let linkedTranId = null;
    let prDetails = [];
    const prDetailMap = new Map();

    if (sourceType === 1) {
      const [prRows] = await sequelize.query(
        `
          SELECT TOP 1 *
          FROM PO_MST WITH (UPDLOCK, HOLDLOCK)
          WHERE TRAN_ID = :refTranId
            AND TRAN_TYPE = 1
            AND DOC_STATUS = 2
            AND Export_Type < 3
        `,
        {
          replacements: { refTranId },
          transaction: t
        }
      );

      if (!prRows.length) {
        throw new Error("Approved Purchase Request not found");
      }

      sourcePR = prRows[0];
      linkedTranId = sourcePR.LINKED_TRAN_ID || sourcePR.TRAN_ID;
      // =====================================================
      // 3. GET APPROVED PR ITEMS AND REMAINING QUANTITY
      // =====================================================

      const [prDetailRows] = await sequelize.query(
        `
          SELECT
              D.UTD,
              D.ITEM_ID,
              D.ITEM_NAME,
              D.CATEGORY_ID,
              D.CATEGORY_NAME,
              D.SUB_CATEGORY_ID,
              D.SUB_CATEGORY_NAME,
              D.UOM,
              D.REQUEST_QTY,
              D.APPROVED_QTY,

              ISNULL((
                  SELECT SUM(ISNULL(PD.ORDER_QTY, 0))
                  FROM PO_DTL PD
                  INNER JOIN PO_MST PM
                      ON PM.TRAN_ID = PD.TRAN_ID
                  WHERE PD.REF_DTL_ID = D.UTD
                    AND PM.TRAN_TYPE = 2
                    AND PM.Export_Type < 3
                    AND PD.Export_Type < 3
                    AND PM.DOC_STATUS <> 3
              ), 0) AS ALREADY_ORDERED_QTY

          FROM PO_DTL D
          WHERE D.TRAN_ID = :refTranId
            AND D.Export_Type < 3
        `,
        {
          replacements: { refTranId },
          transaction: t
        }
      );

      if (!prDetailRows.length) {
        throw new Error("Purchase Request items not found");
      }

      prDetails = prDetailRows;

      prDetails.forEach(item => {
        const approvedQty = Number(item.APPROVED_QTY || 0);
        const alreadyOrderedQty = Number(item.ALREADY_ORDERED_QTY || 0);

        prDetailMap.set(Number(item.UTD), {
          ...item,
          remainingQty: Math.max(0, approvedQty - alreadyOrderedQty)
        });
      });
    }

    // =====================================================
    // 4. VALIDATE PO QUANTITY AND CALCULATE AMOUNTS
    // =====================================================

    let subTotal = 0;
    let discountTotal = 0;
    let gstTotal = 0;
    let netTotal = 0;

    const validatedDetails = [];

    for (let i = 0; i < detailData.length; i++) {
      const item = detailData[i];

      const refDtlId = Number(item.REF_DTL_ID);
      const orderQty = Number(item.ORDER_QTY || 0);
      const rate = Number(item.RATE || 0);
      const discount = Number(item.DISCOUNT || 0);
      const gstPerct = Number(item.GST_PERCT || 0);

      if (!Number.isFinite(orderQty) || orderQty <= 0) {
        throw new Error(
          `Order quantity must be greater than zero at item ${i + 1}`
        );
      }

      if (
        !Number.isFinite(rate) ||
        !Number.isFinite(discount) ||
        !Number.isFinite(gstPerct) ||
        rate < 0 ||
        discount < 0 ||
        gstPerct < 0
      ) {
        throw new Error(
          `Invalid rate, discount or GST at item ${i + 1}`
        );
      }

      let sourceItem = null;

      if (sourceType === 1) {
        // -------------------------------------------------
        // PR BASED PO
        // -------------------------------------------------

        if (
          !Number.isInteger(refDtlId) ||
          refDtlId <= 0 ||
          !prDetailMap.has(refDtlId)
        ) {
          throw new Error(
            `Invalid PR detail reference at item ${i + 1}`
          );
        }

        sourceItem = prDetailMap.get(refDtlId);

        if (orderQty > sourceItem.remainingQty) {
          throw new Error(
            `Order quantity exceeds remaining approved quantity for ${sourceItem.ITEM_NAME}. Remaining quantity: ${sourceItem.remainingQty}`
          );
        }

        // Prevent duplicate REF_DTL_ID lines from exceeding approval
        sourceItem.remainingQty -= orderQty;

      } else {
        // -------------------------------------------------
        // DIRECT PO
        // Item data comes directly from frontend
        // -------------------------------------------------

        sourceItem = item;

        if (
          sourceItem.ITEM_ID === null ||
          sourceItem.ITEM_ID === undefined ||
          sourceItem.ITEM_ID === "" ||
          !sourceItem.ITEM_NAME ||
          sourceItem.CATEGORY_ID === null ||
          sourceItem.CATEGORY_ID === undefined ||
          sourceItem.CATEGORY_ID === "" ||
          !sourceItem.CATEGORY_NAME
        ) {
          throw new Error(
            `Item, Category or Item details missing at item ${i + 1}`
          );
        }

        linkedTranId = null;
      }

      const grossAmount = orderQty * rate;
      const discountAmount =
        Number(item.DISCOUNT_AMOUNT) > 0
          ? Number(item.DISCOUNT_AMOUNT)
          : (grossAmount * discount) / 100;

      if (discountAmount > grossAmount) {
        throw new Error(
          `Discount cannot exceed item amount for ${sourceItem.ITEM_NAME}`
        );
      }

      const taxableAmount = grossAmount - discountAmount;
      const gstAmount = taxableAmount * gstPerct / 100;
      const totalAmount = taxableAmount + gstAmount;

      subTotal += grossAmount;
      discountTotal += discountAmount;
      gstTotal += gstAmount;
      netTotal += totalAmount;

      validatedDetails.push({
        TRAN_ID: null,
        SR_NO: item.SR_NO || i + 1,

        // PR reference only for SOURCE_TYPE = 1
        REF_DTL_ID: sourceType === 1 ? refDtlId : null,

        CATEGORY_ID: sourceItem.CATEGORY_ID,
        CATEGORY_NAME: sourceItem.CATEGORY_NAME,

        SUB_CATEGORY_ID: sourceItem.SUB_CATEGORY_ID || null,
        SUB_CATEGORY_NAME: sourceItem.SUB_CATEGORY_NAME || null,

        ITEM_ID: sourceItem.ITEM_ID || item.ITEM_ID || null,
        ITEM_NAME: sourceItem.ITEM_NAME || item.ITEM_NAME || item.ITEM_DESC || null,

        OTHER_ITEM: item.OTHER_ITEM || null,
        IS_OTHER_ITEM: item.IS_OTHER_ITEM || false,

        UOM: item.UOM || sourceItem.UOM || null,
       HSN_CODE: item.HSN_CODE || sourceItem?.HSN_CODE || null,
        // PR quantities only for PR based PO
        REQUEST_QTY:
          sourceType === 1
            ? Number(sourceItem.REQUEST_QTY || 0)
            : 0,

        APPROVED_QTY:
          sourceType === 1
            ? Number(sourceItem.APPROVED_QTY || 0)
            : 0,

        ORDER_QTY: orderQty,

        RECEIVED_QTY: 0,
        RETURN_QTY: 0,
        PENDING_QTY: orderQty,

        RATE: rate,
        DISCOUNT: discount,
        DISCOUNT_AMOUNT: discountAmount,
        TAXABLE_AMOUNT: taxableAmount,
        GST_PERCT: gstPerct,
        GST_AMOUNT: gstAmount,
        TOTAL_AMOUNT: totalAmount,

        AVAILABLE_STOCK: Number(item.AVAILABLE_STOCK || 0),
        MIN_STOCK: Number(item.MIN_STOCK || 0),
        MAX_STOCK: Number(item.MAX_STOCK || 0),

        EXPECTED_DATE: item.EXPECTED_DATE || null,
        REMARK: item.REMARK || null,

        RATE_CONTRACT_ID: item.RATE_CONTRACT_ID || null,
        LAST_PURCHASE_RATE: item.LAST_PURCHASE_RATE || null,

        CREATED_BY: req.headers.name,
        CREATED_AT: Sequelize.literal("GETDATE()"),
        Export_Type: 1
      });
    }

    // =====================================================
    // 5. APPROVAL MATRIX - DEPARTMENT + BRANCH + AMOUNT
    // =====================================================

    const requestedBy =
      formData.REQUESTED_BY || sourcePR?.REQUESTED_BY;

    if (!requestedBy) {
      throw new Error("Requested By is required");
    }

    // PR based PO: fallback from PR
    // Direct PO: department and branch from frontend

    const departmentId =
      formData.DEPARTMENT_ID || sourcePR?.DEPARTMENT_ID;

    const branchId =
      formData.BRANCH_ID || sourcePR?.BRANCH_ID;

    if (!departmentId || !branchId) {
      throw new Error(
        "Purchase Order Department or Branch is required"
      );
    }

    // Find matching Purchase Order approval band
    let matrixRows = [];
    const approvalLevels = [];
    if (!isDraft) {
      const [rows] = await sequelize.query(
        `
          SELECT TOP 1 *
          FROM Department_Branch_Approval_Matrix
          WHERE module_code = 'Purchase_Order'
            AND department = :department
            AND branch = :branch

            AND :amount >= ISNULL(APPROVER1_MINLIMIT, 0)
            AND :amount <= ISNULL(
                APPROVER1_MAXLIMIT,
                999999999999
            )

            AND (
                approver1_A IS NOT NULL
                OR approver1_B IS NOT NULL
            )

          ORDER BY UTD DESC
        `,
        {
          replacements: {
            department: String(departmentId),
            branch: String(branchId),
            amount: netTotal
          },
          transaction: t
        }
      );
      matrixRows = rows;

      if (!matrixRows.length) {
        throw new Error(
          `Purchase Order Approval Matrix not found for Department ${departmentId}, Branch ${branchId}, Amount ${netTotal}`
        );
      }

      const matrix = matrixRows[0];

      // Build approval levels


      for (let level = 1; level <= 3; level++) {
        const minLimit = Number(
          matrix[`APPROVER${level}_MINLIMIT`] || 0
        );

        const maxLimit =
          matrix[`APPROVER${level}_MAXLIMIT`] == null
            ? Infinity
            : Number(matrix[`APPROVER${level}_MAXLIMIT`]);

        // Check amount against individual level limits
        if (netTotal < minLimit || netTotal > maxLimit) {
          continue;
        }

        const approverA = matrix[`approver${level}_A`];
        const approverB = matrix[`approver${level}_B`];

        // A gets priority; B is alternate
        const approver = approverA || approverB;

        if (approver) {
          approvalLevels.push({
            level,
            code: String(approver),
            alternateCode:
              approverA && approverB
                ? String(approverB)
                : null
          });
        }
      }

      if (!approvalLevels.length || approvalLevels[0].level !== 1) {
        throw new Error(
          "No valid L1 approver configured for this Purchase Order amount"
        );
      }

      console.log("MATCHED PO MATRIX:", matrix);
      console.log("PO APPROVAL LEVELS:", approvalLevels);
    }

    // =====================================================
    // 6. GENERATE PURCHASE ORDER NUMBER
    // =====================================================

    const [numberResult] = await sequelize.query(
      `
        DECLARE @PREFIX NVARCHAR(50);
        DECLARE @MAX_NO INT;

        SELECT @PREFIX = Prefix_Code
        FROM Prefix_Name
        WHERE Prefix_Name = 'Purchase Order';

        IF @PREFIX IS NULL
        BEGIN
          THROW 50001, 'Purchase Order Prefix not found', 1;
        END;

        SELECT @MAX_NO = ISNULL(
            MAX(
                TRY_CONVERT(
                    INT,
                    SUBSTRING(DOC_NO, LEN(@PREFIX) + 1, 50)
                )
            ), 0
        )
        FROM PO_MST WITH (UPDLOCK, HOLDLOCK)
        WHERE TRAN_TYPE = 2
          AND LEFT(DOC_NO, LEN(@PREFIX)) = @PREFIX
          AND Export_Type < 3;

        SELECT
            @PREFIX + CAST(@MAX_NO + 1 AS NVARCHAR(20)) AS DOC_NO;
      `,
      { transaction: t }
    );

    const docNo = numberResult[0]?.DOC_NO;

    if (!docNo) {
      throw new Error(
        "Unable to generate Purchase Order Number"
      );
    }

    // =====================================================
    // 7. MASTER PAYLOAD
    // =====================================================

    const approvalPayload = {
      APPR_1_CODE: approvalLevels.find(x => x.level === 1)?.code || null,
      APPR_1_STATUS: isDraft ? null : 1,
      APPR_1_DATE: null,
      APPR_1_REMARK: null,

      APPR_2_CODE: approvalLevels.find(x => x.level === 2)?.code || null,
      APPR_2_STATUS: null,
      APPR_2_DATE: null,
      APPR_2_REMARK: null,

      APPR_3_CODE: approvalLevels.find(x => x.level === 3)?.code || null,
      APPR_3_STATUS: null,
      APPR_3_DATE: null,
      APPR_3_REMARK: null,

      CURRENT_APPR_LEVEL: approvalLevels[0]?.level || 0,
      TOTAL_APPR_LEVELS: approvalLevels.length,

      NEXT_LEVEL_APPR_CODE: approvalLevels[0]?.code || null,
      APPR_PENDING_SINCE: isDraft ? null : Sequelize.literal("GETDATE()"),

      APPROVED_AT: null
    };

    const poMstPayload = {
      TRAN_TYPE: 2,

      // SOURCE_TYPE = 1 PR Based
      // SOURCE_TYPE != 1 Direct PO
      SOURCE_TYPE: sourceType,

      DOC_NO: docNo,
      DOC_DATE: formData.DOC_DATE || Sequelize.literal("GETDATE()"),

      // Direct PO will have NULL REF_TRAN_ID
      REF_TRAN_ID: sourceType === 1 ? refTranId : null,
      LINKED_TRAN_ID: linkedTranId,
      REQUEST_TYPE:
        formData.REQUEST_TYPE || sourcePR?.REQUEST_TYPE || null,

      DEPARTMENT_ID: departmentId,
      BRANCH_ID: branchId,

      DELIVERY_BRANCH_ID: formData.DELIVERY_BRANCH_ID || null,

      REQUESTED_BY: requestedBy,

      VENDOR_ID: formData.VENDOR_ID,
      VENDOR_NAME: formData.VENDOR_NAME,
      VENDOR_MOBILE: formData.VENDOR_MOBILE || null,
      VENDOR_EMAIL: formData.VENDOR_EMAIL || null,
      VENDOR_GSTIN: formData.VENDOR_GSTIN || null,
      VENDOR_ADDRESS: formData.VENDOR_ADDRESS || null,
      VENDOR_CONTACT_NAME: formData.VENDOR_CONTACT_NAME || null,

      PAYMENT_TERMS: formData.PAYMENT_TERMS || null,
      DELIVERY_TERMS: formData.DELIVERY_TERMS || null,

      EXPECTED_DELIVERY_DATE:
        formData.EXPECTED_DELIVERY_DATE || null,

      SUB_TOTAL: subTotal,
      DISCOUNT_AMOUNT: discountTotal,
      GST_AMOUNT: gstTotal,
      NET_AMOUNT: netTotal,

      DOC_STATUS: isDraft ? 0 : 1,

      ...approvalPayload,

      TOTAL_RECEIVED_QTY: 0,
      TOTAL_RETURN_QTY: 0,

      TOTAL_PENDING_QTY: validatedDetails.reduce(
        (sum, item) => sum + item.ORDER_QTY,
        0
      ),

      STOCK_IN_STATUS: 0,

      REMARK: formData.REMARK || null,
      DOCUMENT_PATH: formData.DOCUMENT_PATH || null,

      LOC_CODE: formData.LOC_CODE || formData.BRANCH_ID,

      CREATED_BY: formData.CREATED_BY || req.headers.name,
      CREATED_AT: Sequelize.literal("GETDATE()"),

      Export_Type: 1
    };

    console.log("PO MASTER PAYLOAD:", poMstPayload);

    // =====================================================
    // 8. SAVE MASTER
    // =====================================================

    const mstResult = await POMst.create(
      poMstPayload,
      { transaction: t }
    );

    const TRAN_ID = mstResult.TRAN_ID;

    if (!TRAN_ID) {
      throw new Error("Purchase Order master save failed");
    }
    // Direct PO: its own TRAN_ID becomes root LINKED_TRAN_ID
    if (sourceType !== 1) {
      await POMst.update(
        {
          LINKED_TRAN_ID: TRAN_ID
        },
        {
          where: { TRAN_ID },
          transaction: t
        }
      );
    }

    // =====================================================
    // 9. SAVE DETAILS
    // =====================================================

    for (const item of validatedDetails) {
      item.TRAN_ID = TRAN_ID;

      await PODtl.create(
        item,
        { transaction: t }
      );
    }

    // =====================================================
    // 10. COMMIT
    // =====================================================

    await t.commit();

    return res.status(200).send({
      Status: true,
      Message: "Purchase Order saved successfully",

      TRAN_ID,
      DOC_NO: docNo,

      SOURCE_TYPE: sourceType,
      REF_TRAN_ID: sourceType === 1 ? refTranId : null,

      TOTAL_APPR_LEVELS: approvalLevels.length,
      NEXT_LEVEL_APPR_CODE:
        approvalLevels.find(x => x.level === 1)?.code,

      SUB_TOTAL: subTotal,
      DISCOUNT_AMOUNT: discountTotal,
      GST_AMOUNT: gstTotal,
      NET_AMOUNT: netTotal
    });

  } catch (error) {
    console.error("savePurchaseOrder ERROR:", error);

    if (t && !t.finished) {
      await t.rollback();
    }

    return res.status(500).send({
      Status: false,
      Message: error.message || "Failed to save Purchase Order"
    });

  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};




// approve matrix page code


// Dropdown data (Department + Branch) - tera AssetRequestPoNumber wala hi query
exports.POApprovalMatrixMaster = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const [Department] = await sequelize.query(
      `select Misc_Name as label,CAST(Misc_Code AS VARCHAR) as value from Misc_Mst where Misc_Type=630 and Export_Type<3`
    );
    const [Branches] = await sequelize.query(
      `select CAST(Godw_Code AS VARCHAR) AS value , Godw_Name AS label FROM Godown_Mst WHERE ISNULL(Export_type, 0) < 3`
    );
    res.status(200).send({ Department, Branches });
  } catch (e) {
    console.error(e);
    res.status(500).send({ Status: false, Message: "Error occurred while fetching data" });
  } finally {
    if (sequelize) await sequelize.close();
  }
};

// Active rows ko wapas bands me group karke deta hai
const MATRIX_TABLE = "Department_Branch_Approval_Matrix";
const PO_MODULE = "Purchase_Order";
const PR_MODULE = "Purchase_Request";

// Existing active rows ko bands me group karke deta hai
// body: { module: "PR" }  -> PR ka matrix (copy ke liye), warna PO ka
exports.GetPOApprovalMatrix = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const moduleCode = req.body.module === "PR" ? PR_MODULE : PO_MODULE;

    const [rows] = await sequelize.query(
      `SELECT department, branch,
        approver1_A, approver1_B, approver2_A, approver2_B, approver3_A, approver3_B,
        APPROVER1_MINLIMIT, APPROVER1_MAXLIMIT
       FROM ${MATRIX_TABLE}
       WHERE module_code = :m AND ValidTo > GETDATE() AND ValidFrom <= GETDATE()`,
      { replacements: { m: moduleCode } }
    );

    const s = (v) => (v == null ? "" : String(v));

    // Step 1: same approvers + same limit wale rows ek group me, group ke andar branch -> departments
    const byKey = {};
    rows.forEach((r) => {
      const key = [r.approver1_A, r.approver1_B, r.approver2_A, r.approver2_B, r.approver3_A, r.approver3_B, r.APPROVER1_MINLIMIT, r.APPROVER1_MAXLIMIT].map(s).join("|");
      if (!byKey[key]) {
        byKey[key] = {
          from: r.APPROVER1_MINLIMIT ?? 0,
          to: r.APPROVER1_MAXLIMIT ?? "",
          l1: { a: s(r.approver1_A), b: s(r.approver1_B) },
          l2: { a: s(r.approver2_A), b: s(r.approver2_B) },
          l3: { a: s(r.approver3_A), b: s(r.approver3_B) },
          br: {},
        };
      }
      const br = s(r.branch);
      if (!byKey[key].br[br]) byKey[key].br[br] = new Set();
      byKey[key].br[br].add(s(r.department));
    });

    // Step 2: jin branches ke departments bilkul same hain unhe ek band me jodo
    // (isse band hamesha rectangle rehta hai, save par extra rows nahi banti)
    const bands = [];
    Object.values(byKey).forEach((g) => {
      const bySig = {};
      Object.entries(g.br).forEach(([branch, depts]) => {
        const list = [...depts].sort();
        const sig = list.join(",");
        if (!bySig[sig]) bySig[sig] = { departments: list, branches: [] };
        bySig[sig].branches.push(branch);
      });
      Object.values(bySig).forEach((x) =>
        bands.push({
          departments: x.departments,
          branches: x.branches,
          from: g.from, to: g.to, l1: g.l1, l2: g.l2, l3: g.l3,
        })
      );
    });

    bands.sort((x, y) => Number(x.from) - Number(y.from));
    bands.forEach((b, i) => (b.id = i + 1));

    res.status(200).send({ Status: true, bands });
  } catch (e) {
    console.error(e);
    res.status(500).send({ Status: false, Message: "Error occurred while fetching data" });
  } finally {
    if (sequelize) await sequelize.close();
  }
};

exports.SavePOApprovalMatrix = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const { bands, EmpCode } = req.body;
    console.log(req.body, "req.body")
    if (!Array.isArray(bands) || !bands.length)
      return res.status(400).send({ Status: false, Message: "Please add at least one band" });

    for (let i = 0; i < bands.length; i++) {
      const b = bands[i], n = i + 1;
      if (!b.departments?.length || !b.branches?.length)
        return res.status(400).send({ Status: false, Message: `Band ${n}: Please select Department and Branch` });
      if (!b.l1?.a)
        return res.status(400).send({ Status: false, Message: `Band ${n}: L1 Approver A is mandatory` });
      if ((b.l3?.a || b.l3?.b) && !b.l2?.a)
        return res.status(400).send({ Status: false, Message: `Band ${n}: Please set L2 before L3` });
      if ((b.l1?.b && !b.l1?.a) || (b.l2?.b && !b.l2?.a) || (b.l3?.b && !b.l3?.a))
        return res.status(400).send({ Status: false, Message: `Band ${n}: Please select Approver A before Approver B` });
      const from = Number(b.from) || 0;
      const to = b.to === "" || b.to == null ? null : Number(b.to);
      if (to !== null && to < from)
        return res.status(400).send({ Status: false, Message: `Band ${n}: "Value To" must be greater than "Value From"` });
    }

    // Amount ranges must not overlap for the same branch + department
    const rng = (b) => [Number(b.from) || 0, b.to === "" || b.to == null ? Infinity : Number(b.to)];
    for (let i = 0; i < bands.length; i++) {
      for (let j = i + 1; j < bands.length; j++) {
        const a = bands[i], b = bands[j];
        if (!a.departments.some((d) => b.departments.includes(d))) continue;
        if (!a.branches.some((x) => b.branches.includes(x))) continue;
        const [aF, aT] = rng(a), [bF, bT] = rng(b);
        if (aF <= bT && bF <= aT)
          return res.status(400).send({ Status: false, Message: `Band ${i + 1} and Band ${j + 1} have overlapping amount ranges for the same branch/department` });
      }
    }

    const nv = (v) => (v === "" || v == null ? null : v);
    const rows = [];
    bands.forEach((b) => {
      const from = Number(b.from) || 0;
      const to = b.to === "" || b.to == null ? null : Number(b.to);
      const lv = (l) => (l?.a ? { a: nv(l.a), b: nv(l.b) } : { a: null, b: null });
      const l1 = lv(b.l1), l2 = lv(b.l2), l3 = lv(b.l3);
      b.departments.forEach((d) =>
        b.branches.forEach((br) =>
          rows.push([
            PO_MODULE, d, br,
            l1.a, l1.b, null, l2.a, l2.b, null, l3.a, l3.b, null,
            EmpCode,
            l1.a ? from : null, l1.a ? to : null,
            l2.a ? from : null, l2.a ? to : null,
            l3.a ? from : null, l3.a ? to : null,
          ])
        )
      );
    });

    await sequelize.transaction(async (t) => {

      // STEP 1: Delete all previous PO Approval Matrix records
      await sequelize.query(
        `DELETE FROM ${MATRIX_TABLE}
     WHERE module_code = :m`,
        {
          replacements: { m: PO_MODULE },
          transaction: t
        }
      );

      // STEP 2: Insert fresh records
      const CHUNK = 100;

      for (let i = 0; i < rows.length; i += CHUNK) {

        const part = rows.slice(i, i + CHUNK);

        const ph = part
          .map(() => `(?,?,?,?,?,?,?,?,?,?,?,?,GETDATE(),?,?,?,?,?,?,?)`)
          .join(",");

        await sequelize.query(
          `INSERT INTO ${MATRIX_TABLE}
      (
        module_code,
        department,
        branch,
        approver1_A,
        approver1_B,
        approver1_C,
        approver2_A,
        approver2_B,
        approver2_C,
        approver3_A,
        approver3_B,
        approver3_C,
        Created_At,
        Created_by,
        APPROVER1_MINLIMIT,
        APPROVER1_MAXLIMIT,
        APPROVER2_MINLIMIT,
        APPROVER2_MAXLIMIT,
        APPROVER3_MINLIMIT,
        APPROVER3_MAXLIMIT
      )
      VALUES ${ph}`,
          {
            replacements: part.flat(),
            transaction: t
          }
        );
      }

    });

    res.status(200).send({ Status: true, Message: "PO Approval Matrix saved successfully", Rows: rows.length });
  } catch (e) {
    console.error(e);
    res.status(500).send({ Status: false, Message: "Error occurred while saving" });
  } finally {
    if (sequelize) await sequelize.close();
  }
};

exports.getVendorList = async function (req, res) {
  let sequelize;

  try {
    const compcode =
      req.headers.compcode || req.body?.compcode;

    if (!compcode) {
      return res.status(400).send({
        Status: false,
        Message: "Company code is required",
        Result: null,
      });
    }

    sequelize = await dbname(req, compcode);

    const {
      Export_Type = 1,
      search = null,
    } = req.body || {};

    const query = `
      SELECT
        id,
        vendor_code,
        vendor_name,
        contact_person,
        mobile,
        email,
        address1,
        address2,
        gstin,
        pan,
        status

      FROM Vendor_Request

      WHERE
        ISNULL(Export_Type, 0) = :Export_Type

        AND (
          :search IS NULL
          OR vendor_name LIKE '%' + :search + '%'
          OR vendor_code LIKE '%' + :search + '%'
          OR contact_person LIKE '%' + :search + '%'
          OR mobile LIKE '%' + :search + '%'
          OR email LIKE '%' + :search + '%'
          OR gstin LIKE '%' + :search + '%'
          OR pan LIKE '%' + :search + '%'
        )

      ORDER BY id DESC
    `;

    const [result] = await sequelize.query(query, {
      replacements: {
        Export_Type: Number(Export_Type),
        search: search?.trim() || null,
      },
    });

    return res.status(200).send({
      Status: true,
      Message: "Vendor list fetched successfully",
      Result: result,
      TotalRecords: result.length,
    });

  } catch (e) {
    console.error("getVendorList Error:", e);

    return res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching vendor list",
      Result: null,
      Error: e.message,
    });

  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};


exports.ViewProductforPurchaseByCat = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const Subcategory = req.body.Subcategory;
    const Category = req.body.Category;

    let whereClause = "WHERE 1 = 1";
    const replacements = {};

    if (Category) {
      whereClause += " AND Asset_Product.Category = :Category";
      replacements.Category = Category;
    }

    if (Subcategory) {
      whereClause += " AND Asset_Product.Subcategory = :Subcategory";
      replacements.Subcategory = Subcategory;
    }

    const result = await sequelize.query(
      `SELECT (Select name from Assets_Group where Assets_Group.id = Asset_Product.Category) as Category_Name, 
        (select name from Assets_Group_Subcategory where Assets_Group_Subcategory.id = Asset_Product.Subcategory) as Subcategory_Name,
        CASE WHEN ITEM_TYPE = '1' THEN 'Parts'
            WHEN ITEM_TYPE = '2' THEN 'Service'
          WHEN ITEM_TYPE = '3' THEN 'Capital Goods'
          END AS ITEM_TYPE_NAME, 
          (SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 72 AND CAST(Misc_Mst.Misc_Code AS VARCHAR(50)) = CAST(Asset_Product.UOM1 AS VARCHAR(50))) AS UOM1Name,
          Name,UTD,Model,Location,Qty,Asset_Nature,Unit_Rate FROM Asset_Product ${whereClause}`,
      { replacements }
    );

    res.status(200).send({
      result: result ? result[0] : [],
    });
  } catch (e) {
    console.error(e);
    res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching data",
      Query: "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};


exports.getPurchaseOrderView = async function (req, res) {
  let sequelize;

  try {
    sequelize = await dbname(req, req.headers.compcode);

    const tranId = req.query.TRAN_ID
      ? Number(req.query.TRAN_ID)
      : null;

    // =====================================================
    // 1. VALIDATE TRAN_ID
    // =====================================================

    if (
      req.query.TRAN_ID &&
      (!Number.isInteger(tranId) || tranId <= 0)
    ) {
      return res.status(400).send({
        Status: false,
        Message: "Invalid Purchase Order TRAN_ID"
      });
    }

    // =====================================================
    // 2. COMMON FILTERS
    // =====================================================

    const docStatus = req.query.DOC_STATUS;
    const sourceType = req.query.SOURCE_TYPE;
    const search = req.query.SEARCH || null;
    const includeItems = Number(req.query.INCLUDE_ITEMS || req.body?.INCLUDE_ITEMS) === 1;

    const dateFrom = req.query.DATE_FROM || null;
    const dateTo = req.query.DATE_TO || null;

    const page = Math.max(1, Number(req.query.PAGE) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number(req.query.LIMIT) || 20)
    );
    const offset = (page - 1) * limit;

    // =====================================================
    // 3. SINGLE PO VIEW
    // =====================================================

    if (tranId) {
      const [masterRows] = await sequelize.query(
        `
          SELECT
              PM.*,

              -- Source PR information
              PRM.DOC_NO AS PR_DOC_NO,
              PRM.DOC_DATE AS PR_DOC_DATE,
              PRM.REQUEST_TYPE AS PR_REQUEST_TYPE,
              PRM.DEPARTMENT_ID AS PR_DEPARTMENT_ID,
              PRM.BRANCH_ID AS PR_BRANCH_ID,
              PRM.REQUESTED_BY AS PR_REQUESTED_BY,

              -- Company / Delivery Address from Comp_Mst
              CM.Comp_Name,
              CM.Comp_Add1,
              CM.Comp_Add2,
              CM.Comp_Add3,
              CM.City AS Comp_City,
              CM.State AS Comp_State,
              CM.GSTIN AS Comp_GSTIN

          FROM PO_MST PM

          LEFT JOIN PO_MST PRM
              ON PRM.TRAN_ID = PM.REF_TRAN_ID
             AND PRM.TRAN_TYPE = 1
             AND PRM.Export_Type < 3

          LEFT JOIN Comp_Mst CM
              ON CM.Comp_Code = COALESCE(PM.DELIVERY_BRANCH_ID, PM.BRANCH_ID, PM.LOC_CODE)

          WHERE PM.TRAN_ID = :tranId
            AND PM.TRAN_TYPE = 2
            AND PM.Export_Type < 3
        `,
        {
          replacements: { tranId }
        }
      );

      if (!masterRows.length) {
        return res.status(404).send({
          Status: false,
          Message: "Purchase Order not found"
        });
      }

      const master = masterRows[0];

      // =================================================
      // 4. PURCHASE ORDER DETAILS
      // =================================================

      const [detailRowsRaw] = await sequelize.query(
        `
          SELECT
              PD.*,

              -- Original PR item information
              PRD.UTD AS PR_DETAIL_UTD,
              PRD.ITEM_ID AS PR_ITEM_ID,
              PRD.ITEM_NAME AS PR_ITEM_NAME,
              PRD.CATEGORY_ID AS PR_CATEGORY_ID,
              PRD.CATEGORY_NAME AS PR_CATEGORY_NAME,
              PRD.SUB_CATEGORY_ID AS PR_SUB_CATEGORY_ID,
              PRD.SUB_CATEGORY_NAME AS PR_SUB_CATEGORY_NAME,
              PRD.REQUEST_QTY AS PR_REQUEST_QTY,
              PRD.APPROVED_QTY AS PR_APPROVED_QTY,

              -- Same-vendor HSN & GST fallback from Vendor_Request_Rate
              VRR.hsn AS FALLBACK_HSN,
              VRR.gst AS FALLBACK_GST

          FROM PO_DTL PD

          LEFT JOIN PO_DTL PRD
              ON PRD.UTD = PD.REF_DTL_ID

          OUTER APPLY (
              SELECT TOP 1 r.hsn, r.gst
              FROM Vendor_Request_Rate r
              WHERE r.request_id = :vendorId
                AND CAST(r.item_code AS VARCHAR(100)) = CAST(PD.ITEM_ID AS VARCHAR(100))
                AND (ISNULL(r.hsn, '') <> '' OR ISNULL(r.gst, 0) > 0)
              ORDER BY r.id DESC
          ) VRR

          WHERE PD.TRAN_ID = :tranId
            AND PD.Export_Type < 3

          ORDER BY PD.SR_NO ASC, PD.UTD ASC
        `,
        {
          replacements: { tranId, vendorId: master.VENDOR_ID ?? null }
        }
      );

      const detailRows = detailRowsRaw.map(({ FALLBACK_HSN, FALLBACK_GST, ...d }) => ({
        ...d,
        HSN_CODE: d.HSN_CODE || FALLBACK_HSN || null,
        GST_PERCT: Number(d.GST_PERCT || 0) > 0 ? Number(d.GST_PERCT) : Number(FALLBACK_GST || 0),
      }));

      // =================================================
      // 5. RESPONSE
      // =================================================

      return res.status(200).send({
        Status: true,
        Message: "Purchase Order fetched successfully",

        Data: {
          PO_MST: master,
          PO_DTL: detailRows
        }
      });
    }

    // =====================================================
    // 6. PURCHASE ORDER LIST
    // =====================================================

    const whereConditions = [
      "PM.TRAN_TYPE = 2",
      "PM.Export_Type < 3"
    ];

    const replacements = {
      offset,
      limit
    };

    if (docStatus !== undefined && docStatus !== "") {
      whereConditions.push("PM.DOC_STATUS = :docStatus");
      replacements.docStatus = Number(docStatus);
    }

    if (sourceType !== undefined && sourceType !== "") {
      whereConditions.push("PM.SOURCE_TYPE = :sourceType");
      replacements.sourceType = Number(sourceType);
    }

    if (dateFrom) {
      whereConditions.push("CAST(PM.DOC_DATE AS DATE) >= :dateFrom");
      replacements.dateFrom = dateFrom;
    }

    if (dateTo) {
      whereConditions.push("CAST(PM.DOC_DATE AS DATE) <= :dateTo");
      replacements.dateTo = dateTo;
    }

    if (search) {
      whereConditions.push(`
        (
          PM.DOC_NO LIKE :search
          OR PM.VENDOR_NAME LIKE :search
          OR PM.VENDOR_ID LIKE :search
        )
      `);
      replacements.search = `%${search}%`;
    }

    const whereClause = whereConditions.join(" AND ");

    // =====================================================
    // 7. TOTAL COUNT
    // =====================================================

    const [countRows] = await sequelize.query(
      `
        SELECT COUNT(1) AS TOTAL_RECORDS
        FROM PO_MST PM
        WHERE ${whereClause}
      `,
      {
        replacements
      }
    );

    // =====================================================
    // 8. MASTER LIST
    // =====================================================

    const [listRows] = await sequelize.query(
      `
        SELECT
            PM.*,

            PRM.DOC_NO AS PR_DOC_NO,
            PRM.DOC_DATE AS PR_DOC_DATE,
            ISNULL(ITEM_SUM.ITEM_COUNT, 0) AS ITEM_COUNT,
            ITEM_SUM.FIRST_ITEM_NAME

        FROM PO_MST PM

        LEFT JOIN PO_MST PRM
            ON PRM.TRAN_ID = PM.REF_TRAN_ID
           AND PRM.TRAN_TYPE = 1
           AND PRM.Export_Type < 3

        OUTER APPLY (
            SELECT
                COUNT(1) AS ITEM_COUNT,
                MAX(CASE WHEN RN = 1 THEN COALESCE(NULLIF(ITEM_NAME, ''), NULLIF(ITEM_DESC, ''), NULLIF(OTHER_ITEM, '')) END) AS FIRST_ITEM_NAME
            FROM (
                SELECT
                    PD.ITEM_NAME,
                    PD.ITEM_DESC,
                    PD.OTHER_ITEM,
                    ROW_NUMBER() OVER (ORDER BY PD.SR_NO ASC, PD.UTD ASC) AS RN
                FROM PO_DTL PD
                WHERE PD.TRAN_ID = PM.TRAN_ID
                  AND ISNULL(PD.Export_Type, 0) < 3
            ) X
        ) ITEM_SUM

        WHERE ${whereClause}

        ORDER BY PM.TRAN_ID DESC

        OFFSET :offset ROWS
        FETCH NEXT :limit ROWS ONLY
      `,
      {
        replacements
      }
    );

    let finalRows = listRows;

    if (includeItems && listRows.length) {
      const tranIds = listRows.map((r) => r.TRAN_ID).filter(Boolean);
      if (tranIds.length) {
        const [dtlRows] = await sequelize.query(
          `
            SELECT PD.*
            FROM PO_DTL PD
            WHERE PD.TRAN_ID IN (:tranIds)
              AND ISNULL(PD.Export_Type, 0) < 3
            ORDER BY PD.SR_NO ASC, PD.UTD ASC
          `,
          {
            replacements: { tranIds }
          }
        );
        const dtlByTran = new Map();
        dtlRows.forEach((d) => {
          const key = String(d.TRAN_ID);
          if (!dtlByTran.has(key)) dtlByTran.set(key, []);
          dtlByTran.get(key).push(d);
        });
        finalRows = listRows.map((r) => ({
          ...r,
          PO_DTL: dtlByTran.get(String(r.TRAN_ID)) || []
        }));
      }
    }

    return res.status(200).send({
      Status: true,
      Message: "Purchase Order list fetched successfully",

      Data: finalRows,

      Pagination: {
        PAGE: page,
        LIMIT: limit,
        TOTAL_RECORDS: Number(
          countRows[0]?.TOTAL_RECORDS || 0
        ),
        TOTAL_PAGES: Math.ceil(
          Number(countRows[0]?.TOTAL_RECORDS || 0) / limit
        )
      }
    });

  } catch (error) {
    console.error("getPurchaseOrderView ERROR:", error);

    return res.status(500).send({
      Status: false,
      Message: error.message || "Failed to fetch Purchase Orders"
    });

  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};


exports.PurchaseOrderApprovalView = async function (req, res) {
  let sequelize;

  try {
    sequelize = await dbname(req, req.headers.compcode);

    const { empcode, loc_code, from_date, to_date } = req.body;

    if (!empcode) {
      return res.status(400).send({
        Status: false,
        Message: "Employee code is required"
      });
    }

    const result = await sequelize.query(`
      SELECT
        PM.TRAN_ID,
        PM.TRAN_TYPE,
        PM.DOC_NO,
        PM.DOC_DATE,
        PM.REF_TRAN_ID,
        PM.SOURCE_TYPE,

        PM.DEPARTMENT_ID,
        DM.Misc_Name AS DEPARTMENT_NAME,

        PM.BRANCH_ID,
        B1.Godw_Name AS BRANCH_NAME,

        PM.DELIVERY_BRANCH_ID,
        B2.Godw_Name AS DELIVERY_BRANCH_NAME,

        PM.REQUESTED_BY,
        PM.VENDOR_ID,
        PM.VENDOR_NAME,

        PM.SUB_TOTAL,
        PM.DISCOUNT_AMOUNT,
        PM.TAXABLE_AMOUNT,
        PM.GST_AMOUNT,
        PM.ROUND_OFF,
        PM.NET_AMOUNT,

        PM.DOC_STATUS,
        PM.REMARK,
        PM.DOCUMENT_PATH,
        PM.LOC_CODE,
        B3.Godw_Name AS LOCATION_NAME,

        PM.CREATED_BY,
        PM.CREATED_AT,
        PM.CURRENT_APPR_LEVEL,
        PM.TOTAL_APPR_LEVELS,
        PM.NEXT_LEVEL_APPR_CODE,
        PM.APPR_PENDING_SINCE,

        DATEDIFF(HOUR, PM.APPR_PENDING_SINCE, GETDATE()) AS PENDING_HOURS,

        CASE
          WHEN PM.CURRENT_APPR_LEVEL = 1 THEN PM.APPR_1_CODE
          WHEN PM.CURRENT_APPR_LEVEL = 2 THEN PM.APPR_2_CODE
          WHEN PM.CURRENT_APPR_LEVEL = 3 THEN PM.APPR_3_CODE
        END AS CURRENT_APPROVER,

        CASE
          WHEN PM.CURRENT_APPR_LEVEL = 1 THEN PM.APPR_1_STATUS
          WHEN PM.CURRENT_APPR_LEVEL = 2 THEN PM.APPR_2_STATUS
          WHEN PM.CURRENT_APPR_LEVEL = 3 THEN PM.APPR_3_STATUS
        END AS CURRENT_APPROVAL_STATUS,

        PM.APPR_1_CODE,
        PM.APPR_1_STATUS,
        PM.APPR_1_DATE,
        PM.APPR_1_REMARK,

        PM.APPR_2_CODE,
        PM.APPR_2_STATUS,
        PM.APPR_2_DATE,
        PM.APPR_2_REMARK,

        PM.APPR_3_CODE,
        PM.APPR_3_STATUS,
        PM.APPR_3_DATE,
        PM.APPR_3_REMARK,

        PM.APPROVED_AT,
        PM.MODIFIED_BY,
        PM.MODIFIED_AT

      FROM PO_MST PM

      LEFT JOIN Godown_Mst B1
        ON B1.Godw_Code = PM.BRANCH_ID
        AND ISNULL(B1.Export_Type, 0) < 3

      LEFT JOIN Godown_Mst B2
        ON B2.Godw_Code = PM.DELIVERY_BRANCH_ID
        AND ISNULL(B2.Export_Type, 0) < 3

      LEFT JOIN Godown_Mst B3
        ON B3.Godw_Code = PM.LOC_CODE
        AND ISNULL(B3.Export_Type, 0) < 3

      LEFT JOIN Misc_Mst DM
        ON CAST(DM.Misc_Code AS VARCHAR) = CAST(PM.DEPARTMENT_ID AS VARCHAR)
        AND DM.Misc_Type = 630
        AND ISNULL(DM.Export_Type, 0) < 3

      WHERE
        PM.TRAN_TYPE = 2
        AND ISNULL(PM.Export_Type, 0) < 3
        AND (
  PM.NEXT_LEVEL_APPR_CODE = :empcode
  OR PM.APPR_1_CODE = :empcode
  OR PM.APPR_2_CODE = :empcode
  OR PM.APPR_3_CODE = :empcode
)
        AND (
          :loc_code IS NULL
          OR PM.LOC_CODE = :loc_code
        )

        AND (
          :from_date IS NULL
          OR CAST(PM.DOC_DATE AS DATE) >= CAST(:from_date AS DATE)
        )

        AND (
          :to_date IS NULL
          OR CAST(PM.DOC_DATE AS DATE) <= CAST(:to_date AS DATE)
        )

      ORDER BY PM.APPR_PENDING_SINCE ASC
    `, {
      replacements: {
        empcode,
        loc_code: loc_code || null,
        from_date: from_date || null,
        to_date: to_date || null
      },
      type: sequelize.QueryTypes.SELECT
    });

    const tranIds = result.map(item => item.TRAN_ID);

    let detailData = [];

    if (tranIds.length > 0) {
      detailData = await sequelize.query(`
        SELECT *
        FROM PO_DTL
        WHERE TRAN_ID IN (:tranIds)
          AND ISNULL(Export_Type, 0) < 3
        ORDER BY TRAN_ID, SR_NO
      `, {
        replacements: { tranIds },
        type: sequelize.QueryTypes.SELECT
      });
    }

    const finalData = result.map(item => ({
      ...item,
      PO_DTL: detailData.filter(
        detail => String(detail.TRAN_ID) === String(item.TRAN_ID)
      )
    }));

    return res.status(200).send({
      Status: true,
      Message: "Purchase Order Approval Data Fetched Successfully",
      Count: finalData.length,
      Data: finalData
    });

  } catch (error) {
    console.error("PurchaseOrderApprovalView ERROR:", error);

    return res.status(500).send({
      Status: false,
      Message: "Error while fetching Purchase Order Approval Data",
      Error: error.message
    });

  } finally {
    if (sequelize) await sequelize.close();
  }
};

exports.PurchaseOrderApprovalUpdate = async function (req, res) {
  let sequelize;
  let t;

  try {
    sequelize = await dbname(req, req.headers.compcode);
    t = await sequelize.transaction();

    const {
      TRAN_ID,
      empcode,
      ACTION,
      REMARK
    } = req.body;

    // =====================================================
    // 1. BASIC VALIDATION
    // =====================================================

    if (!TRAN_ID || !empcode || !ACTION) {
      throw new Error("TRAN_ID, empcode and ACTION are required");
    }

    const action = String(ACTION).trim().toUpperCase();

    if (!["APPROVE", "HOLD", "REJECT"].includes(action)) {
      throw new Error("Invalid ACTION. Use APPROVE, HOLD or REJECT");
    }

    if (!String(REMARK || "").trim()) {
      throw new Error("Remark is required");
    }

    const cleanRemark = String(REMARK).trim();
    const cleanEmpCode = String(empcode).trim();

    // =====================================================
    // 2. GET PO WITH ROW LOCK
    // =====================================================

    const [po] = await sequelize.query(
      `
        SELECT *
        FROM PO_MST WITH (UPDLOCK, HOLDLOCK)
        WHERE TRAN_ID = :TRAN_ID
          AND TRAN_TYPE = 2
          AND ISNULL(Export_Type, 0) < 3
      `,
      {
        replacements: { TRAN_ID },
        type: Sequelize.QueryTypes.SELECT,
        transaction: t
      }
    );

    if (!po) {
      throw new Error("Purchase Order not found");
    }

    // Pending = 1, Hold = 4
    if (![1, 4].includes(Number(po.DOC_STATUS))) {
      throw new Error("Purchase Order is not pending or on hold");
    }

    // =====================================================
    // 3. CURRENT APPROVAL LEVEL
    // =====================================================

    const currentLevel = Number(po.CURRENT_APPR_LEVEL || 0);
    const totalLevels = Number(po.TOTAL_APPR_LEVELS || 0);

    if (![1, 2, 3].includes(currentLevel)) {
      throw new Error("Invalid current approval level");
    }

    if (totalLevels <= 0 || totalLevels > 3) {
      throw new Error("Invalid total approval levels");
    }

    const levelColumns = {
      1: {
        code: "APPR_1_CODE",
        status: "APPR_1_STATUS",
        date: "APPR_1_DATE",
        remark: "APPR_1_REMARK"
      },
      2: {
        code: "APPR_2_CODE",
        status: "APPR_2_STATUS",
        date: "APPR_2_DATE",
        remark: "APPR_2_REMARK"
      },
      3: {
        code: "APPR_3_CODE",
        status: "APPR_3_STATUS",
        date: "APPR_3_DATE",
        remark: "APPR_3_REMARK"
      }
    };

    const columns = levelColumns[currentLevel];

    // =====================================================
    // 4. APPROVER AUTHORIZATION
    // =====================================================

    const currentApprover = String(
      po[columns.code] || ""
    ).trim();

    const nextLevelApprover = String(
      po.NEXT_LEVEL_APPR_CODE || ""
    ).trim();

    if (
      !currentApprover ||
      currentApprover.toLowerCase() !== cleanEmpCode.toLowerCase() ||
      nextLevelApprover.toLowerCase() !== cleanEmpCode.toLowerCase()
    ) {
      throw new Error("You are not authorized for this approval level");
    }

    // =====================================================
    // 5. CURRENT LEVEL STATUS VALIDATION
    // =====================================================

    const currentApprovalStatus =
      po[columns.status] == null
        ? 1
        : Number(po[columns.status]);

    console.log(currentApprovalStatus, "currentApprovalStatus");

    // Pending = 1, NULL = Not processed, Hold = 4
    if (![1, 4].includes(currentApprovalStatus)) {
      throw new Error("Current approval level is already processed");
    }

    // =====================================================
    // 6. NUMERIC APPROVAL STATUS
    // =====================================================

    let approvalStatus = 1;
    let newDocStatus = Number(po.DOC_STATUS);

    let nextLevel = currentLevel;
    let nextApprover = cleanEmpCode;
    let message = "";

    // Pending = 1
    // Approved = 2
    // Rejected = 3
    // Hold = 4

    if (action === "APPROVE") {
      approvalStatus = 2;

      // Find next configured approval level.
      // Example: L1 configured, L2 blank, L3 configured.
      let nextConfiguredLevel = null;

      for (let level = currentLevel + 1; level <= 3; level++) {
        const configuredApprover = po[levelColumns[level].code];

        if (
          configuredApprover !== null &&
          configuredApprover !== undefined &&
          String(configuredApprover).trim() !== ""
        ) {
          nextConfiguredLevel = level;
          break;
        }
      }

      if (nextConfiguredLevel !== null) {
        // Next approval is pending
        nextLevel = nextConfiguredLevel;
        nextApprover = String(
          po[levelColumns[nextConfiguredLevel].code]
        ).trim();

        newDocStatus = 1;

        message = "Approval completed. Sent to next approval level";
      } else {
        // Final approval completed
        nextLevel = currentLevel;
        nextApprover = null;
        newDocStatus = 2;

        message = "Purchase Order approved successfully";
      }
    }

    if (action === "HOLD") {
      approvalStatus = 4;

      // Same approver and same level will remain pending
      nextLevel = currentLevel;
      nextApprover = cleanEmpCode;
      newDocStatus = 4;

      message = "Purchase Order put on hold";
    }

    if (action === "REJECT") {
      approvalStatus = 3;

      nextLevel = currentLevel;
      nextApprover = null;
      newDocStatus = 3;

      message = "Purchase Order rejected successfully";
    }

    // =====================================================
    // 7. UPDATE APPROVAL
    // =====================================================

    await sequelize.query(
      `
        UPDATE PO_MST
        SET
          ${columns.status} = :approvalStatus,
          ${columns.date} = GETDATE(),
          ${columns.remark} = :remark,

          DOC_STATUS = :docStatus,
          CURRENT_APPR_LEVEL = :nextLevel,
          NEXT_LEVEL_APPR_CODE = :nextApprover,

          APPR_PENDING_SINCE =
            CASE
              WHEN :docStatus IN (1, 4) THEN GETDATE()
              ELSE NULL
            END,

          APPROVED_AT =
            CASE
              WHEN :docStatus = 2 THEN GETDATE()
              ELSE NULL
            END,

          MODIFIED_BY = :empcode,
          MODIFIED_AT = GETDATE()

        WHERE TRAN_ID = :TRAN_ID
          AND TRAN_TYPE = 2
          AND ISNULL(Export_Type, 0) < 3
      `,
      {
        replacements: {
          TRAN_ID,
          approvalStatus,
          remark: cleanRemark,
          docStatus: newDocStatus,
          nextLevel,
          nextApprover,
          empcode: cleanEmpCode
        },
        transaction: t
      }
    );

    // =====================================================
    // 8. COMMIT
    // =====================================================

    await t.commit();

    return res.status(200).send({
      Status: true,
      Message: message,
      Data: {
        TRAN_ID,
        ACTION: action,
        APPROVAL_STATUS: approvalStatus,
        CURRENT_APPR_LEVEL: nextLevel,
        TOTAL_APPR_LEVELS: totalLevels,
        NEXT_LEVEL_APPR_CODE: nextApprover,
        DOC_STATUS: newDocStatus
      }
    });

  } catch (error) {
    if (t && !t.finished) {
      try {
        await t.rollback();
      } catch (rollbackError) {
        console.error("Approval rollback error:", rollbackError);
      }
    }

    console.error("PurchaseOrderApprovalUpdate ERROR:", error);

    return res.status(500).send({
      Status: false,
      Message: error.message || "Error while updating Purchase Order approval"
    });

  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};



exports.getPurchaseRequestViewInGrn = async function (req, res) {
  let sequelize;

  try {
    sequelize = await dbname(req, req.headers.compcode);

    const { TRAN_ID } = req.body;

    const replacements = {};
    let where = `
      PM.TRAN_TYPE = 2
      AND PM.DOC_STATUS IN (2, 7)
      AND ISNULL(PM.Export_Type, 0) < 3
    `;

    if (TRAN_ID) {
      where += ` AND PM.TRAN_ID = :TRAN_ID`;
      replacements.TRAN_ID = TRAN_ID;
    }

    const [POList] = await sequelize.query(`
      SELECT
        PM.TRAN_ID,
        PM.DOC_NO,
        PM.DOC_DATE,
        PM.VENDOR_ID,
        PM.VENDOR_NAME,
        PM.DEPARTMENT_ID,
        PM.BRANCH_ID,
        PM.DOC_STATUS,
        PM.NET_AMOUNT,
        PM.INVOICE_NO,
        PM.INVOICE_DATE,
        PM.REF_TRAN_ID,
        ISNULL(SUM(PD.ORDER_QTY), 0) AS TOTAL_ORDER_QTY,
        ISNULL(SUM(PD.RECEIVED_QTY), 0) AS TOTAL_RECEIVED_QTY,
        ISNULL(SUM(PD.SHORT_QTY), 0) AS TOTAL_SHORT_QTY,
        ISNULL(SUM(PD.PENDING_QTY), 0) AS TOTAL_PENDING_QTY
      FROM PO_MST PM
      INNER JOIN PO_DTL PD
        ON PD.TRAN_ID = PM.TRAN_ID
        AND ISNULL(PD.Export_Type, 0) < 3
      WHERE ${where}
      GROUP BY
        PM.TRAN_ID, PM.DOC_NO, PM.DOC_DATE,
        PM.VENDOR_ID, PM.VENDOR_NAME,
        PM.DEPARTMENT_ID, PM.BRANCH_ID,
        PM.DOC_STATUS, PM.NET_AMOUNT,
        PM.INVOICE_NO, PM.INVOICE_DATE,
        PM.REF_TRAN_ID
      HAVING SUM(ISNULL(PD.PENDING_QTY, 0)) > 0
      ORDER BY PM.TRAN_ID DESC
    `, {
      replacements,
      type: sequelize.QueryTypes.SELECT
    });

    if (TRAN_ID && POList.length === 0) {
      return res.status(404).send({
        Status: false,
        Message: "PO not found or no pending items available",
        Data: null
      });
    }

    const POIds = POList.map(x => x.TRAN_ID);

    let PODetails = [];

    if (POIds.length > 0) {
      PODetails = await sequelize.query(`
        SELECT
          PD.UTD,
          PD.TRAN_ID,
          PD.REF_DTL_ID,
          PD.ITEM_ID,
          PD.ITEM_CODE,
          PD.ITEM_NAME,
          PD.CATEGORY_ID,
          PD.CATEGORY_NAME,
          PD.SUB_CATEGORY_ID,
          PD.SUB_CATEGORY_NAME,
          PD.UOM,
          PD.ORDER_QTY,
          PD.RECEIVED_QTY,
          PD.RETURN_QTY,
          PD.SHORT_QTY,
          PD.ACCEPTED_QTY,
          PD.PENDING_QTY,
          PD.RATE,
          PD.GST_PER,
          PD.REMARK
        FROM PO_DTL PD
        WHERE PD.TRAN_ID IN (:POIds)
          AND ISNULL(PD.Export_Type, 0) < 3
          AND ISNULL(PD.PENDING_QTY, 0) > 0
        ORDER BY PD.TRAN_ID, PD.SR_NO, PD.UTD
      `, {
        replacements: { POIds },
        type: sequelize.QueryTypes.SELECT
      });
    }

    const Data = POList.map(po => ({
      ...po,
      ITEMS: PODetails.filter(d => d.TRAN_ID === po.TRAN_ID)
    }));

    return res.status(200).send({
      Status: true,
      Message: "PO data fetched successfully",
      Data
    });

  } catch (e) {
    console.error("getPurchaseRequestView ERROR:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message
    });
  } finally {
    if (sequelize) await sequelize.close();
  }
};

exports.saveGRN = async function (req, res) {
  let sequelize;
  let t;

  try {
    sequelize = await dbname(req, req.headers.compcode);
    t = await sequelize.transaction();

    const {
      DOC_NO,
      DOC_DATE,
      REF_TRAN_ID,
      INVOICE_NO,
      INVOICE_DATE,
      LOC_CODE,
      CREATED_BY,
      ITEMS
    } = req.body;

    if (!DOC_NO || !DOC_DATE || !REF_TRAN_ID ||
      !Array.isArray(ITEMS) || ITEMS.length === 0) {
      throw new Error("Required GRN details are missing");
    }

    // Lock original PO
    const [PO] = await sequelize.query(`
      SELECT *
      FROM PO_MST WITH (UPDLOCK, HOLDLOCK)
      WHERE TRAN_ID = :REF_TRAN_ID
        AND TRAN_TYPE = 2
        AND DOC_STATUS IN (2, 7)
        AND ISNULL(Export_Type, 0) < 3
    `, {
      replacements: { REF_TRAN_ID },
      transaction: t,
      type: sequelize.QueryTypes.SELECT
    });

    if (!PO) {
      throw new Error("Approved PO not found");
    }

    const poDetailIds = ITEMS.map(x => Number(x.REF_DTL_ID));

    if (poDetailIds.some(x => !x) ||
      new Set(poDetailIds).size !== poDetailIds.length) {
      throw new Error("Invalid or duplicate PO detail reference");
    }

    // Lock and fetch PO details
    const poDetails = await sequelize.query(`
      SELECT *
      FROM PO_DTL WITH (UPDLOCK, HOLDLOCK)
      WHERE TRAN_ID = :REF_TRAN_ID
        AND UTD IN (:poDetailIds)
        AND ISNULL(Export_Type, 0) < 3
    `, {
      replacements: { REF_TRAN_ID, poDetailIds },
      transaction: t,
      type: sequelize.QueryTypes.SELECT
    });

    if (poDetails.length !== ITEMS.length) {
      throw new Error("One or more PO items are invalid");
    }

    let totalReceived = 0;
    let totalReturned = 0;
    let totalPending = 0;

    const grnDetails = [];

    for (const item of ITEMS) {
      const poItem = poDetails.find(
        x => Number(x.UTD) === Number(item.REF_DTL_ID)
      );

      const received = Number(item.RECEIVED_QTY || 0);
      const returned = Number(item.RETURN_QTY || 0);
      const short = Number(item.SHORT_QTY || 0);
      const accepted = Number(item.ACCEPTED_QTY || 0);

      const pending = Number(poItem.PENDING_QTY || 0);

      if (
        received < 0 || returned < 0 ||
        short < 0 || accepted < 0
      ) {
        throw new Error(`Negative quantity not allowed for ${poItem.ITEM_NAME}`);
      }

      if (received + short > pending) {
        throw new Error(
          `Received/short quantity exceeds pending quantity for ${poItem.ITEM_NAME}. Pending: ${pending}`
        );
      }

      if (returned > received) {
        throw new Error(
          `Return quantity cannot exceed received quantity for ${poItem.ITEM_NAME}`
        );
      }

      if (accepted > received - returned) {
        throw new Error(
          `Accepted quantity cannot exceed net received quantity for ${poItem.ITEM_NAME}`
        );
      }

      const newReceived =
        Number(poItem.RECEIVED_QTY || 0) + received;

      const newReturn =
        Number(poItem.RETURN_QTY || 0) + returned;

      const newShort =
        Number(poItem.SHORT_QTY || 0) + short;

      const newAccepted =
        Number(poItem.ACCEPTED_QTY || 0) + accepted;

      const newPending = pending - received - short;

      // GRN detail row
      grnDetails.push({
        REF_DTL_ID: poItem.UTD,
        ITEM_ID: poItem.ITEM_ID,
        ITEM_CODE: poItem.ITEM_CODE,
        ITEM_NAME: poItem.ITEM_NAME,
        CATEGORY_ID: poItem.CATEGORY_ID,
        CATEGORY_NAME: poItem.CATEGORY_NAME,
        SUB_CATEGORY_ID: poItem.SUB_CATEGORY_ID,
        SUB_CATEGORY_NAME: poItem.SUB_CATEGORY_NAME,
        UOM: poItem.UOM,
        RECEIVED_QTY: received,
        RETURN_QTY: returned,
        SHORT_QTY: short,
        ACCEPTED_QTY: accepted,
        PENDING_QTY: 0,
        REMARK: item.REMARK || null,
        CREATED_BY,
        CREATED_AT: new Date(),
        Export_Type: 1
      });

      // Update cumulative PO detail quantities
      await sequelize.query(`
        UPDATE PO_DTL
        SET
          RECEIVED_QTY = :newReceived,
          RETURN_QTY = :newReturn,
          SHORT_QTY = :newShort,
          ACCEPTED_QTY = :newAccepted,
          PENDING_QTY = :newPending,
          MODIFIED_BY = :CREATED_BY,
          MODIFIED_AT = GETDATE()
        WHERE UTD = :UTD
          AND TRAN_ID = :REF_TRAN_ID
      `, {
        replacements: {
          newReceived,
          newReturn,
          newShort,
          newAccepted,
          newPending,
          CREATED_BY,
          UTD: poItem.UTD,
          REF_TRAN_ID
        },
        transaction: t
      });

      totalReceived += received;
      totalReturned += returned;
      totalPending += newPending;
    }

    // Create GRN master
    // const [grnMaster] = await sequelize.query(`
    //   INSERT INTO PO_MST
    //   (
    //     TRAN_TYPE,
    //     DOC_NO,
    //     DOC_DATE,
    //     REF_TRAN_ID,
    //     INVOICE_NO,
    //     INVOICE_DATE,
    //     TOTAL_RECEIVED_QTY,
    //     TOTAL_RETURN_QTY,
    //     TOTAL_PENDING_QTY,
    //     DOC_STATUS,
    //     LOC_CODE,
    //     CREATED_BY,
    //     CREATED_AT,
    //     Export_Type
    //   )
    //   OUTPUT INSERTED.TRAN_ID
    //   VALUES
    //   (
    //     3,
    //     :DOC_NO,
    //     :DOC_DATE,
    //     :REF_TRAN_ID,
    //     :INVOICE_NO,
    //     :INVOICE_DATE,
    //     :totalReceived,
    //     :totalReturned,
    //     :totalPending,
    //     2,
    //     :LOC_CODE,
    //     :CREATED_BY,
    //     GETDATE(),
    //     1
    //   )
    // `, {
    //   replacements: {
    //     DOC_NO,
    //     DOC_DATE,
    //     REF_TRAN_ID,
    //     INVOICE_NO: INVOICE_NO || null,
    //     INVOICE_DATE: INVOICE_DATE || null,
    //     totalReceived,
    //     totalReturned,
    //     totalPending,
    //     LOC_CODE: LOC_CODE || PO.LOC_CODE,
    //     CREATED_BY
    //   },
    //   transaction: t,
    //   type: sequelize.QueryTypes.SELECT
    // });

    const [grnMaster] = await sequelize.query(`
  INSERT INTO PO_MST
  (
    TRAN_TYPE,
    DOC_NO,
    DOC_DATE,
    REF_TRAN_ID,
    LINKED_TRAN_ID,
    INVOICE_NO,
    INVOICE_DATE,
    TOTAL_RECEIVED_QTY,
    TOTAL_RETURN_QTY,
    TOTAL_PENDING_QTY,
    DOC_STATUS,
    LOC_CODE,
    CREATED_BY,
    CREATED_AT,
    Export_Type
  )
  OUTPUT INSERTED.TRAN_ID
  VALUES
  (
    3,
    :DOC_NO,
    :DOC_DATE,
    :REF_TRAN_ID,
    :LINKED_TRAN_ID,
    :INVOICE_NO,
    :INVOICE_DATE,
    :totalReceived,
    :totalReturned,
    :totalPending,
    2,
    :LOC_CODE,
    :CREATED_BY,
    GETDATE(),
    1
  )
`, {
      replacements: {
        DOC_NO,
        DOC_DATE,
        REF_TRAN_ID,
        LINKED_TRAN_ID: PO.LINKED_TRAN_ID || PO.TRAN_ID,
        INVOICE_NO: INVOICE_NO || null,
        INVOICE_DATE: INVOICE_DATE || null,
        totalReceived,
        totalReturned,
        totalPending,
        LOC_CODE: LOC_CODE || PO.LOC_CODE,
        CREATED_BY
      },
      transaction: t,
      type: sequelize.QueryTypes.SELECT
    });

    const GRN_TRAN_ID = grnMaster.TRAN_ID;

    // Insert GRN detail rows
    for (const detail of grnDetails) {
      await sequelize.query(`
        INSERT INTO PO_DTL
        (
          TRAN_ID,
          REF_DTL_ID,
          ITEM_ID,
          ITEM_CODE,
          ITEM_NAME,
          CATEGORY_ID,
          CATEGORY_NAME,
          SUB_CATEGORY_ID,
          SUB_CATEGORY_NAME,
          UOM,
          RECEIVED_QTY,
          RETURN_QTY,
          SHORT_QTY,
          ACCEPTED_QTY,
          PENDING_QTY,
          REMARK,
          CREATED_BY,
          CREATED_AT,
          Export_Type
        )
        VALUES
        (
          :GRN_TRAN_ID,
          :REF_DTL_ID,
          :ITEM_ID,
          :ITEM_CODE,
          :ITEM_NAME,
          :CATEGORY_ID,
          :CATEGORY_NAME,
          :SUB_CATEGORY_ID,
          :SUB_CATEGORY_NAME,
          :UOM,
          :RECEIVED_QTY,
          :RETURN_QTY,
          :SHORT_QTY,
          :ACCEPTED_QTY,
          :PENDING_QTY,
          :REMARK,
          :CREATED_BY,
          GETDATE(),
          1
        )
      `, {
        replacements: {
          ...detail,
          GRN_TRAN_ID
        },
        transaction: t
      });
    }


    // ======================================
    // STOCK IN ENTRY IN PRODUCT_HISTORY
    // ======================================

    const Product_History = _Product_Histroy(
      sequelize,
      Sequelize.DataTypes
    );

    let totalStockIn = 0;

    for (const detail of grnDetails) {

      const acceptedQty = Number(detail.ACCEPTED_QTY || 0);

      // Accepted quantity zero hai to stock entry nahi hogi
      if (acceptedQty <= 0) continue;

      // Find Asset Product using ITEM_CODE
      const [assetProduct] = await sequelize.query(`
    SELECT
      UTD,
      Category,
      Subcategory
    FROM Asset_Product
    WHERE UTD = :ITEM_ID 
  `, {
        replacements: {
          ITEM_ID: detail.ITEM_ID
        },
        transaction: t,
        type: sequelize.QueryTypes.SELECT
      });

      if (!assetProduct) {
        throw new Error(
          `Asset Product not found for item: ${detail.ITEM_NAME} (${detail.ITEM_ID})`
        );
      }

      // Stock IN entry
      await Product_History.create({
        Asset_ID: assetProduct.UTD,

        // 5 = Purchase Entry Stock IN
        Tran_Type: 5,

        Quantity: acceptedQty,

        Category: assetProduct.Category,
        SubCategory: assetProduct.Subcategory,

        Created_By: CREATED_BY,

        Source_Location: LOC_CODE || PO.LOC_CODE,

        PurchaseDtl: null,

        Tran_Date: new Date()
      }, {
        transaction: t
      });

      totalStockIn += acceptedQty;
    }

    // Recalculate PO status after receiving
    const [poSummary] = await sequelize.query(`
      SELECT
        ISNULL(SUM(PENDING_QTY), 0) AS PENDING_QTY,
        ISNULL(SUM(RECEIVED_QTY), 0) AS RECEIVED_QTY,
        ISNULL(SUM(RETURN_QTY), 0) AS RETURN_QTY
      FROM PO_DTL
      WHERE TRAN_ID = :REF_TRAN_ID
        AND ISNULL(Export_Type, 0) < 3
    `, {
      replacements: { REF_TRAN_ID },
      transaction: t,
      type: sequelize.QueryTypes.SELECT
    });

    const newStatus = Number(poSummary.PENDING_QTY) > 0 ? 7 : 6;

    await sequelize.query(`
      UPDATE PO_MST
      SET
        DOC_STATUS = :newStatus,
        TOTAL_RECEIVED_QTY = :RECEIVED_QTY,
        TOTAL_RETURN_QTY = :RETURN_QTY,
        TOTAL_PENDING_QTY = :PENDING_QTY,
        MODIFIED_BY = :CREATED_BY,
        MODIFIED_AT = GETDATE()
      WHERE TRAN_ID = :REF_TRAN_ID
        AND TRAN_TYPE = 2
    `, {
      replacements: {
        newStatus,
        RECEIVED_QTY: poSummary.RECEIVED_QTY,
        RETURN_QTY: poSummary.RETURN_QTY,
        PENDING_QTY: poSummary.PENDING_QTY,
        CREATED_BY,
        REF_TRAN_ID
      },
      transaction: t
    });

    await t.commit();

    return res.status(200).send({
      Status: true,
      Message: "GRN saved successfully",
      GRN_TRAN_ID,
      DOC_NO,
      PO_STATUS: newStatus
    });

  } catch (e) {
    if (t && !t.finished) {
      try {
        await t.rollback();
      } catch (rollbackError) {
        console.error("GRN rollback error:", rollbackError);
      }
    }

    console.error("saveGRN ERROR:", e);

    return res.status(500).send({
      Status: false,
      Message: e.message || "Error while saving GRN"
    });

  } finally {
    if (sequelize) await sequelize.close();
  }
};
// ======================================
// STOCK IN ENTRY IN PRODUCT_HISTORY
// ======================================


exports.getGRNHistory = async function (req, res) {
  let sequelize;

  try {
    sequelize = await dbname(req, req.headers.compcode);

    const GRNList = await sequelize.query(`
      SELECT
        GM.TRAN_ID AS GRN_TRAN_ID,
        GM.DOC_NO AS GRN_NO,
        GM.DOC_DATE AS GRN_DATE,

        GM.REF_TRAN_ID AS PO_TRAN_ID,
        PM.DOC_NO AS PO_NO,
        PM.DOC_DATE AS PO_DATE,

        GM.LINKED_TRAN_ID,
        PR.TRAN_ID AS PR_TRAN_ID,
        PR.DOC_NO AS PR_NO,
        PR.DOC_DATE AS PR_DATE,

        GM.INVOICE_NO,
        GM.INVOICE_DATE,
        GM.TOTAL_RECEIVED_QTY,
        GM.TOTAL_RETURN_QTY,
        GM.TOTAL_PENDING_QTY,
        GM.DOC_STATUS,
        GM.LOC_CODE,
        GM.CREATED_BY,
        GM.CREATED_AT

      FROM PO_MST GM

      LEFT JOIN PO_MST PM
        ON PM.TRAN_ID = GM.REF_TRAN_ID
        AND PM.TRAN_TYPE = 2
        AND ISNULL(PM.Export_Type, 0) < 3

      LEFT JOIN PO_MST PR
        ON PR.TRAN_ID = GM.LINKED_TRAN_ID
        AND PR.TRAN_TYPE = 1
        AND ISNULL(PR.Export_Type, 0) < 3

      WHERE GM.TRAN_TYPE = 3
        AND ISNULL(GM.Export_Type, 0) < 3

      ORDER BY GM.TRAN_ID DESC
    `, {
      type: sequelize.QueryTypes.SELECT
    });

    if (!GRNList.length) {
      return res.status(200).send({
        Status: true,
        Message: "No GRN history found",
        Data: []
      });
    }

    const GRNIds = GRNList.map(x => x.GRN_TRAN_ID);

    const GRNDetails = await sequelize.query(`
      SELECT
        GD.UTD,
        GD.TRAN_ID AS GRN_TRAN_ID,
        GD.REF_DTL_ID AS PO_DETAIL_UTD,
        GD.ITEM_ID,
        GD.ITEM_CODE,
        GD.ITEM_NAME,
        GD.CATEGORY_ID,
        GD.CATEGORY_NAME,
        GD.SUB_CATEGORY_ID,
        GD.SUB_CATEGORY_NAME,
        GD.UOM,
        GD.RECEIVED_QTY,
        GD.RETURN_QTY,
        GD.SHORT_QTY,
        GD.ACCEPTED_QTY,
        GD.PENDING_QTY,
        GD.REMARK

      FROM PO_DTL GD

      WHERE GD.TRAN_ID IN (:GRNIds)
        AND ISNULL(GD.Export_Type, 0) < 3

      ORDER BY GD.TRAN_ID, GD.SR_NO, GD.UTD
    `, {
      replacements: { GRNIds },
      type: sequelize.QueryTypes.SELECT
    });

    const Data = GRNList.map(grn => ({
      ...grn,
      ITEMS: GRNDetails.filter(
        d => Number(d.GRN_TRAN_ID) === Number(grn.GRN_TRAN_ID)
      )
    }));

    return res.status(200).send({
      Status: true,
      Message: "GRN history fetched successfully",
      Data
    });

  } catch (e) {
    console.error("getGRNHistory ERROR:", e);

    return res.status(500).send({
      Status: false,
      Message: e.message || "Error while fetching GRN history"
    });

  } finally {
    if (sequelize) await sequelize.close();
  }
};


exports.getBackOrderView = async function (req, res) {
  let sequelize;

  try {
    sequelize = await dbname(req, req.headers.compcode);

    const {
      FROM_DATE,
      TO_DATE,
      VENDOR_ID,
      LOC_CODE,
      SEARCH
    } = req.body || {};

    let conditions = `
      PM.TRAN_TYPE = 2
      AND PM.DOC_STATUS IN (2, 6, 7)
      AND (
        ISNULL(PD.PENDING_QTY, 0) > 0
        OR ISNULL(PD.RETURN_QTY, 0) > 0
        OR EXISTS (
          SELECT 1 FROM PO_DTL GD
          INNER JOIN PO_MST GM ON GM.TRAN_ID = GD.TRAN_ID
          WHERE GD.REF_DTL_ID = PD.UTD
            AND GM.TRAN_TYPE = 3
            AND ISNULL(GM.Export_Type, 0) < 3
            AND ISNULL(GD.Export_Type, 0) < 3
            AND ISNULL(GD.RETURN_QTY, 0) > 0
        )
      )
      AND ISNULL(PM.Export_Type, 0) < 3
      AND ISNULL(PD.Export_Type, 0) < 3
    `;

    const replacements = {};

    if (FROM_DATE) {
      conditions += ` AND PM.DOC_DATE >= :FROM_DATE`;
      replacements.FROM_DATE = FROM_DATE;
    }

    if (TO_DATE) {
      conditions += ` AND PM.DOC_DATE <= :TO_DATE`;
      replacements.TO_DATE = TO_DATE;
    }

    if (VENDOR_ID) {
      conditions += ` AND PM.VENDOR_ID = :VENDOR_ID`;
      replacements.VENDOR_ID = VENDOR_ID;
    }

    if (LOC_CODE) {
      conditions += ` AND PM.LOC_CODE = :LOC_CODE`;
      replacements.LOC_CODE = LOC_CODE;
    }

    if (SEARCH) {
      conditions += `
        AND (
          PM.DOC_NO LIKE :SEARCH
          OR PM.VENDOR_NAME LIKE :SEARCH
          OR PD.ITEM_NAME LIKE :SEARCH
          OR PD.ITEM_CODE LIKE :SEARCH
        )
      `;
      replacements.SEARCH = `%${SEARCH}%`;
    }

    const result = await sequelize.query(`
      SELECT
        PM.TRAN_ID AS PO_TRAN_ID,
        PM.DOC_NO AS PO_NO,
        PM.DOC_DATE AS PO_DATE,
        PM.REF_TRAN_ID,
        PM.LINKED_TRAN_ID,

        PM.VENDOR_ID,
        PM.VENDOR_NAME,
        PM.VENDOR_CONTACT_NAME,
        PM.VENDOR_MOBILE,
        PM.VENDOR_EMAIL,
        PM.VENDOR_GSTIN,
        PM.VENDOR_ADDRESS,

        PM.REQUEST_TYPE,
        PM.DEPARTMENT_ID,
        PM.BRANCH_ID,
        PM.DELIVERY_BRANCH_ID,
        PM.EXPECTED_DELIVERY_DATE,

        PM.LOC_CODE,
        PM.DOC_STATUS,
        PM.CURRENT_APPR_LEVEL,
        PM.TOTAL_APPR_LEVELS,

        PM.NET_AMOUNT,
        PM.REMARK AS PO_REMARK,

        PD.UTD AS PO_DTL_ID,
        PD.SR_NO,
        PD.ITEM_ID,
        PD.ITEM_CODE,
        PD.ITEM_NAME,
        PD.ITEM_DESC,
        PD.CATEGORY_ID,
        PD.CATEGORY_NAME,
        PD.SUB_CATEGORY_ID,
        PD.SUB_CATEGORY_NAME,
        PD.ITEM_TYPE,
        PD.HSN_CODE,
        PD.UOM,

        PD.REQUEST_QTY,
        PD.APPROVED_QTY,
        PD.ORDER_QTY,

        ISNULL(PD.RECEIVED_QTY, 0) AS RECEIVED_QTY,
        ISNULL((
          SELECT SUM(ISNULL(GD.RETURN_QTY, 0))
          FROM PO_DTL GD
          INNER JOIN PO_MST GM ON GM.TRAN_ID = GD.TRAN_ID
          WHERE GD.REF_DTL_ID = PD.UTD
            AND GM.TRAN_TYPE = 3
            AND ISNULL(GM.Export_Type, 0) < 3
            AND ISNULL(GD.Export_Type, 0) < 3
        ), ISNULL(PD.RETURN_QTY, 0)) AS RETURN_QTY,
        ISNULL(PD.SHORT_QTY, 0) AS SHORT_QTY,
        ISNULL(PD.ACCEPTED_QTY, 0) AS ACCEPTED_QTY,
        ISNULL(PD.PENDING_QTY, 0) AS PENDING_QTY,

        PD.RATE,
        PD.DISCOUNT,
        PD.DISCOUNT_AMOUNT,
        PD.TAXABLE_AMOUNT,
        PD.GST_PERCT,
        PD.GST_AMOUNT,
        PD.TOTAL_AMOUNT,

        PD.EXPECTED_DATE,
        PD.RECEIVED_DATE,
        PD.REMARK AS ITEM_REMARK,

        (
          SELECT COUNT(*)
          FROM PO_MST GM
          WHERE GM.TRAN_TYPE = 3
            AND GM.REF_TRAN_ID = PM.TRAN_ID
            AND ISNULL(GM.Export_Type, 0) < 3
        ) AS TOTAL_GRN_COUNT,

        (
          SELECT MAX(GM.DOC_DATE)
          FROM PO_MST GM
          WHERE GM.TRAN_TYPE = 3
            AND GM.REF_TRAN_ID = PM.TRAN_ID
            AND ISNULL(GM.Export_Type, 0) < 3
        ) AS LAST_GRN_DATE

      FROM PO_MST PM

      INNER JOIN PO_DTL PD
        ON PD.TRAN_ID = PM.TRAN_ID

      WHERE ${conditions}

      ORDER BY
        PM.DOC_DATE DESC,
        PM.TRAN_ID DESC,
        PD.SR_NO ASC
    `, {
      replacements,
      type: sequelize.QueryTypes.SELECT
    });

    // Group item rows PO-wise
    const poMap = new Map();

    for (const row of result) {

      if (!poMap.has(row.PO_TRAN_ID)) {

        poMap.set(row.PO_TRAN_ID, {
          PO_TRAN_ID: row.PO_TRAN_ID,
          PO_NO: row.PO_NO,
          PO_DATE: row.PO_DATE,

          REF_TRAN_ID: row.REF_TRAN_ID,
          LINKED_TRAN_ID: row.LINKED_TRAN_ID,

          VENDOR_ID: row.VENDOR_ID,
          VENDOR_NAME: row.VENDOR_NAME,
          VENDOR_CONTACT_NAME: row.VENDOR_CONTACT_NAME,
          VENDOR_MOBILE: row.VENDOR_MOBILE,
          VENDOR_EMAIL: row.VENDOR_EMAIL,
          VENDOR_GSTIN: row.VENDOR_GSTIN,
          VENDOR_ADDRESS: row.VENDOR_ADDRESS,

          REQUEST_TYPE: row.REQUEST_TYPE,
          DEPARTMENT_ID: row.DEPARTMENT_ID,
          BRANCH_ID: row.BRANCH_ID,
          DELIVERY_BRANCH_ID: row.DELIVERY_BRANCH_ID,

          EXPECTED_DELIVERY_DATE: row.EXPECTED_DELIVERY_DATE,
          LOC_CODE: row.LOC_CODE,

          DOC_STATUS: row.DOC_STATUS,
          CURRENT_APPR_LEVEL: row.CURRENT_APPR_LEVEL,
          TOTAL_APPR_LEVELS: row.TOTAL_APPR_LEVELS,

          NET_AMOUNT: row.NET_AMOUNT,
          PO_REMARK: row.PO_REMARK,

          TOTAL_GRN_COUNT: row.TOTAL_GRN_COUNT,
          LAST_GRN_DATE: row.LAST_GRN_DATE,

          TOTAL_ORDER_QTY: 0,
          TOTAL_RECEIVED_QTY: 0,
          TOTAL_ACCEPTED_QTY: 0,
          TOTAL_RETURN_QTY: 0,
          TOTAL_SHORT_QTY: 0,
          TOTAL_PENDING_QTY: 0,

          ITEMS: []
        });
      }

      const po = poMap.get(row.PO_TRAN_ID);

      const item = {
        PO_DTL_ID: row.PO_DTL_ID,
        SR_NO: row.SR_NO,

        ITEM_ID: row.ITEM_ID,
        ITEM_CODE: row.ITEM_CODE,
        ITEM_NAME: row.ITEM_NAME,
        ITEM_DESC: row.ITEM_DESC,

        CATEGORY_ID: row.CATEGORY_ID,
        CATEGORY_NAME: row.CATEGORY_NAME,

        SUB_CATEGORY_ID: row.SUB_CATEGORY_ID,
        SUB_CATEGORY_NAME: row.SUB_CATEGORY_NAME,

        ITEM_TYPE: row.ITEM_TYPE,
        HSN_CODE: row.HSN_CODE,
        UOM: row.UOM,

        REQUEST_QTY: row.REQUEST_QTY,
        APPROVED_QTY: row.APPROVED_QTY,
        ORDER_QTY: row.ORDER_QTY,

        RECEIVED_QTY: row.RECEIVED_QTY,
        RETURN_QTY: row.RETURN_QTY,
        SHORT_QTY: row.SHORT_QTY,
        ACCEPTED_QTY: row.ACCEPTED_QTY,
        PENDING_QTY: row.PENDING_QTY,

        RATE: row.RATE,
        DISCOUNT: row.DISCOUNT,
        DISCOUNT_AMOUNT: row.DISCOUNT_AMOUNT,
        TAXABLE_AMOUNT: row.TAXABLE_AMOUNT,
        GST_PERCT: row.GST_PERCT,
        GST_AMOUNT: row.GST_AMOUNT,
        TOTAL_AMOUNT: row.TOTAL_AMOUNT,

        EXPECTED_DATE: row.EXPECTED_DATE,
        RECEIVED_DATE: row.RECEIVED_DATE,
        REMARK: row.ITEM_REMARK
      };

      po.ITEMS.push(item);

      po.TOTAL_ORDER_QTY += Number(row.ORDER_QTY || 0);
      po.TOTAL_RECEIVED_QTY += Number(row.RECEIVED_QTY || 0);
      po.TOTAL_ACCEPTED_QTY += Number(row.ACCEPTED_QTY || 0);
      po.TOTAL_RETURN_QTY += Number(row.RETURN_QTY || 0);
      po.TOTAL_SHORT_QTY += Number(row.SHORT_QTY || 0);
      po.TOTAL_PENDING_QTY += Number(row.PENDING_QTY || 0);
    }

    const data = Array.from(poMap.values());

    return res.status(200).send({
      Status: true,
      Message: "Back order data fetched successfully",
      Count: data.length,
      Data: data
    });

  } catch (e) {
    console.error("getBackOrderView ERROR:", e);

    return res.status(500).send({
      Status: false,
      Message: e.message || "Error fetching back order data"
    });

  } finally {
    if (sequelize) await sequelize.close();
  }
};

exports.getVendorListByCat = async function (req, res) {
  let sequelize;

  try {
    sequelize = await dbname(req, req.headers.compcode);

    const CATEGORY_ID = req.body.CATEGORY_ID || req.body.asset;
    const LOC_CODE = req.body.LOC_CODE || null;

    if (!CATEGORY_ID) {
      return res.status(400).send({
        Status: false,
        Message: "CATEGORY_ID is required",
      });
    }

    const replacements = {
      CATEGORY_ID,
      LOC_CODE,
    };

    // Category ke andar available items ke basis par vendors
    let vendorQuery = `
      SELECT DISTINCT
        VR.*
      FROM Vendor_Request VR
      INNER JOIN Vendor_Request_Rate VRR
        ON VRR.request_id = VR.id
      INNER JOIN Asset_Product AP
        ON CAST(AP.UTD AS VARCHAR(50)) =
           CAST(VRR.item_code AS VARCHAR(50))
      WHERE AP.Category = :CATEGORY_ID
        AND VR.status = 'ACTIVE'
        AND VR.fin_appr = 1
        AND ISNULL(VR.Export_Type, 1) < 3
    `;

    if (LOC_CODE) {
      vendorQuery += ` AND VR.Loc_Code = :LOC_CODE`;
    }

    vendorQuery += ` ORDER BY VR.vendor_name`;

    const [vendorRows] = await sequelize.query(vendorQuery, {
      replacements,
    });

    // Matching category ke vendor items aur rates
    let itemQuery = `
      SELECT
        VR.id AS request_id,
        VR.vendor_code,
        VR.vendor_name,

        VRR.id AS rate_id,
        VRR.item_code,
        VRR.rate,
        VRR.gst,
        VRR.moq,
        VRR.lead_days,
        VRR.disc,
        VRR.uom,
        VRR.hsn,

        AP.name AS item_name,
        AP.Category AS category_id,
        AP.Subcategory AS subcategory_id,
        AGS.name AS subcategory_name

      FROM Vendor_Request VR
      INNER JOIN Vendor_Request_Rate VRR
        ON VRR.request_id = VR.id
      INNER JOIN Asset_Product AP
        ON CAST(AP.UTD AS VARCHAR(50)) =
           CAST(VRR.item_code AS VARCHAR(50))
      LEFT JOIN Assets_Group_Subcategory AGS
        ON AGS.id = AP.Subcategory

      WHERE AP.Category = :CATEGORY_ID
        AND VR.status = 'ACTIVE'
        AND VR.fin_appr = 1
        AND ISNULL(VR.Export_Type, 1) < 3
    `;

    if (LOC_CODE) {
      itemQuery += ` AND VR.Loc_Code = :LOC_CODE`;
    }

    itemQuery += ` ORDER BY VR.vendor_name, AP.name`;

    const [itemRows] = await sequelize.query(itemQuery, {
      replacements,
    });

    // Vendor ke andar matching items group karna
    const vendorMap = new Map();

    vendorRows.forEach((vendor) => {
      vendorMap.set(vendor.id, {
        ...vendor,
        ITEMS: [],
      });
    });

    itemRows.forEach((item) => {
      const vendor = vendorMap.get(item.request_id);

      if (vendor) {
        vendor.ITEMS.push({
          rate_id: item.rate_id,
          item_code: item.item_code,
          item_name: item.item_name,
          category_id: item.category_id,
          subcategory_id: item.subcategory_id,
          subcategory_name: item.subcategory_name,
          rate: item.rate,
          gst: item.gst,
          moq: item.moq,
          lead_days: item.lead_days,
          disc: item.disc,
          uom: item.uom,
          hsn: item.hsn,
        });
      }
    });

    const vendors = Array.from(vendorMap.values());

    return res.status(200).send({
      Status: true,
      Message: vendors.length
        ? "Vendor list fetched successfully"
        : "No vendors found for this category",
      Data: vendors,
    });

  } catch (err) {
    console.log("getVendorListByCat Error:", err);

    return res.status(500).send({
      Status: false,
      Message: "Error while fetching vendor list",
      Error: err.message,
    });

  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};



exports.getPurchaseStockView = async function (req, res) {
  let sequelize;

  try {
    sequelize = await dbname(req, req.headers.compcode);

    const {
      CATEGORY_ID,
      SUB_CATEGORY_ID,
      ITEM_CODE,
      LOC_CODE,
      SEARCH,
      DATE_FROM,
      DATE_TO
    } = req.body;

    const replacements = {};

    let whereCondition = `
      WHERE ISNULL(AP.Category, 0) > 0
    `;

    if (CATEGORY_ID) {
      whereCondition += ` AND AP.Category = :CATEGORY_ID`;
      replacements.CATEGORY_ID = CATEGORY_ID;
    }

    if (SUB_CATEGORY_ID) {
      whereCondition += ` AND AP.Subcategory = :SUB_CATEGORY_ID`;
      replacements.SUB_CATEGORY_ID = SUB_CATEGORY_ID;
    }

    if (ITEM_CODE) {
      whereCondition += ` AND AP.UTD = :ITEM_CODE`;
      replacements.ITEM_CODE = ITEM_CODE;
    }

    if (SEARCH) {
      whereCondition += ` AND AP.name LIKE :SEARCH`;
      replacements.SEARCH = `%${SEARCH}%`;
    }

    const locationCondition = LOC_CODE
      ? ` AND PH.Source_Location = :LOC_CODE`
      : "";

    replacements.LOC_CODE = LOC_CODE || null;

    let dateCondition = "";
    if (DATE_FROM && DATE_TO) {
      dateCondition = ` AND CAST(PH.Tran_Date AS DATE) BETWEEN :DATE_FROM AND :DATE_TO`;
      replacements.DATE_FROM = DATE_FROM;
      replacements.DATE_TO = DATE_TO;
    }

    const joinType = DATE_FROM && DATE_TO ? "INNER JOIN" : "LEFT JOIN";

    const stockData = await sequelize.query(`
      SELECT
        AP.UTD AS ITEM_CODE,
        AP.name AS ITEM_NAME,
        AP.Category AS CATEGORY_ID,
        AG.name AS CATEGORY_NAME,
        AP.Subcategory AS SUB_CATEGORY_ID,
        AGS.name AS SUB_CATEGORY_NAME,
        ISNULL(AP.Min_Qty, 0) AS MIN_QTY,
        ISNULL(AP.Max_Qty, 0) AS MAX_QTY,
        ISNULL(AP.Min_Qty, 0) AS MIN_STOCK,
        ISNULL(AP.Max_Qty, 0) AS MAX_STOCK,
        MAX(COALESCE(MM.Misc_Name, CAST(AP.UOM1 AS VARCHAR(50)))) AS UOM,

        ISNULL(SUM(
          CASE
            WHEN PH.Tran_Type IN (1, 2, 4, 5, 9)
            THEN PH.Quantity
            ELSE 0
          END
        ), 0) AS TOTAL_IN,

        ISNULL(SUM(
          CASE
            WHEN PH.Tran_Type IN (3, 6, 7, 8)
            THEN PH.Quantity
            ELSE 0
          END
        ), 0) AS TOTAL_OUT,

        ISNULL(SUM(
          CASE
            WHEN PH.Tran_Type IN (1, 2, 4, 5, 9)
            THEN PH.Quantity
            WHEN PH.Tran_Type IN (3, 6, 7, 8)
            THEN -PH.Quantity
            ELSE 0
          END
        ), 0) AS AVAILABLE_STOCK,

        0 AS OPENING_STOCK,

        ISNULL(SUM(
          CASE WHEN PH.Tran_Type IN (1, 2, 9) THEN PH.Quantity ELSE 0 END
        ), 0) AS PURCHASED_QTY,

        ISNULL(SUM(
          CASE WHEN PH.Tran_Type IN (4, 5) THEN PH.Quantity ELSE 0 END
        ), 0) AS TRANSFER_IN_QTY,

        ISNULL(SUM(
          CASE WHEN PH.Tran_Type IN (3, 7, 8) THEN PH.Quantity ELSE 0 END
        ), 0) AS CONSUMED_QTY,

        ISNULL(SUM(
          CASE WHEN PH.Tran_Type = 6 THEN PH.Quantity ELSE 0 END
        ), 0) AS TRANSFER_OUT_QTY,

        ISNULL(SUM(
          CASE
            WHEN PH.Tran_Type IN (1, 2, 4, 5, 9) THEN PH.Quantity
            WHEN PH.Tran_Type IN (3, 6, 7, 8) THEN -PH.Quantity
            ELSE 0
          END
        ), 0) * MAX(ISNULL(AP.Unit_Rate, 0)) AS STOCK_VALUE

      FROM Asset_Product AP

      LEFT JOIN Assets_Group AG
        ON AG.Id = AP.Category

      LEFT JOIN Assets_Group_Subcategory AGS
        ON AGS.Id = AP.Subcategory

      LEFT JOIN Misc_Mst MM
        ON MM.Misc_Type = 72
       AND ISNULL(MM.Export_Type, 0) < 3
       AND CAST(MM.Misc_Code AS VARCHAR(50)) = CAST(AP.UOM1 AS VARCHAR(50))

      ${joinType} Product_History PH
        ON PH.Asset_ID = AP.UTD
        ${locationCondition}
        ${dateCondition}

      ${whereCondition}

      GROUP BY
        AP.UTD,
        AP.name,
        AP.Category,
        AG.name,
        AP.Subcategory,
        AGS.name,
        AP.Min_Qty,
        AP.Max_Qty

      ORDER BY AP.name
    `, {
      replacements,
      type: sequelize.QueryTypes.SELECT
    });

    return res.status(200).send({
      Status: true,
      Message: "Stock fetched successfully",
      Data: stockData
    });

  } catch (err) {
    console.log("getPurchaseStockView ERROR:", err);

    return res.status(500).send({
      Status: false,
      Message: err.message
    });

  } finally {
    if (sequelize) await sequelize.close();
  }
};


exports.saveConsumption = async function (req, res) {
  let sequelize;
  let t;

  try {
    sequelize = await dbname(req, req.headers.compcode);

    const ProductIssue = _Product_Issue(sequelize, Sequelize.DataTypes);
    const Product_IssueDtl = _Product_Issue_Dtl(sequelize, Sequelize.DataTypes);
    const Product_History = _Product_Histroy(sequelize, Sequelize.DataTypes);

    const {
      Date: ConsumptionDate,
      Location,
      Department,
      Description,
      Reason,
      Items,
    } = req.body;

    const Created_By = req.headers.name;

    if (!ConsumptionDate || !Location || !Department) {
      return res.status(400).send({
        Status: false,
        Message: "Date, Location and Department are required",
      });
    }

    if (!Array.isArray(Items) || Items.length === 0) {
      return res.status(400).send({
        Status: false,
        Message: "Please add at least one item",
      });
    }

    // same item do rows me ho to stock check total qty pe ho
    const totalByItem = {};
    for (const item of Items) {
      const itemId = Number(item.Asset_Product);
      const qty = Number(item.Quantity);

      if (!itemId || !Number.isFinite(qty) || qty <= 0) {
        return res.status(400).send({
          Status: false,
          Message: "Valid item and quantity are required",
        });
      }
      totalByItem[itemId] = (totalByItem[itemId] || 0) + qty;
    }

    t = await sequelize.transaction({
      isolationLevel: Sequelize.Transaction.ISOLATION_LEVELS.SERIALIZABLE,
    });

    const validatedItems = [];

    for (const item of Items) {
      const itemId = Number(item.Asset_Product);

      const [asset] = await sequelize.query(
        `
        SELECT
          AP.UTD, AP.Name, AP.Category, AP.Subcategory,
          ISNULL((
            SELECT
              SUM(CASE
                WHEN PH.Tran_Type IN (1, 2, 4, 5, 9) THEN PH.Quantity
                WHEN PH.Tran_Type IN (3, 6, 7, 8) THEN -PH.Quantity
                ELSE 0 END)
            FROM Product_History PH WITH (UPDLOCK, HOLDLOCK)
            WHERE PH.Asset_ID = AP.UTD
              AND PH.Source_Location = :Location
          ), 0) AS Available_Qty
        FROM Asset_Product AP
        WHERE AP.UTD = :itemId
        `,
        {
          replacements: { itemId, Location },
          transaction: t,
          type: sequelize.QueryTypes.SELECT,
        },
      );

      if (!asset) {
        throw new Error(`Item not found: ${itemId}`);
      }

      const availableQty = Number(asset.Available_Qty || 0);
      if (availableQty < totalByItem[itemId]) {
        throw new Error(
          `${asset.Name}: Location ${Location} pe available stock ${availableQty} hai, requested quantity ${totalByItem[itemId]} hai`,
        );
      }

      validatedItems.push({
        ...asset,
        Quantity: Number(item.Quantity),
        UOM: item.UOM || null,
        Purpose: item.Purpose || null,
      });
    }

    const first = validatedItems[0];

    const master = await ProductIssue.create(
      {
        ISSUE_TYPE: 2,
        Req_Date: req.body.Date || req.body.Req_Date || new Date(),
        IssuedDate: ConsumptionDate,
        Location,
        Department,
        Category: String(first.Category ?? ""),
        SubCategory: String(first.Subcategory ?? ""),
        Description: String(Description || "").trim() || "Item Consumption",
        Reason: String(Reason || first.Purpose || "").trim() || "Consumption",
        Created_By,
      },
      { transaction: t },
    );

    const tranId = master.tran_id;

    for (const item of validatedItems) {
      await Product_IssueDtl.create(
        {
          Product_Issue: String(tranId),
          Asset_Product: String(item.UTD),
          Asset_Issue_Qty: String(item.Quantity),
          UOM: item.UOM,
          Purpose: item.Purpose,
          Created_By,
        },
        { transaction: t },
      );

      await Product_History.create(
        {
          Asset_ID: item.UTD,
          Tran_Type: 3,
          Quantity: item.Quantity,
          Category: item.Category,
          SubCategory: item.Subcategory,
          Created_By,
          Source_Location: Location,
          Tran_Date: ConsumptionDate,
        },
        { transaction: t },
      );
    }

    await t.commit();

    return res.status(200).send({
      Status: true,
      Message: "Item consumption saved successfully",
      Data: {
        TRAN_ID: tranId,
        DATE: ConsumptionDate,
        LOCATION: Location,
        DEPARTMENT: Department,
        TOTAL_ITEMS: validatedItems.length,
      },
    });
  } catch (e) {
    if (t && !t.finished) {
      await t.rollback();
    }

    console.error("saveConsumption ERROR:", e);

    return res.status(500).send({
      Status: false,
      Message: e.message || "Error while saving item consumption",
    });
  } finally {
    if (sequelize) await sequelize.close();
  }
};
exports.getConsumptionView = async function (req, res) {
  let sequelize;

  try {
    sequelize = await dbname(req, req.headers.compcode);

    // sab optional hain, kuch na bhejo to saari entries aayengi
    const { TRAN_ID, FROM_DATE, TO_DATE, LOCATION, DEPARTMENT } = req.body || {};

    const conditions = ["PI.ISSUE_TYPE = 2"];
    const replacements = {};

    if (TRAN_ID) {
      conditions.push("PI.tran_id = :TRAN_ID");
      replacements.TRAN_ID = TRAN_ID;
    }
    if (FROM_DATE) {
      conditions.push("CAST(PI.IssuedDate AS DATE) >= :FROM_DATE");
      replacements.FROM_DATE = FROM_DATE;
    }
    if (TO_DATE) {
      conditions.push("CAST(PI.IssuedDate AS DATE) <= :TO_DATE");
      replacements.TO_DATE = TO_DATE;
    }
    if (LOCATION) {
      conditions.push("PI.Location = :LOCATION");
      replacements.LOCATION = String(LOCATION);
    }
    if (DEPARTMENT) {
      conditions.push("PI.Department = :DEPARTMENT");
      replacements.DEPARTMENT = String(DEPARTMENT);
    }

    const rows = await sequelize.query(
      `
      SELECT
        PI.tran_id AS TRAN_ID,
        CONVERT(VARCHAR(10), PI.IssuedDate, 23) AS ISSUE_DATE,
        PI.Location AS LOCATION,
        PI.Department AS DEPARTMENT,
        PI.Description AS DESCRIPTION,
        PI.Reason AS REASON,
        PI.Created_By AS CREATED_BY,
        D.UTD AS DTL_ID,
        D.Asset_Product AS ITEM_CODE,
        AP.Name AS ITEM_NAME,
        D.Asset_Issue_Qty AS QUANTITY,
        D.UOM AS UOM,
        D.Purpose AS PURPOSE
      FROM Product_Issue PI
      LEFT JOIN Product_Issue_Dtl D
        ON D.Product_Issue = CAST(PI.tran_id AS VARCHAR(50))
      LEFT JOIN Asset_Product AP
        ON CAST(AP.UTD AS VARCHAR(50)) = D.Asset_Product
      WHERE ${conditions.join(" AND ")}
      ORDER BY PI.tran_id DESC, D.UTD ASC
      `,
      { replacements, type: sequelize.QueryTypes.SELECT },
    );

    // ek entry = ek object, uske items ITEMS array me
    const entries = new Map();
    for (const r of rows) {
      if (!entries.has(r.TRAN_ID)) {
        entries.set(r.TRAN_ID, {
          TRAN_ID: r.TRAN_ID,
          DATE: r.ISSUE_DATE,
          LOCATION: r.LOCATION,
          DEPARTMENT: r.DEPARTMENT,
          DESCRIPTION: r.DESCRIPTION,
          REASON: r.REASON,
          CREATED_BY: r.CREATED_BY,
          ITEMS: [],
        });
      }
      if (r.DTL_ID != null) {
        entries.get(r.TRAN_ID).ITEMS.push({
          ITEM_CODE: r.ITEM_CODE,
          ITEM_NAME: r.ITEM_NAME,
          QUANTITY: Number(r.QUANTITY || 0),
          UOM: r.UOM,
          PURPOSE: r.PURPOSE,
        });
      }
    }

    const data = Array.from(entries.values());

    return res.status(200).send({
      Status: true,
      Message: "Item consumption fetched successfully",
      Count: data.length,
      Data: data,
    });
  } catch (e) {
    console.error("getConsumptionView ERROR:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error while fetching item consumption",
    });
  } finally {
    if (sequelize) await sequelize.close();
  }
};

exports.getItemPriceDetails = async function (req, res) {
  const sequelize = await dbname(req, req.headers.compcode);
  try {
    const multi_loc = req.body.multi_loc || "";
    const ITEM_ID = req.body.ITEM_ID || null;
    const ITEM_CODE = req.body.ITEM_CODE || null;
    const ITEM_NAME = req.body.ITEM_NAME || null;
    const LIMIT = Number(req.body.LIMIT || 7);
    if (!ITEM_ID && !ITEM_CODE && !ITEM_NAME) {
      return res.status(400).send({
        success: false,
        Message: "ITEM_ID, ITEM_CODE or ITEM_NAME is required",
      });
    }
    // 1. Last N purchases
    const purchaseQuery = `
SELECT TOP ${LIMIT}
MST.TRAN_ID AS PO_TRAN_ID,
MST.DOC_NO AS PO_NO,
MST.DOC_DATE AS PO_DATE,
MST.VENDOR_ID AS VENDOR_ID,
MST.VENDOR_NAME AS VENDOR_NAME,
DTL.ITEM_ID AS ITEM_ID,
DTL.ITEM_CODE AS ITEM_CODE,
DTL.ITEM_NAME AS ITEM_NAME,
DTL.ITEM_DESC AS ITEM_DESC,
DTL.ORDER_QTY AS QTY,
DTL.UOM AS UNIT,
DTL.RATE AS RATE,
ISNULL(DTL.DISCOUNT, 0) AS DISCOUNT
FROM PO_MST MST
INNER JOIN PO_DTL DTL
ON DTL.TRAN_ID = MST.TRAN_ID
WHERE
MST.LOC_CODE IN (${multi_loc || "NULL"})
AND MST.TRAN_TYPE = 2
AND ISNULL(MST.EXPORT_TYPE, 0) < 3
AND MST.DOC_STATUS NOT IN (0, 3)
AND (
(${ITEM_ID ? 1 : 0} = 1 AND DTL.ITEM_ID = '${ITEM_ID}')
OR (${ITEM_CODE ? 1 : 0} = 1 AND DTL.ITEM_CODE = '${ITEM_CODE}')
OR (${ITEM_NAME ? 1 : 0} = 1 AND DTL.ITEM_DESC = '${ITEM_NAME}')
)
ORDER BY MST.DOC_DATE DESC, MST.TRAN_ID DESC, DTL.SR_NO ASC;
`;
    // 2. Latest rate per vendor (current rate contracts)
    const contractQuery = `
SELECT
T.VENDOR_ID,
T.VENDOR_NAME,
T.RATE,
T.DISCOUNT,
T.LEAD_TIME
FROM (
SELECT
MST.VENDOR_ID,
MST.VENDOR_NAME,
DTL.RATE,
ISNULL(DTL.DISCOUNT, 0) AS DISCOUNT,
DATEDIFF(DAY, MST.DOC_DATE, DTL.EXPECTED_DATE) AS LEAD_TIME,
MST.DOC_DATE,
ROW_NUMBER() OVER (
PARTITION BY MST.VENDOR_ID
ORDER BY MST.DOC_DATE DESC, MST.TRAN_ID DESC
) AS RN
FROM PO_MST MST
INNER JOIN PO_DTL DTL
ON DTL.TRAN_ID = MST.TRAN_ID
WHERE
MST.LOC_CODE IN (${multi_loc || "NULL"})
AND MST.TRAN_TYPE = 2
AND ISNULL(MST.EXPORT_TYPE, 0) < 3
AND MST.DOC_STATUS NOT IN (0, 3)
AND (
(${ITEM_ID ? 1 : 0} = 1 AND DTL.ITEM_ID = '${ITEM_ID}')
OR (${ITEM_CODE ? 1 : 0} = 1 AND DTL.ITEM_CODE = '${ITEM_CODE}')
OR (${ITEM_NAME ? 1 : 0} = 1 AND DTL.ITEM_DESC = '${ITEM_NAME}')
)
) T
WHERE T.RN = 1
ORDER BY T.RATE ASC;
`;
    const [purchaseResult, contractResult] = await Promise.all([
      sequelize.query(purchaseQuery),
      sequelize.query(contractQuery),
    ]);
    const purchasesRaw = purchaseResult[0] || [];
    const contractsRaw = contractResult[0] || [];
    const rates = purchasesRaw.map((r) => Number(r.RATE) || 0);
    const lowestRate = rates.length ? Math.min(...rates) : 0;
    const highestRate = rates.length ? Math.max(...rates) : 0;
    // Frontend `normalizeHistory` ke exact structure me:
    const purchases = purchasesRaw.map((r) => ({
      DOC_DATE: r.PO_DATE,
      DOC_NO: r.PO_NO,
      VENDOR_NAME: r.VENDOR_NAME,
      ORDER_QTY: r.QTY,
      UOM: r.UNIT,
      RATE: Number(r.RATE) || 0,
    }));
    const contracts = contractsRaw.map((r) => ({
      VENDOR_NAME: r.VENDOR_NAME,
      RATE: Number(r.RATE) || 0,
      DISC_PERCENT: Number(r.DISCOUNT) || 0,
      LEAD_DAYS:
        r.LEAD_TIME != null && Number(r.LEAD_TIME) >= 0
          ? Number(r.LEAD_TIME)
          : 0,
    }));
    const first = purchasesRaw[0];
    return res.send({
      success: true,
      Data: {
        item: {
          ITEM_ID: first?.ITEM_ID || ITEM_ID,
          ITEM_CODE: first?.ITEM_CODE || ITEM_CODE,
          ITEM_NAME: first?.ITEM_NAME || first?.ITEM_DESC || ITEM_NAME,
        },
        Purchases: purchases,
        Contracts: contracts,
        lowestRate,
        highestRate,
      },
      Message: "Success",
    });
  } catch (error) {
    console.error(error);
    res.status(500).send("Error Occurred While Fetching Data");
  } finally {
    await sequelize.close();
  }
};
exports.ViewProductForTransfer = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const { Location, search } = req.body;
    if (!Location) {
      return res.status(400).send({
        Status: false,
        Message: "Transfer Branch is required",
        Result: [],
      });
    }
    // Support single or multiple branch codes
    const locations = String(Location)
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    if (!locations.length) {
      return res.status(400).send({
        Status: false,
        Message: "Valid Transfer Branch is required",
        Result: [],
      });
    }
    const result = await sequelize.query(
      `
SELECT
CAST(AP.UTD AS VARCHAR(50)) AS value,
AP.Name AS label,
AP.UTD AS Product_Code,
AP.Category,
AG.Name AS Category_Name,
AP.Subcategory,
AGS.Name AS Subcategory_Name,
AP.Unit_Rate,
AP.UOM1,
COALESCE(PH.Available_Quantity, 0) AS Available_Quantity
FROM Asset_Product AP
LEFT JOIN Assets_Group AG
ON AG.Id = AP.Category
LEFT JOIN Assets_Group_Subcategory AGS
ON AGS.Id = AP.Subcategory
LEFT JOIN (
SELECT
Asset_ID,
SUM(
CASE
WHEN Tran_Type IN (1, 2, 4, 5, 9)
THEN COALESCE(Quantity, 0)
WHEN Tran_Type IN (3, 6, 7, 8)
THEN -COALESCE(Quantity, 0)
ELSE 0
END
) AS Available_Quantity
FROM Product_History
WHERE Source_Location IN (:locations)
GROUP BY Asset_ID
) PH ON PH.Asset_ID = AP.UTD
WHERE
(
:search IS NULL
OR AP.Name LIKE :search
)
ORDER BY AP.Name ASC
`,
      {
        replacements: {
          locations,
          search: search ? `%${search}%` : null,
        },
      },
    );
    return res.status(200).send({
      Status: true,
      Message: "Product List Fetched Successfully",
      Count: result[0].length,
      Data: result[0],
      Result: result[0],
    });
  } catch (error) {
    console.error("ViewProductForTransfer ERROR:", error);
    return res.status(500).send({
      Status: false,
      Message: error.message || "Error occurred while fetching products",
      Result: [],
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};


exports.SaveBranchTransfer = async function (req, res) {
  let sequelize;
  let transaction;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    transaction = await sequelize.transaction();
    const body = req.body || {};
    // =====================================
    // ACCEPT BOTH PAYLOAD FORMATS
    // =====================================
    const transferDate = body.DOC_DATE || body.transferDate;
    const fromBranch = body.BRANCH_ID ?? body.FromBranch ?? body.fromBranch;
    const requestedBy = body.REQUESTED_BY || body.requestedBy || null;
    const createdBy =
      body.CREATED_BY || req.headers.name || requestedBy || "SYSTEM";
    const remark = body.REMARK || body.remark || "Branch Transfer";
    const locCode = body.LOC_CODE ?? body.locCode ?? fromBranch;
    const items = body.PO_DTL || body.items;
    // =====================================
    // VALIDATION
    // =====================================
    if (fromBranch === undefined || fromBranch === null || fromBranch === "") {
      throw new Error("From Branch is required");
    }
    if (!transferDate) {
      throw new Error("Transfer Date is required");
    }
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error("At least one item is required");
    }
    for (const item of items) {
      const itemId = item.ITEM_ID ?? item.itemId;
      const transferBranch = item.TRANSFER_BRANCH_ID ?? item.transferBranch;
      const qty = Number(item.ORDER_QTY ?? item.issueQty);
      const available = Number(item.AVAILABLE_STOCK ?? item.available);
      if (itemId === undefined || itemId === null || itemId === "") {
        throw new Error("Item is required");
      }
      if (
        transferBranch === undefined ||
        transferBranch === null ||
        transferBranch === ""
      ) {
        throw new Error("Transfer Branch is required");
      }
      if (Number(transferBranch) === Number(fromBranch)) {
        throw new Error("From and Transfer Branch cannot be same");
      }
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error("Invalid Issue Quantity");
      }
      if (!Number.isFinite(available) || available < 0 || qty > available) {
        throw new Error(
          `Insufficient stock for ${item.ITEM_NAME || item.itemName || "selected item"
          }`,
        );
      }
    }
    // =====================================
    // GENERATE DOC_NO (BT/1, BT/2...)
    // =====================================
    const [numberResult] = await sequelize.query(
      `
      DECLARE @PREFIX NVARCHAR(50);
      DECLARE @MAX_NO INT;

      SELECT @PREFIX = Prefix_Code
      FROM Prefix_Name
      WHERE Prefix_Name = 'Branch Transfer';

      IF @PREFIX IS NULL
      BEGIN
        THROW 50001, 'Branch Transfer Prefix not found', 1;
      END;

      SELECT @MAX_NO = ISNULL(
        MAX(
          TRY_CONVERT(
            INT,
            SUBSTRING(DOC_NO, LEN(@PREFIX) + 1, 50)
          )
        ), 0
      )
      FROM PO_MST WITH (UPDLOCK, HOLDLOCK)
      WHERE TRAN_TYPE = 4
        AND LEFT(DOC_NO, LEN(@PREFIX)) = @PREFIX
        AND ISNULL(Export_Type, 0) < 3;

      SELECT
        @PREFIX + CAST(@MAX_NO + 1 AS NVARCHAR(20)) AS DOC_NO;
      `,
      {
        transaction,
        type: Sequelize.QueryTypes.SELECT,
      },
    );
    const docNo = numberResult?.DOC_NO;
    if (!docNo) {
      throw new Error("Unable to generate Branch Transfer Number");
    }
    // =====================================
    // INSERT MASTER
    // =====================================
    const masterResult = await sequelize.query(
      `
INSERT INTO PO_MST
(
TRAN_TYPE,
DOC_NO,
DOC_DATE,
REF_TRAN_ID,
SOURCE_TYPE,
REQUESTED_BY,
BRANCH_ID,
DELIVERY_BRANCH_ID,
REMARK,
DOC_STATUS,
LOC_CODE,
CREATED_BY,
CREATED_AT,
Export_Type
)
OUTPUT INSERTED.TRAN_ID
VALUES
(
4,
:DOC_NO,
:DOC_DATE,
NULL,
4,
:REQUESTED_BY,
:BRANCH_ID,
NULL,
:REMARK,
1,
:LOC_CODE,
:CREATED_BY,
GETDATE(),
1
)
`,
      {
        replacements: {
          DOC_NO: docNo,
          DOC_DATE: transferDate,
          REQUESTED_BY: requestedBy,
          BRANCH_ID: Number(fromBranch),
          REMARK: remark,
          LOC_CODE: Number(locCode),
          CREATED_BY: createdBy,
        },
        transaction,
        type: Sequelize.QueryTypes.SELECT,
      },
    );
    const tranId = masterResult?.[0]?.TRAN_ID;
    if (!tranId) {
      throw new Error("Branch Transfer ID could not be generated");
    }
    // =====================================
    // INSERT DETAILS
    // =====================================
    const Product_History = _Product_Histroy(sequelize, Sequelize.DataTypes);
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const itemId = item.ITEM_ID ?? item.itemId;
      const transferBranch = item.TRANSFER_BRANCH_ID ?? item.transferBranch;
      const orderQty = Number(item.ORDER_QTY ?? item.issueQty);
      const availableStock = Number(item.AVAILABLE_STOCK ?? item.available);
      await sequelize.query(
        `
INSERT INTO PO_DTL
(
TRAN_ID,
SR_NO,
REF_DTL_ID,
CATEGORY_ID,
CATEGORY_NAME,
SUB_CATEGORY_ID,
SUB_CATEGORY_NAME,
ITEM_ID,
ITEM_CODE,
ITEM_NAME,
ITEM_DESC,
UOM,
REQUEST_QTY,
APPROVED_QTY,
ORDER_QTY,
AVAILABLE_STOCK,
TRANSFER_BRANCH_ID,
CREATED_BY,
CREATED_AT,
Export_Type
)
VALUES
(
:TRAN_ID,
:SR_NO,
NULL,
:CATEGORY_ID,
:CATEGORY_NAME,
:SUB_CATEGORY_ID,
:SUB_CATEGORY_NAME,
:ITEM_ID,
:ITEM_CODE,
:ITEM_NAME,
:ITEM_DESC,
:UOM,
:ORDER_QTY,
:ORDER_QTY,
:ORDER_QTY,
:AVAILABLE_STOCK,
:TRANSFER_BRANCH_ID,
:CREATED_BY,
GETDATE(),
1
)
`,
        {
          replacements: {
            TRAN_ID: tranId,
            SR_NO: i + 1,
            CATEGORY_ID: item.CATEGORY_ID || null,
            CATEGORY_NAME: item.CATEGORY_NAME || null,
            SUB_CATEGORY_ID: item.SUB_CATEGORY_ID || null,
            SUB_CATEGORY_NAME: item.SUB_CATEGORY_NAME || null,
            ITEM_ID: itemId,
            ITEM_CODE: item.ITEM_CODE || null,
            ITEM_NAME: item.ITEM_NAME || item.itemName || null,
            ITEM_DESC:
              item.ITEM_DESC || item.ITEM_NAME || item.itemName || null,
            UOM: item.UOM || null,
            ORDER_QTY: orderQty,
            AVAILABLE_STOCK: availableStock,
            TRANSFER_BRANCH_ID: Number(transferBranch),
            CREATED_BY: createdBy,
          },
          transaction,
        },
      );

      // Branch 1 se Stock OUT (Tran_Type = 7)
      await Product_History.create(
        {
          Asset_ID: itemId,
          Tran_Type: 7,
          Quantity: orderQty,
          Category: item.CATEGORY_ID || null,
          SubCategory: item.SUB_CATEGORY_ID || null,
          Created_By: createdBy,
          Source_Location: Number(fromBranch),
          Destination_Location: Number(transferBranch),
          Tran_Date: new Date(),
        },
        { transaction }
      );

      // Transfer Branch me Stock IN (Tran_Type = 4)
      await Product_History.create(
        {
          Asset_ID: itemId,
          Tran_Type: 4,
          Quantity: orderQty,
          Category: item.CATEGORY_ID || null,
          SubCategory: item.SUB_CATEGORY_ID || null,
          Created_By: createdBy,
          Source_Location: Number(transferBranch),
          Destination_Location: Number(transferBranch),
          Tran_Date: new Date(),
        },
        { transaction }
      );
    }
    // =====================================
    // COMMIT
    // =====================================
    await transaction.commit();
    transaction = null;
    return res.status(200).send({
      Status: true,
      Message: "Branch Transfer Saved Successfully",
      TRAN_ID: tranId,
      DOC_NO: docNo,
      Count: items.length,
    });
  } catch (error) {
    if (transaction) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Branch Transfer Rollback Error:", rollbackError);
      }
    }
    console.error("SaveBranchTransfer ERROR:", error);
    return res.status(500).send({
      Status: false,
      Message: error.message || "Error Saving Branch Transfer",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.ViewBranchTransfer = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const {
      TRAN_ID,
      from_date,
      to_date,
      search,
      doc_status,
      fromBranch,
      transferBranch,
    } = req.body || {};
    // =========================================
    // MASTER FILTER
    // =========================================
    let where = `
WHERE TRAN_TYPE = 4
AND Export_Type < 3
`;
    const replacements = {};
    if (TRAN_ID) {
      where += ` AND TRAN_ID = :TRAN_ID`;
      replacements.TRAN_ID = TRAN_ID;
    }
    if (doc_status !== undefined && doc_status !== null && doc_status !== "") {
      where += ` AND DOC_STATUS = :DOC_STATUS`;
      replacements.DOC_STATUS = doc_status;
    }
    if (from_date && to_date) {
      where += `
AND DOC_DATE BETWEEN :FROM_DATE AND :TO_DATE
`;
      replacements.FROM_DATE = from_date;
      replacements.TO_DATE = to_date;
    } else if (from_date) {
      where += ` AND DOC_DATE >= :FROM_DATE`;
      replacements.FROM_DATE = from_date;
    } else if (to_date) {
      where += ` AND DOC_DATE <= :TO_DATE`;
      replacements.TO_DATE = to_date;
    }
    if (fromBranch) {
      where += ` AND BRANCH_ID = :FROM_BRANCH`;
      replacements.FROM_BRANCH = fromBranch;
    }
    if (search) {
      where += `
AND (
DOC_NO LIKE :SEARCH
OR REQUESTED_BY LIKE :SEARCH
OR REMARK LIKE :SEARCH
)
`;
      replacements.SEARCH = `%${search}%`;
    }
    // =========================================
    // FETCH MASTER
    // =========================================
    const masterData = await sequelize.query(
      `
SELECT *
FROM PO_MST
${where}
ORDER BY TRAN_ID DESC
`,
      {
        replacements,
        type: Sequelize.QueryTypes.SELECT,
      },
    );
    const tranIds = masterData.map((item) => item.TRAN_ID);
    let detailData = [];
    // =========================================
    // FETCH DETAILS
    // =========================================
    if (tranIds.length) {
      let detailWhere = `
WHERE TRAN_ID IN (:TRAN_IDS)
AND Export_Type < 3
`;
      const detailReplacements = {
        TRAN_IDS: tranIds,
      };
      if (transferBranch) {
        detailWhere += `
AND TRANSFER_BRANCH_ID = :TRANSFER_BRANCH
`;
        detailReplacements.TRANSFER_BRANCH = transferBranch;
      }
      detailData = await sequelize.query(
        `
SELECT *
FROM PO_DTL
${detailWhere}
ORDER BY TRAN_ID DESC, SR_NO ASC
`,
        {
          replacements: detailReplacements,
          type: Sequelize.QueryTypes.SELECT,
        },
      );
    }
    // =========================================
    // COMBINE MASTER + DETAILS
    // =========================================
    const finalData = masterData.map((master) => ({
      ...master,
      PO_DTL: detailData.filter(
        (detail) => Number(detail.TRAN_ID) === Number(master.TRAN_ID),
      ),
    }));
    return res.status(200).send({
      Status: true,
      Message: "Branch Transfer Data Fetched Successfully",
      Count: finalData.length,
      Data: finalData,
      Result: finalData,
    });
  } catch (error) {
    console.error("ViewBranchTransfer ERROR:", error);
    return res.status(500).send({
      Status: false,
      Message: error.message || "Error Fetching Branch Transfer",
      Data: [],
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};



exports.getAssetProductOptions = async function (req, res) {
  let sequelize;

  try {
    sequelize = await dbname(req, req.headers.compcode);

    // Optional filters (body me na bhejo to poori list aayegi)
    const { SEARCH, CATEGORY_ID, SUBCATEGORY_ID } = req.body || {};

    let conditions = `ISNULL(p.Name, '') <> ''`;
    const replacements = {};

    if (CATEGORY_ID) {
      conditions += ` AND p.Category = :CATEGORY_ID`;
      replacements.CATEGORY_ID = CATEGORY_ID;
    }

    if (SUBCATEGORY_ID) {
      conditions += ` AND p.Subcategory = :SUBCATEGORY_ID`;
      replacements.SUBCATEGORY_ID = SUBCATEGORY_ID;
    }

    if (SEARCH) {
      conditions += ` AND p.Name LIKE :SEARCH`;
      replacements.SEARCH = `%${SEARCH}%`;
    }

    const data = await sequelize.query(
      `
      SELECT
        CAST(p.UTD AS VARCHAR(50)) AS value,
        p.Name AS label,
        (
          SELECT TOP 1 m.Misc_Name
          FROM Misc_Mst m
          WHERE m.Misc_Type = 72
            AND CAST(m.Misc_Code AS VARCHAR(50)) = CAST(p.UOM1 AS VARCHAR(50))
        ) AS uom,
        CAST(NULL AS VARCHAR(20)) AS hsn,
        CAST(NULL AS DECIMAL(9,2)) AS gst,
        CAST(NULL AS INT) AS lead
      FROM Asset_Product p
      WHERE ${conditions}
      ORDER BY p.Name
      `,
      {
        replacements,
        type: sequelize.QueryTypes.SELECT,
      }
    );

    return res.status(200).send({
      Status: true,
      Message: data.length
        ? "Asset products fetched successfully"
        : "No asset products found",
      Count: data.length,
      Data: data,
    });
  } catch (e) {
    console.error("getAssetProductOptions ERROR:", e);

    return res.status(500).send({
      Status: false,
      Message: e.message || "Error fetching asset products",
    });
  } finally {
    if (sequelize) await sequelize.close();
  }
};

exports.getConsumptionView = async function (req, res) {
  let sequelize;

  try {
    sequelize = await dbname(req, req.headers.compcode);

    const {
      DateFilter = "All",
      FromDate,
      ToDate
    } = req.body;

    let dateCondition = "";
    const replacements = {};

    switch (DateFilter) {
      case "Today":
        dateCondition = `
          AND CAST(PI.Req_Date AS DATE) = CAST(GETDATE() AS DATE)
        `;
        break;

      case "Last2Days":
        dateCondition = `
          AND CAST(PI.Req_Date AS DATE) >=
              DATEADD(DAY, -1, CAST(GETDATE() AS DATE))
        `;
        break;

      case "Last7Days":
        dateCondition = `
          AND CAST(PI.Req_Date AS DATE) >=
              DATEADD(DAY, -6, CAST(GETDATE() AS DATE))
        `;
        break;

      case "Last1Month":
        dateCondition = `
          AND CAST(PI.Req_Date AS DATE) >=
              DATEADD(MONTH, -1, CAST(GETDATE() AS DATE))
        `;
        break;

      case "Last3Months":
        dateCondition = `
          AND CAST(PI.Req_Date AS DATE) >=
              DATEADD(MONTH, -3, CAST(GETDATE() AS DATE))
        `;
        break;

      case "Custom":
        if (!FromDate || !ToDate) {
          return res.status(400).send({
            Status: false,
            Message: "FromDate and ToDate are required"
          });
        }

        dateCondition = `
          AND CAST(PI.Req_Date AS DATE)
              BETWEEN :FromDate AND :ToDate
        `;

        replacements.FromDate = FromDate;
        replacements.ToDate = ToDate;
        break;

      case "All":
      default:
        break;
    }

    // 1. Consumption Master
    const masterData = await sequelize.query(
      `
      SELECT
        PI.tran_id,
        CONCAT('CON/', PI.tran_id) AS EntryNo,
        PI.Req_Date AS ConsumptionDate,
        PI.Location,
        PI.Department,
        PI.Created_By
      FROM Product_Issue PI
      WHERE ISNULL(PI.ISSUE_TYPE, 1) = 2
      ${dateCondition}
      ORDER BY PI.Req_Date DESC, PI.tran_id DESC
      `,
      {
        replacements,
        type: sequelize.QueryTypes.SELECT
      }
    );

    if (!masterData.length) {
      return res.status(200).send({
        Status: true,
        Message: "No consumption records found",
        Data: []
      });
    }

    // 2. Get all detail rows for these masters
    const tranIds = masterData.map(x => String(x.tran_id));

    const detailData = await sequelize.query(
      `
      SELECT
        D.Product_Issue,
        D.Asset_Product,
        D.Asset_Issue_Qty AS Quantity,
        D.UOM,
        D.Purpose
      FROM Product_Issue_dtl D
      WHERE D.Product_Issue IN (:tranIds)
      ORDER BY D.UTD
      `,
      {
        replacements: { tranIds },
        type: sequelize.QueryTypes.SELECT
      }
    );

    // 3. Attach items to master entries
    const detailsByEntry = {};

    detailData.forEach(item => {
      const key = String(item.Product_Issue);

      if (!detailsByEntry[key]) {
        detailsByEntry[key] = [];
      }

      detailsByEntry[key].push({
        Asset_Product: item.Asset_Product,
        ItemName: item.Asset_Product,
        Quantity: Number(item.Quantity || 0),
        UOM: item.UOM || "",
        Purpose: item.Purpose || ""
      });
    });

    const finalData = masterData.map(master => ({
      EntryNo: master.EntryNo,
      TRAN_ID: master.tran_id,
      Date: master.ConsumptionDate,
      Branch: master.Location,
      Department: master.Department,
      By: master.Created_By,
      Items: detailsByEntry[String(master.tran_id)] || [],
      TotalItems: (detailsByEntry[String(master.tran_id)] || []).length
    }));

    return res.status(200).send({
      Status: true,
      Message: "Consumption view fetched successfully",
      Data: finalData
    });

  } catch (error) {
    console.error("getConsumptionView error:", error);

    return res.status(500).send({
      Status: false,
      Message: "Failed to fetch consumption view",
      Error: error.message
    });

  } finally {
    if (sequelize) await sequelize.close();
  }
};

exports.getPurchaseDashboard = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const empcode = emptyToNull(req.body?.empcode);
    const locCode = emptyToNull(req.body?.loc_code);

    const locFilter = locCode ? "AND PM.LOC_CODE = :locCode" : "";
    const apprFilter = empcode ? "AND PM.NEXT_LEVEL_APPR_CODE = :empcode" : "";
    const replacements = {
      ...(empcode ? { empcode } : {}),
      ...(locCode ? { locCode: Number(locCode) } : {}),
    };

    const [kpiRows] = await sequelize.query(
      `
      SELECT
        (SELECT COUNT(*)
         FROM PO_MST PM
         WHERE PM.Export_Type < 3
           AND PM.DOC_STATUS IN (1, 4)
           ${locFilter}
           ${apprFilter}
        ) AS waitingForApproval,

        (SELECT COUNT(*)
         FROM PO_DTL PD
         INNER JOIN PO_MST PM ON PM.TRAN_ID = PD.TRAN_ID
         WHERE PM.TRAN_TYPE = 2
           AND PM.Export_Type < 3
           AND PD.Export_Type < 3
           AND PM.DOC_STATUS IN (2, 7, 8)
           AND ISNULL(PD.PENDING_QTY, 0) > 0
           ${locFilter}
        ) AS pendingDeliveries,

        (SELECT COUNT(*)
         FROM PO_DTL PD
         INNER JOIN PO_MST PM ON PM.TRAN_ID = PD.TRAN_ID
         WHERE PM.TRAN_TYPE = 2
           AND PM.Export_Type < 3
           AND PD.Export_Type < 3
           AND PM.DOC_STATUS IN (2, 7, 8)
           AND ISNULL(PD.PENDING_QTY, 0) > 0
           AND PD.EXPECTED_DATE IS NOT NULL
           AND PD.EXPECTED_DATE < CAST(GETDATE() AS DATE)
           ${locFilter}
        ) AS lateDeliveries,

        (SELECT ISNULL(SUM(PM.NET_AMOUNT), 0)
         FROM PO_MST PM
         WHERE PM.TRAN_TYPE = 2
           AND PM.Export_Type < 3
           AND PM.DOC_STATUS NOT IN (0, 3)
           AND YEAR(PM.DOC_DATE) = YEAR(GETDATE())
           AND MONTH(PM.DOC_DATE) = MONTH(GETDATE())
           ${locFilter}
        ) AS monthPurchaseValue,

        (SELECT COUNT(*)
         FROM PO_MST PM
         WHERE PM.TRAN_TYPE = 2
           AND PM.Export_Type < 3
           AND PM.DOC_STATUS NOT IN (0, 3)
           AND YEAR(PM.DOC_DATE) = YEAR(GETDATE())
           AND MONTH(PM.DOC_DATE) = MONTH(GETDATE())
           ${locFilter}
        ) AS monthPoCount
      `,
      { replacements }
    );

    const [monthlyRows] = await sequelize.query(
      `
      ;WITH Months AS (
        SELECT 0 AS n
        UNION ALL SELECT 1
        UNION ALL SELECT 2
        UNION ALL SELECT 3
        UNION ALL SELECT 4
        UNION ALL SELECT 5
      ),
      MonthList AS (
        SELECT
          FORMAT(DATEADD(MONTH, -n, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)), 'yyyy-MM') AS monthKey,
          FORMAT(DATEADD(MONTH, -n, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)), 'MMM') AS shortLabel,
          FORMAT(DATEADD(MONTH, -n, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)), 'MMMM yyyy') AS fullLabel,
          DATEADD(MONTH, -n, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)) AS monthStart
        FROM Months
      )
      SELECT
        M.monthKey,
        M.shortLabel,
        M.fullLabel,
        COUNT(DISTINCT PM.TRAN_ID) AS poCount,
        ISNULL(SUM(PM.NET_AMOUNT), 0) AS orderValue,
        ISNULL((
          SELECT SUM(
            ISNULL(PD.RECEIVED_QTY, 0) *
            (ISNULL(PD.RATE, 0) * (1 - ISNULL(PD.DISCOUNT, 0) / 100.0) * (1 + ISNULL(PD.GST_PERCT, 0) / 100.0))
          )
          FROM PO_DTL PD
          INNER JOIN PO_MST PM2 ON PM2.TRAN_ID = PD.TRAN_ID
          WHERE PM2.TRAN_TYPE = 2
            AND PM2.Export_Type < 3
            AND PD.Export_Type < 3
            AND PM2.DOC_STATUS NOT IN (0, 3)
            AND FORMAT(PM2.DOC_DATE, 'yyyy-MM') = M.monthKey
            ${locCode ? "AND PM2.LOC_CODE = :locCode" : ""}
        ), 0) AS receivedValue,
        ISNULL((
          SELECT SUM(
            ISNULL(PD.PENDING_QTY, 0) *
            (ISNULL(PD.RATE, 0) * (1 - ISNULL(PD.DISCOUNT, 0) / 100.0) * (1 + ISNULL(PD.GST_PERCT, 0) / 100.0))
          )
          FROM PO_DTL PD
          INNER JOIN PO_MST PM2 ON PM2.TRAN_ID = PD.TRAN_ID
          WHERE PM2.TRAN_TYPE = 2
            AND PM2.Export_Type < 3
            AND PD.Export_Type < 3
            AND PM2.DOC_STATUS NOT IN (0, 3)
            AND FORMAT(PM2.DOC_DATE, 'yyyy-MM') = M.monthKey
            ${locCode ? "AND PM2.LOC_CODE = :locCode" : ""}
        ), 0) AS pendingValue
      FROM MonthList M
      LEFT JOIN PO_MST PM
        ON PM.TRAN_TYPE = 2
        AND PM.Export_Type < 3
        AND PM.DOC_STATUS NOT IN (0, 3)
        AND FORMAT(PM.DOC_DATE, 'yyyy-MM') = M.monthKey
        ${locFilter}
      GROUP BY M.monthKey, M.shortLabel, M.fullLabel, M.monthStart
      ORDER BY M.monthStart ASC
      `,
      { replacements }
    );

    const [categoryRows] = await sequelize.query(
      `
      SELECT
        ISNULL(NULLIF(LTRIM(RTRIM(PD.CATEGORY_NAME)), ''), 'Uncategorized') AS categoryName,
        COUNT(DISTINCT PM.TRAN_ID) AS poCount,
        ISNULL(SUM(PD.TAXABLE_AMOUNT), 0) AS spendValue
      FROM PO_DTL PD
      INNER JOIN PO_MST PM ON PM.TRAN_ID = PD.TRAN_ID
      WHERE PM.TRAN_TYPE = 2
        AND PM.Export_Type < 3
        AND PD.Export_Type < 3
        AND PM.DOC_STATUS NOT IN (0, 3)
        AND PM.DOC_DATE >= DATEADD(DAY, -90, CAST(GETDATE() AS DATE))
        ${locFilter}
      GROUP BY ISNULL(NULLIF(LTRIM(RTRIM(PD.CATEGORY_NAME)), ''), 'Uncategorized')
      ORDER BY spendValue DESC
      `,
      { replacements }
    );

    const [todoRows] = await sequelize.query(
      `
      SELECT TOP 15 * FROM (
        SELECT
          'Approve' AS type,
          PM.TRAN_ID AS tranId,
          PM.TRAN_TYPE AS tranType,
          ISNULL(PM.DOC_NO, 'DOC-' + CAST(PM.TRAN_ID AS NVARCHAR(20))) AS docNo,
          CASE WHEN PM.TRAN_TYPE = 1 THEN 'PR Approval' ELSE 'PO Approval' END AS title,
          ISNULL(PM.VENDOR_NAME, ISNULL(PM.REQUESTED_BY, '')) AS details,
          PM.NET_AMOUNT AS amount,
          PM.APPR_PENDING_SINCE AS pendingSince,
          CASE
            WHEN PM.APPR_PENDING_SINCE IS NOT NULL AND PM.APPR_SLA_HOURS IS NOT NULL
              AND DATEDIFF(HOUR, PM.APPR_PENDING_SINCE, GETDATE()) > PM.APPR_SLA_HOURS
            THEN 1 ELSE 0
          END AS isDelayed,
          1 AS sortOrder
        FROM PO_MST PM
        WHERE PM.Export_Type < 3
          AND PM.DOC_STATUS IN (1, 4)
          ${locFilter}
          ${apprFilter}

        UNION ALL

        SELECT
          'Create PO' AS type,
          PM.TRAN_ID AS tranId,
          PM.TRAN_TYPE AS tranType,
          ISNULL(PM.DOC_NO, 'PR-' + CAST(PM.TRAN_ID AS NVARCHAR(20))) AS docNo,
          'Approved PR – PO pending' AS title,
          ISNULL(PM.REQUESTED_BY, '') AS details,
          PM.NET_AMOUNT AS amount,
          PM.APPROVED_AT AS pendingSince,
          0 AS isDelayed,
          2 AS sortOrder
        FROM PO_MST PM
        WHERE PM.TRAN_TYPE = 1
          AND PM.Export_Type < 3
          AND PM.DOC_STATUS = 2
          AND (PM.LINKED_TRAN_ID IS NULL OR PM.LINKED_TRAN_ID = PM.TRAN_ID)
          ${locFilter}

        UNION ALL

        SELECT
          'Follow up' AS type,
          PM.TRAN_ID AS tranId,
          PM.TRAN_TYPE AS tranType,
          ISNULL(PM.DOC_NO, 'PO-' + CAST(PM.TRAN_ID AS NVARCHAR(20))) AS docNo,
          ISNULL(PD.ITEM_NAME, ISNULL(PD.ITEM_DESC, 'Item')) + ' – ' + CAST(CAST(PD.PENDING_QTY AS DECIMAL(18,2)) AS NVARCHAR(30)) + ' ' + ISNULL(PD.UOM, '') + ' pending' AS title,
          ISNULL(PM.VENDOR_NAME, '') + ' · ' + CAST(DATEDIFF(DAY, PD.EXPECTED_DATE, CAST(GETDATE() AS DATE)) AS NVARCHAR(10)) + ' days late' AS details,
          PD.TOTAL_AMOUNT AS amount,
          CAST(PD.EXPECTED_DATE AS DATETIME) AS pendingSince,
          1 AS isDelayed,
          3 AS sortOrder
        FROM PO_DTL PD
        INNER JOIN PO_MST PM ON PM.TRAN_ID = PD.TRAN_ID
        WHERE PM.TRAN_TYPE = 2
          AND PM.Export_Type < 3
          AND PD.Export_Type < 3
          AND PM.DOC_STATUS IN (2, 7, 8)
          AND ISNULL(PD.PENDING_QTY, 0) > 0
          AND PD.EXPECTED_DATE IS NOT NULL
          AND PD.EXPECTED_DATE < CAST(GETDATE() AS DATE)
          ${locFilter}
      ) T
      ORDER BY T.sortOrder ASC, T.pendingSince ASC
      `,
      { replacements }
    );

    const [recentPOs] = await sequelize.query(
      `
      SELECT TOP 8
        PM.TRAN_ID,
        PM.DOC_NO,
        PM.DOC_DATE,
        PM.VENDOR_NAME,
        PM.NET_AMOUNT,
        PM.DOC_STATUS,
        (
          SELECT TOP 1 ISNULL(PD.ITEM_NAME, PD.ITEM_DESC)
          FROM PO_DTL PD
          WHERE PD.TRAN_ID = PM.TRAN_ID AND PD.Export_Type < 3
          ORDER BY PD.SR_NO ASC
        ) AS firstItem,
        (
          SELECT COUNT(*)
          FROM PO_DTL PD
          WHERE PD.TRAN_ID = PM.TRAN_ID AND PD.Export_Type < 3
        ) AS itemCount
      FROM PO_MST PM
      WHERE PM.TRAN_TYPE = 2
        AND PM.Export_Type < 3
        ${locFilter}
      ORDER BY PM.DOC_DATE DESC, PM.TRAN_ID DESC
      `,
      { replacements }
    );

    return res.status(200).send({
      Status: true,
      Message: "Purchase dashboard data fetched successfully",
      Data: {
        kpis: kpiRows[0] || {
          waitingForApproval: 0,
          pendingDeliveries: 0,
          lateDeliveries: 0,
          monthPurchaseValue: 0,
          monthPoCount: 0,
        },
        monthlyPurchase: monthlyRows || [],
        spendByCategory: categoryRows || [],
        todoList: todoRows || [],
        recentPOs: recentPOs || [],
      },
    });
  } catch (e) {
    console.error("getPurchaseDashboard ERROR:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error while fetching Purchase dashboard",
    });
  } finally {
    if (sequelize) await sequelize.close();
  }
};


exports.SetProductforPurchase = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const UTD = req.body.UTD;
    const ItemMaster = await sequelize.query(
      ` select Name, Model, Category, Subcategory, Asset_Nature, ITEM_TYPE, UOM1, Unit_Rate, Location, Qty,ITEM_SUB_TYPE,
      Max_Qty , Min_Qty ,Lead_Days from Asset_Product where UTD = '${UTD}'`
    );

    res.status(200).send({
      Status: true,
      Message: "Success",
      Query: "",
      ItemMaster: ItemMaster[0][0]
    });
  } catch (e) {
    console.error(e);
    res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching data",
      Query: "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};



exports.AddProductItems = async function (req, res) {
  const { formData } = req.body;
  // Validate formData with schema
  const { error, value: AssetGroupdata } = assetProductSchema.validate(
    formData,
    {
      abortEarly: false,
      stripUnknown: true,
    }
  );

  if (error) {
    const errorMessage = error.details.map((err) => err.message).join(", ");
    return res.status(400).send({ success: false, message: errorMessage });
  } else {
    console.log(AssetGroupdata, "AssetGroupdata");
    let sequelize;
    let t;
    try {
      sequelize = await dbname(req, req.headers.compcode);
      const AssetGroup = _Asset_Product(sequelize, DataTypes);

      t = await sequelize.transaction();

      // Insert formData into _Asset_Product
      const AssetGroup1 = await AssetGroup.create(AssetGroupdata, {
        transaction: t,
        return: true,
      });

      console.log(AssetGroup1.UTD, "AssetGroup1");

      // Commit transaction
      await t.commit();

      // Send success response
      res.status(200).send({
        success: true,
        message: "Product and services added successfully.",
      });
    } catch (error) {
      console.error("Error:", error);
      res.status(500).json({ error: "An error occurred during saving." });
    } finally {
      if (sequelize) {
        await sequelize.close();
      }
    }
  }
};
exports.UpdateProductItems = async function (req, res) {
  const { formData, UTD } = req.body;
  // Validate formData with schema
  const { error, value: AssetGroupdata } = assetProductSchema.validate(
    formData,
    {
      abortEarly: false,
      stripUnknown: true,
    }
  );

  if (error) {
    const errorMessage = error.details.map((err) => err.message).join(", ");
    return res.status(400).send({ success: false, message: errorMessage });
  } else {
    console.log(AssetGroupdata, "AssetGroupdata");
    let sequelize;
    let t;
    try {
      sequelize = await dbname(req, req.headers.compcode);
      const AssetGroup = _Asset_Product(sequelize, DataTypes);
      t = await sequelize.transaction();
      // Insert formData into _Asset_Product
      const AssetGroup1 = await AssetGroup.update(AssetGroupdata, {
        transaction: t,
        return: true,
        where: { UTD: UTD },
      });
      // Commit transaction
      await t.commit();
      // Send success response
      res.status(200).send({
        success: true,
        message: "Product and services added successfully.",
      });
    } catch (error) {
      console.error("Error:", error);
      res.status(500).json({ error: "An error occurred during saving." });
    } finally {
      if (sequelize) {
        await sequelize.close();
      }
    }
  }
};


exports.getVendorRateContract = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const { vendor_id, LOC_CODE } = req.body;
    if (!vendor_id) {
      return res.status(400).send({
        Status: false,
        Message: "vendor_id is required",
        Result: null,
      });
    }
    // Optional location filter
    const locationCondition = LOC_CODE
      ? ` AND PH.Source_Location = :LOC_CODE`
      : "";
    const replacements = {
      VENDOR_ID: Number(vendor_id),
    };
    if (LOC_CODE) {
      replacements.LOC_CODE = LOC_CODE;
    }
    const result = await sequelize.query(
      `
;WITH STOCK AS
(
SELECT
PH.Asset_ID,
ISNULL(SUM(
CASE
WHEN PH.Tran_Type IN (1, 2, 4, 5, 9)
THEN PH.Quantity
ELSE 0
END
), 0) AS TOTAL_IN,
ISNULL(SUM(
CASE
WHEN PH.Tran_Type IN (3, 6, 7, 8)
THEN PH.Quantity
ELSE 0
END
), 0) AS TOTAL_OUT,
ISNULL(SUM(
CASE
WHEN PH.Tran_Type IN (1, 2, 4, 5, 9)
THEN PH.Quantity
WHEN PH.Tran_Type IN (3, 6, 7, 8)
THEN -PH.Quantity
ELSE 0
END
), 0) AS AVAILABLE_STOCK
FROM Product_History PH
WHERE 1 = 1
${locationCondition}
GROUP BY PH.Asset_ID
)
SELECT
r.*,
AP.Name AS ITEM_NAME,
AP.Description AS ITEM_DESCRIPTION,
AP.Subcategory AS SUB_CATEGORY_ID,
ISNULL(S.TOTAL_IN, 0) AS TOTAL_IN,
ISNULL(S.TOTAL_OUT, 0) AS TOTAL_OUT,
ISNULL(S.AVAILABLE_STOCK, 0) AS AVAILABLE_STOCK
FROM Vendor_Request_Rate r
LEFT JOIN Asset_Product AP
ON CAST(AP.UTD AS VARCHAR(100)) =
CAST(r.item_code AS VARCHAR(100))
LEFT JOIN STOCK S
ON CAST(S.Asset_ID AS VARCHAR(100)) =
CAST(r.item_code AS VARCHAR(100))
WHERE r.request_id = :VENDOR_ID
ORDER BY r.id DESC
`,
      {
        replacements,
        type: sequelize.QueryTypes.SELECT,
      },
    );
    return res.status(200).send({
      Status: true,
      Message: "Vendor rate contract fetched successfully",
      Result: result,
    });
  } catch (e) {
    console.error("getVendorRateContract SQL Error:", e);
    return res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching rate contract",
      Query: e?.message || "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};


exports.getVendorReorderList = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const vendor_id = req.body.vendor_id;
    if (!vendor_id) {
      return res.status(400).send({
        Status: false,
        Message: "vendor_id is required",
        Result: null,
      });
    }
    const result = await sequelize.query(
      `SELECT
r.*,
rc.rate,
rc.gst,
rc.moq,
rc.lead_days,
rc.disc,
rc.uom,
rc.hsn,
ap.Name AS ITEM_NAME,
ap.Description AS ITEM_DESCRIPTION,
ap.Subcategory AS SUB_CATEGORY_ID
FROM Vendor_Request_Reorder r
LEFT JOIN Vendor_Request_Rate rc
ON rc.request_id = r.request_id
AND CAST(rc.item_code AS VARCHAR(100)) = CAST(r.item_code AS VARCHAR(100))
LEFT JOIN Asset_Product ap
ON CAST(ap.UTD AS VARCHAR(100)) = CAST(r.item_code AS VARCHAR(100))
WHERE r.request_id = ${Number(vendor_id)}
AND UPPER(CAST(r.active AS VARCHAR(10))) IN ('1', 'TRUE', 'YES')
AND TRY_CAST(r.next_date AS DATE) <= CAST(GETDATE() AS DATE)
ORDER BY TRY_CAST(r.next_date AS DATE) ASC`
    );
    res.status(200).send({
      Status: true,
      Message: "Vendor reorder list fetched successfully",
      Result: result[0],
    });
  } catch (e) {
    console.error("getVendorReorderList SQL Error:", e);
    res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching reorder list",
      Query: e?.message || "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }

  }
};


exports.getsubcategoryandUOM = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const category = req.body.category;
    const result =
      await sequelize.query(`SELECT CAST(id AS VARCHAR) AS value, name AS label
      FROM assets_group_subcategory where Group_Id = '${category}'`);

    const UOM = await sequelize.query(
      `SELECT CAST(Misc_Code AS VARCHAR) AS value, Misc_Name AS label FROM Misc_Mst WHERE Misc_Type = 72 AND ISNULL(Export_Type, 0) < 3`
    );

    res.status(200).send({
      result: result ? result[0] : [],
      UOM: UOM[0],
    });
  } catch (e) {
    console.error(e);
    res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching data",
      Query: "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};



exports.ViewProductforPurchase = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const dateFrom = req.body.dateFrom;
    const dateto = req.body.dateto;
    const dateFilter =
      dateFrom && dateto
        ? ` WHERE CAST(Created_At AS DATE) BETWEEN :dateFrom AND :dateto`
        : "";
    const result = await sequelize.query(
      `SELECT (Select name from Assets_Group where Assets_Group.id = Asset_Product.Category) as Category_Name,
      (select name from Assets_Group_Subcategory where Assets_Group_Subcategory.id = Asset_Product.Subcategory) as Subcategory_Name,
      CASE WHEN ITEM_TYPE = '1' THEN 'Parts'
           WHEN ITEM_TYPE = '2' THEN 'Service'
           WHEN ITEM_TYPE = '3' THEN 'Capital Goods'
      END AS ITEM_TYPE_NAME,
      (SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 72 AND CAST(Misc_Mst.Misc_Code AS VARCHAR(50)) = CAST(Asset_Product.UOM1 AS VARCHAR(50))) AS UOM1Name,
      Name,UTD,Model,Location,Qty,Asset_Nature,Unit_Rate FROM Asset_Product${dateFilter}`,
      dateFrom && dateto ? { replacements: { dateFrom, dateto } } : {}
    );

    res.status(200).send({
      result: result ? result[0] : [],
    });
  } catch (e) {
    console.error(e);
    res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching data",
      Query: "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};



exports.payout = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    var data1 = await sequelize.query(
      `
     WITH GodownData AS (
    SELECT
        Godw_Name AS label,
        CAST(Godw_Code AS VARCHAR(MAX)) AS value
    FROM Godown_Mst
    WHERE Godw_Code IN (${req.body.multi_loc})
    AND export_type < 3 and SALES_INTEGRATION in ( 1,99)
)
-- Get the 'ALL' row for Godown
SELECT
    'ALL BRANCH' AS label,
    STRING_AGG(CAST(Godw_Code AS VARCHAR(MAX)), ',') AS value,
    0 AS sort_order  -- 'ALL ' row first
FROM Godown_Mst
WHERE Godw_Code IN (${req.body.multi_loc})
AND export_type < 3 and SALES_INTEGRATION in ( 1,99)

UNION ALL

-- Get Godown_Mst data
SELECT
    label,
    value,
    1 AS sort_order  -- Other rows after 'ALL'
FROM GodownData
ORDER BY sort_order;
`
    );

    var data = await sequelize.query(
      `select godw_code as value , godw_name as label from godown_mst where SALES_INTEGRATION in (1,99)  and (export_type < 3 OR Export_type = 50) and godw_code in (${req.body.multi_loc}) order by godw_name`
    );
    var service = await sequelize.query(
      `select godw_code as value , godw_name as label from godown_mst where  export_type < 3 and godw_code in (${req.body.multi_loc}) order by godw_name`
    );

    const result = await sequelize.query(
      `SELECT DISTINCT Misc_Code as value ,Misc_Name as label FROM Misc_Mst where misc_type = 8 and isnull(Export_Type, 0) < 3 and misc_name not in ('','-','#N/A','.','0') order by Misc_Name`
    );
    const fintype = await sequelize.query(
      `SELECT DISTINCT Misc_Code as value ,Misc_Name as label FROM Misc_Mst where misc_type = 18 and isnull(Export_Type, 0) < 3 order by Misc_Name`
    );
    const company =
      await sequelize.query(`select cm.Comp_Code, gm.Comp_Code, gm.Godw_Code, gm.Godw_Name, cm.Comp_Name,
    gm.Godw_Add1, gm.Godw_Add2, gm.Godw_Add3, gm.PAN_No, gm.GST_No
    from comp_mst cm join Godown_Mst gm on cm.Comp_Code = gm.Comp_Code
    where  gm.Export_Type < 3 AND gm.Godw_code  in (${req.body.multi_loc})`);

    const emp = await sequelize.query(
      `SELECT [EMPCODE] AS [value], concat(EMPCODE ,' ' , EMPFIRSTNAME , ' ' , EMPLASTNAME ) AS [label] FROM [dbo].[EMPLOYEEMASTER] AS [Employeemaster] where  export_type < 3 and location in (${req.body.multi_loc})`
    );

    const PaymentType = await sequelize.query(
      `SELECT DISTINCT Misc_Code as value ,Misc_Name as label FROM Misc_Mst where misc_type = 635 and isnull(Export_Type, 0) < 3 order by Misc_Name`
    );

    res.status(200).send({
      financer: result[0],
      branch: data[0],
      branch1: data1[0],
      fintype: fintype[0],
      company: company[0][0],
      emp: emp[0],
      service: service[0],
      PaymentType: PaymentType[0],
    });
  } catch (err) {
    console.log(err);
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};


exports.getItemRateContractDetails = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const { item_code, multi_loc } = req.body;

    if (!item_code) {
      return res.status(400).send({
        Status: false,
        Message: "item_code is required",
        Result: null,
      });
    }

    const locationCondition = multi_loc
      ? ` AND MST.LOC_CODE IN (${multi_loc})`
      : "";

    // 1. Registered vendors & rate contracts for this item
    const [rateContracts] = await sequelize.query(
      `SELECT
        r.*,
        v.*
      FROM Vendor_Request_Rate r
      LEFT JOIN Vendor_Request v
        ON v.id = r.request_id
      WHERE CAST(r.item_code AS VARCHAR(100)) = :ITEM_CODE
      ORDER BY r.id DESC`,
      {
        replacements: { ITEM_CODE: String(item_code) },
      }
    );

    // 2. Purchase history across all vendors for this item
    const [purchaseHistory] = await sequelize.query(
      `SELECT
        MST.TRAN_ID AS PO_TRAN_ID,
        MST.DOC_NO AS PO_NO,
        MST.DOC_DATE AS PO_DATE,
        MST.VENDOR_ID AS VENDOR_ID,
        MST.VENDOR_NAME AS VENDOR_NAME,
        MST.DOC_STATUS AS DOC_STATUS,
        DTL.ITEM_ID AS ITEM_ID,
        DTL.ITEM_CODE AS ITEM_CODE,
        DTL.ITEM_DESC AS ITEM_DESC,
        DTL.ORDER_QTY AS QTY,
        DTL.UOM AS UNIT,
        DTL.RATE AS RATE,
        ISNULL(DTL.DISCOUNT, 0) AS DISCOUNT
      FROM PO_MST MST
      INNER JOIN PO_DTL DTL
        ON DTL.TRAN_ID = MST.TRAN_ID
      WHERE MST.TRAN_TYPE = 2
        AND ISNULL(MST.EXPORT_TYPE, 0) < 3
        AND MST.DOC_STATUS NOT IN (0, 3)
        ${locationCondition}
        AND (
          CAST(DTL.ITEM_ID AS VARCHAR(100)) = :ITEM_CODE
          OR CAST(DTL.ITEM_CODE AS VARCHAR(100)) = :ITEM_CODE
        )
      ORDER BY MST.DOC_DATE DESC, MST.TRAN_ID DESC, DTL.SR_NO ASC`,
      {
        replacements: { ITEM_CODE: String(item_code) },
      }
    );

    // 3. Calculate 6 summary card values
    const contractRates = rateContracts
      .map((r) => {
        const rate = Number(r.rate || 0);
        const disc = Number(r.disc || 0);
        return rate - (rate * disc) / 100;
      })
      .filter((v) => Number.isFinite(v) && v > 0);

    const paidRates = purchaseHistory
      .map((p) => Number(p.RATE || 0))
      .filter((v) => Number.isFinite(v) && v > 0);

    const summary = {
      vendorsRegistered: rateContracts.length,
      lowestContractRate: contractRates.length ? Math.min(...contractRates) : 0,
      timesPurchased: purchaseHistory.length,
      lowestPaid: paidRates.length ? Math.min(...paidRates) : 0,
      highestPaid: paidRates.length ? Math.max(...paidRates) : 0,
      lastBought: purchaseHistory.length ? purchaseHistory[0].PO_DATE : null,
    };

    return res.status(200).send({
      Status: true,
      Message: "Item rate contract and purchase history fetched successfully",
      Result: {
        summary,
        rateContracts,
        purchaseHistory,
      },
    });
  } catch (e) {
    console.error("getItemRateContractDetails SQL Error:", e);
    return res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching item rate contract details",
      Query: e?.message || "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};


exports.getSuggestedOrders = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const { LOC_CODE } = req.body;

    const phLocationFilter = LOC_CODE
      ? ` AND PH.Source_Location = :LOC_CODE`
      : "";
    const poLocationFilter = LOC_CODE
      ? ` AND PM.LOC_CODE = :LOC_CODE`
      : "";

    const replacements = {};
    if (LOC_CODE) {
      replacements.LOC_CODE = LOC_CODE;
    }

    const [rows] = await sequelize.query(
      `
      ;WITH STOCK AS (
        SELECT
          PH.Asset_ID,
          ISNULL(SUM(
            CASE
              WHEN PH.Tran_Type IN (1, 2, 4, 5, 9) THEN PH.Quantity
              WHEN PH.Tran_Type IN (3, 6, 7, 8) THEN -PH.Quantity
              ELSE 0
            END
          ), 0) AS IN_STOCK
        FROM Product_History PH
        WHERE 1 = 1
          ${phLocationFilter}
        GROUP BY PH.Asset_ID
      ),
      DAILY_USE AS (
        SELECT
          PH.Asset_ID,
          ISNULL(SUM(PH.Quantity), 0) / 30.0 AS DAILY_USE
        FROM Product_History PH
        WHERE PH.Tran_Type IN (3, 6, 7, 8)
          AND PH.Tran_Date >= DATEADD(DAY, -30, GETDATE())
          ${phLocationFilter}
        GROUP BY PH.Asset_ID
      ),
      ON_ORDER AS (
        SELECT
          D.ITEM_ID,
          ISNULL(SUM(D.PENDING_QTY), 0) AS ON_ORDER_QTY,
          MAX(PM.TRAN_ID) AS PO_TRAN_ID
        FROM PO_DTL D
        INNER JOIN PO_MST PM
          ON PM.TRAN_ID = D.TRAN_ID
        WHERE PM.TRAN_TYPE = 2
          AND ISNULL(PM.Export_Type, 0) < 3
          AND ISNULL(D.Export_Type, 0) < 3
          AND PM.DOC_STATUS IN (2, 7)
          ${poLocationFilter}
        GROUP BY D.ITEM_ID
      ),
      IN_APPROVAL AS (
        SELECT
          D.ITEM_ID,
          ISNULL(SUM(D.PENDING_QTY), 0) AS IN_APPROVAL_QTY,
          MAX(PM.TRAN_ID) AS PO_TRAN_ID
        FROM PO_DTL D
        INNER JOIN PO_MST PM
          ON PM.TRAN_ID = D.TRAN_ID
        WHERE PM.TRAN_TYPE = 2
          AND ISNULL(PM.Export_Type, 0) < 3
          AND ISNULL(D.Export_Type, 0) < 3
          AND PM.DOC_STATUS IN (1, 4)
          ${poLocationFilter}
        GROUP BY D.ITEM_ID
      ),
      LATEST_PO AS (
        SELECT
          D.ITEM_ID,
          MAX(PM.TRAN_ID) AS PO_TRAN_ID
        FROM PO_DTL D
        INNER JOIN PO_MST PM
          ON PM.TRAN_ID = D.TRAN_ID
        WHERE PM.TRAN_TYPE = 2
          AND ISNULL(PM.Export_Type, 0) < 3
          AND ISNULL(D.Export_Type, 0) < 3
          AND PM.DOC_STATUS IN (1, 2, 4, 6, 7)
          ${poLocationFilter}
        GROUP BY D.ITEM_ID
      ),
      BEST_VENDOR AS (
        SELECT
          CAST(r.item_code AS VARCHAR(100)) AS ITEM_CODE,
          v.id AS VENDOR_ID,
          v.vendor_name AS VENDOR_NAME,
          v.vendor_code AS VENDOR_CODE,
          (r.rate - (r.rate * ISNULL(r.disc, 0) / 100.0)) AS NET_RATE,
          r.moq AS MOQ,
          r.lead_days AS VENDOR_LEAD_DAYS,
          r.hsn AS HSN_CODE,
          r.gst AS GST_PERCT,
          ROW_NUMBER() OVER (
            PARTITION BY CAST(r.item_code AS VARCHAR(100))
            ORDER BY (r.rate - (r.rate * ISNULL(r.disc, 0) / 100.0)) ASC,
                     ISNULL(r.lead_days, 999) ASC
          ) AS RN
        FROM Vendor_Request_Rate r
        INNER JOIN Vendor_Request v
          ON v.id = r.request_id
        WHERE UPPER(ISNULL(v.status, '')) = 'ACTIVE'
      )
      SELECT
        AP.UTD,
        AP.Name AS ITEM_NAME,
        AP.Model AS ITEM_CODE,
        AP.Category AS CATEGORY_ID,
        AP.Subcategory AS SUB_CATEGORY_ID,
        COALESCE(
          (
            SELECT TOP 1 m.Misc_Name
            FROM Misc_Mst m
            WHERE m.Misc_Type = 72
              AND ISNULL(m.Export_Type, 0) < 3
              AND (
                LTRIM(RTRIM(CAST(m.Misc_Code AS VARCHAR(50)))) = LTRIM(RTRIM(CAST(AP.UOM1 AS VARCHAR(50))))
                OR LTRIM(RTRIM(m.Misc_Name)) = LTRIM(RTRIM(CAST(AP.UOM1 AS VARCHAR(50))))
              )
          ),
          CAST(AP.UOM1 AS VARCHAR(50))
        ) AS UOM,
        ISNULL(AP.Min_Qty, 0) AS MIN_QTY,
        ISNULL(AP.Max_Qty, 0) AS MAX_QTY,
        ISNULL(AP.Lead_Days, 0) AS ITEM_LEAD_DAYS,
        ISNULL(S.IN_STOCK, 0) AS IN_STOCK,
        ISNULL(DU.DAILY_USE, 0) AS DAILY_USE,
        ISNULL(OO.ON_ORDER_QTY, 0) AS ON_ORDER,
        ISNULL(IA.IN_APPROVAL_QTY, 0) AS IN_APPROVAL,
        COALESCE(IA.PO_TRAN_ID, OO.PO_TRAN_ID, LP.PO_TRAN_ID) AS PO_TRAN_ID,
        BV.VENDOR_ID,
        BV.VENDOR_NAME,
        BV.VENDOR_CODE,
        BV.NET_RATE,
        BV.MOQ,
        BV.VENDOR_LEAD_DAYS,
        BV.HSN_CODE,
        BV.GST_PERCT
      FROM Asset_Product AP
      LEFT JOIN STOCK S
        ON S.Asset_ID = AP.UTD
      LEFT JOIN DAILY_USE DU
        ON DU.Asset_ID = AP.UTD
      LEFT JOIN ON_ORDER OO
        ON OO.ITEM_ID = AP.UTD
      LEFT JOIN IN_APPROVAL IA
        ON IA.ITEM_ID = AP.UTD
      LEFT JOIN LATEST_PO LP
        ON LP.ITEM_ID = AP.UTD
      LEFT JOIN BEST_VENDOR BV
        ON BV.ITEM_CODE = CAST(AP.UTD AS VARCHAR(100))
        AND BV.RN = 1
      ORDER BY AP.Name ASC
      `,
      { replacements }
    );

    const counts = {
      needsAction: 0,
      belowMinimum: 0,
      orderSoon: 0,
      aboveMaximum: 0,
      all: 0,
    };

    const result = rows.map((row) => {
      const inStock = Number(row.IN_STOCK || 0);
      const minQty = Number(row.MIN_QTY || 0);
      const maxQty = Number(row.MAX_QTY || 0);
      const dailyUse = Number(Number(row.DAILY_USE || 0).toFixed(2));
      const onOrder = Number(row.ON_ORDER || 0);
      const inApproval = Number(row.IN_APPROVAL || 0);
      const uom = row.UOM || "";
      const leadDays = Number(row.VENDOR_LEAD_DAYS || row.ITEM_LEAD_DAYS || 0);
      const moq = Number(row.MOQ || 1);

      const effectiveStock = inStock + onOrder + inApproval;
      const lastsDays = dailyUse > 0 ? Math.floor(inStock / dailyUse) : null;

      let status = "Healthy";
      if (maxQty > 0 && inStock > maxQty) {
        status = "Above maximum";
      } else if (inApproval > 0) {
        status = "In Approval";
      } else if (onOrder > 0) {
        status = "Deliver Soon";
      } else if (effectiveStock < minQty) {
        status = "Below minimum";
      } else if (lastsDays !== null && lastsDays <= leadDays) {
        status = "Order soon";
      }

      let suggestedQty = 0;
      if (status === "Below minimum" || status === "Order soon") {
        const rawQty = Math.max(0, maxQty - effectiveStock);
        suggestedQty = moq > 1 ? Math.ceil(rawQty / moq) * moq : rawQty;
      }

      let orderBy = null;
      if ((status === "Below minimum" || status === "Order soon") && lastsDays !== null) {
        const d = new Date();
        d.setDate(d.getDate() + Math.max(0, lastsDays - leadDays));
        orderBy = d.toISOString().split("T")[0];
      }

      let why = dailyUse > 0 ? `Stock is healthy (${lastsDays} days left).` : "No regular use recorded.";
      if (status === "In Approval") {
        why = `PO for ${inApproval} ${uom} is pending approval.`;
      } else if (status === "Deliver Soon") {
        why = `PO for ${onOrder} ${uom} is approved and on the way.`;
      } else if (status === "Below minimum") {
        why = `Only ${inStock} ${uom} left – minimum is ${minQty}. Order ${suggestedQty} ${uom} to refill up to the maximum level.`;
      } else if (status === "Order soon") {
        why = `Stock lasts ${lastsDays} days (lead time ${leadDays} days). Order ${suggestedQty} ${uom} soon.`;
      } else if (status === "Above maximum") {
        why = `Stock (${inStock} ${uom}) is above maximum (${maxQty} ${uom}). Do not over-buy.`;
      }

      counts.all += 1;
      if (status === "Below minimum") {
        counts.belowMinimum += 1;
        counts.needsAction += 1;
      } else if (status === "Order soon") {
        counts.orderSoon += 1;
        counts.needsAction += 1;
      } else if (status === "Above maximum") {
        counts.aboveMaximum += 1;
      }

      const expectedDateObj = new Date();
      expectedDateObj.setDate(expectedDateObj.getDate() + Math.max(0, leadDays));
      const expectedDate = expectedDateObj.toISOString().split("T")[0];

      return {
        UTD: row.UTD,
        ITEM_NAME: row.ITEM_NAME,
        ITEM_CODE: row.ITEM_CODE,
        CATEGORY_ID: row.CATEGORY_ID || null,
        SUB_CATEGORY_ID: row.SUB_CATEGORY_ID || null,
        UOM: uom,
        IN_STOCK: inStock,
        MIN_QTY: minQty,
        MAX_QTY: maxQty,
        DAILY_USE: dailyUse,
        LASTS_DAYS: lastsDays,
        ON_ORDER: onOrder,
        PO_TRAN_ID: row.PO_TRAN_ID ? Number(row.PO_TRAN_ID) : null,
        STATUS: status,
        WHY: why,
        SUGGESTED_QTY: suggestedQty,
        VENDOR_ID: row.VENDOR_ID || null,
        BEST_VENDOR: row.VENDOR_NAME || null,
        VENDOR_CODE: row.VENDOR_CODE || null,
        NET_RATE: row.NET_RATE ? Number(row.NET_RATE) : 0,
        MOQ: moq,
        ORDER_BY: orderBy,
        HSN_CODE: row.HSN_CODE || null,
        GST_PERCT: Number(row.GST_PERCT || 0),
        EXPECTED_DATE: expectedDate,
      };
    });

    return res.status(200).send({
      Status: true,
      Message: "Suggested orders fetched successfully",
      counts,
      Result: result,
    });
  } catch (e) {
    console.error("getSuggestedOrders SQL Error:", e);
    return res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching suggested orders",
      Query: e?.message || "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.submitDraftPO = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const { TRAN_ID, MODIFIED_BY } = req.body;

    if (!TRAN_ID) {
      return res.status(400).send({
        Status: false,
        Message: "TRAN_ID is required",
        Result: null,
      });
    }

    // 1. Fetch Draft PO
    const [poRows] = await sequelize.query(
      `SELECT TOP 1 *
       FROM PO_MST
       WHERE TRAN_ID = :TRAN_ID
         AND TRAN_TYPE = 2
         AND DOC_STATUS = 0
         AND ISNULL(Export_Type, 0) < 3`,
      {
        replacements: { TRAN_ID: Number(TRAN_ID) },
      }
    );

    const po = poRows[0];
    if (!po) {
      return res.status(404).send({
        Status: false,
        Message: "Draft PO not found",
        Result: null,
      });
    }

    // 2. Approval Matrix Lookup
    const departmentId = po.DEPARTMENT_ID || "";
    const branchId = po.BRANCH_ID || po.LOC_CODE || "";
    const netTotal = Number(po.NET_AMOUNT || 0);

    const [matrixRows] = await sequelize.query(
      `SELECT TOP 1 *
       FROM Department_Branch_Approval_Matrix
       WHERE module_code = 'Purchase_Order'
         AND department = :department
         AND branch = :branch
         AND :amount >= ISNULL(APPROVER1_MINLIMIT, 0)
         AND :amount <= ISNULL(APPROVER1_MAXLIMIT, 999999999999)
         AND (approver1_A IS NOT NULL OR approver1_B IS NOT NULL)
       ORDER BY UTD DESC`,
      {
        replacements: {
          department: String(departmentId),
          branch: String(branchId),
          amount: netTotal,
        },
      }
    );

    const matrix = matrixRows[0] || {};
    const approver1 = matrix.APPROVER1_A || matrix.approver1_A || matrix.APPROVER1_B || matrix.approver1_B || null;
    // 3. Update PO_MST from Draft (0) to Pending Approval (1)
    await sequelize.query(
      `UPDATE PO_MST
SET DOC_STATUS = 1,
    CURRENT_APPR_LEVEL = 1,
    TOTAL_APPR_LEVELS = 1,
    APPR_1_STATUS = 1,
    NEXT_LEVEL_APPR_CODE = :approver1,
    APPR_1_CODE = :approver1,
    MODIFIED_BY = :MODIFIED_BY,
    MODIFIED_AT = GETDATE()
WHERE TRAN_ID = :TRAN_ID
  AND TRAN_TYPE = 2
  AND DOC_STATUS = 0`,
      {
        replacements: {
          TRAN_ID: Number(TRAN_ID),
          approver1,
          MODIFIED_BY: MODIFIED_BY || po.CREATED_BY || null,
        },
      }
    );

    return res.status(200).send({
      Status: true,
      Message: "Draft PO submitted for approval successfully",
      TRAN_ID: Number(TRAN_ID),
      NEXT_LEVEL_APPR_CODE: approver1,
    });
  } catch (e) {
    console.error("submitDraftPO SQL Error:", e);
    return res.status(500).send({
      Status: false,
      Message: "Error occurred while submitting draft PO",
      Query: e?.message || "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};


exports.updatePurchaseOrder = async function (req, res) {
  let sequelize;
  let t;

  try {
    sequelize = await dbname(req, req.headers.compcode);
    t = await sequelize.transaction();

    const POMst = _POMst(sequelize, Sequelize.DataTypes);
    const PODtl = _PoDtl(sequelize, Sequelize.DataTypes);

    const formData = req.body?.PO_MST || {};
    const detailData = req.body?.PO_DTL || [];
    const tranId = Number(formData.TRAN_ID || req.body?.TRAN_ID);

    if (!Number.isInteger(tranId) || tranId <= 0) {
      throw new Error("Valid Purchase Order TRAN_ID is required");
    }

    if (!formData.VENDOR_ID || !formData.VENDOR_NAME) {
      throw new Error("Vendor is required");
    }

    if (!Array.isArray(detailData) || !detailData.length) {
      throw new Error("At least one item is required");
    }

    const existing = await POMst.findOne({
      where: { TRAN_ID: tranId, TRAN_TYPE: 2 },
      transaction: t,
    });

    if (!existing) {
      throw new Error("Purchase Order not found");
    }

    if (Number(existing.DOC_STATUS) !== 0) {
      throw new Error("Only Draft Purchase Orders can be updated");
    }

    let subTotal = 0;
    let discountTotal = 0;
    let taxableTotal = 0;
    let gstTotal = 0;
    let netTotal = 0;

    const preparedDetails = detailData.map((item, i) => {
      const orderQty = Number(item.ORDER_QTY) || 0;
      const rate = Number(item.RATE) || 0;
      const grossAmount = orderQty * rate;
      const discount = Number(item.DISCOUNT) || 0;
      const discountAmount =
        Number(item.DISCOUNT_AMOUNT) > 0
          ? Number(item.DISCOUNT_AMOUNT)
          : (grossAmount * discount) / 100;
      const taxableAmount = grossAmount - discountAmount;
      const gstPerct = Number(item.GST_PERCT) || 0;
      const gstAmount = (taxableAmount * gstPerct) / 100;
      const totalAmount = taxableAmount + gstAmount;

      subTotal += grossAmount;
      discountTotal += discountAmount;
      taxableTotal += taxableAmount;
      gstTotal += gstAmount;
      netTotal += totalAmount;

      return {
        ...item,
        TRAN_ID: tranId,
        SR_NO: item.SR_NO || i + 1,
        ORDER_QTY: orderQty,
        PENDING_QTY: orderQty,
        RATE: rate,
        DISCOUNT: discount,
        DISCOUNT_AMOUNT: Number(discountAmount.toFixed(2)),
        TAXABLE_AMOUNT: Number(taxableAmount.toFixed(2)),
        GST_PERCT: gstPerct,
        GST_AMOUNT: Number(gstAmount.toFixed(2)),
        TOTAL_AMOUNT: Number(totalAmount.toFixed(2)),
        CREATED_BY: item.CREATED_BY || req.headers.name || "SYSTEM",
        CREATED_AT: Sequelize.literal("GETDATE()"),
        Export_Type: 1,
      };
    });

    const submitForApproval = req.body?.submitForApproval === true;
    let approvalFields = { DOC_STATUS: 0 };

    if (submitForApproval) {
      const departmentId = String(formData.DEPARTMENT_ID || existing.DEPARTMENT_ID || "");
      const branchId = String(formData.BRANCH_ID || formData.LOC_CODE || existing.BRANCH_ID || existing.LOC_CODE || "");
      const [matrixRows] = await sequelize.query(
        `SELECT TOP 1 *
         FROM Department_Branch_Approval_Matrix
         WHERE module_code = 'Purchase_Order'
           AND (department = :department OR UPPER(ISNULL(department, '')) IN ('ALL', '0', ''))
           AND (branch = :branch OR UPPER(ISNULL(branch, '')) IN ('ALL', '0', ''))
           AND :amount >= ISNULL(APPROVER1_MINLIMIT, 0)
           AND :amount <= ISNULL(APPROVER1_MAXLIMIT, 999999999999)
           AND (approver1_A IS NOT NULL OR approver1_B IS NOT NULL)
         ORDER BY CASE WHEN department = :department AND branch = :branch THEN 0 ELSE 1 END, UTD DESC`,
        {
          replacements: {
            department: departmentId,
            branch: branchId,
            amount: Number(netTotal.toFixed(2)),
          },
          transaction: t,
        }
      );

      const matrix = matrixRows[0] || {};
      const approver1 =
        matrix.APPROVER1_A ||
        matrix.approver1_A ||
        matrix.APPROVER1_B ||
        matrix.approver1_B ||
        null;

      approvalFields = {
        DOC_STATUS: 1,
        CURRENT_APPR_LEVEL: 1,
        TOTAL_APPR_LEVELS: 1,
        APPR_1_STATUS: 1,
        NEXT_LEVEL_APPR_CODE: approver1,
        APPR_1_CODE: approver1,
      };
    }

    const updatePayload = {
      ...formData,
      TRAN_ID: tranId,
      TRAN_TYPE: 2,
      ...approvalFields,
      SUB_TOTAL: Number(subTotal.toFixed(2)),
      DISCOUNT_AMOUNT: Number(discountTotal.toFixed(2)),
      TAXABLE_AMOUNT: Number(taxableTotal.toFixed(2)),
      GST_AMOUNT: Number(gstTotal.toFixed(2)),
      ROUND_OFF: 0,
      NET_AMOUNT: Number(netTotal.toFixed(2)),
      MODIFIED_BY: formData.MODIFIED_BY || req.headers.name || "SYSTEM",
      MODIFIED_AT: Sequelize.literal("GETDATE()"),
    };
    delete updatePayload.CREATED_AT;
    delete updatePayload.CREATED_BY;
    delete updatePayload.DOC_NO;

    await POMst.update(updatePayload, {
      where: { TRAN_ID: tranId },
      transaction: t,
    });

    await PODtl.destroy({
      where: { TRAN_ID: tranId },
      transaction: t,
    });

    for (const dtlPayload of preparedDetails) {
      delete dtlPayload.UTD;
      await PODtl.create(dtlPayload, { transaction: t });
    }

    await t.commit();

    return res.status(200).send({
      Status: true,
      Message: "Purchase Order updated successfully",
      TRAN_ID: tranId,
    });
  } catch (error) {
    if (t && !t.finished) {
      await t.rollback();
    }
    console.error("updatePurchaseOrder ERROR:", error);
    return res.status(500).send({
      Status: false,
      Message: error.message || "Error updating Purchase Order",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};
exports.UpdateEmployeeAssetIssue = async function (req, res) {
  let sequelize
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const loc_code = req.body.loc_code;
    const tran_id = req.body.UTD;
    const EmpCode = req.body.EmpCode;
    let query = `select tran_id, CAST(Req_Date as DATE) AS REQ_DATE, 
    (SELECT TOP 1 NAME FROM ASSETS_GROUP WHERE ASSETS_GROUP.ID = Product_Issue.Category) AS CategoryName, Category,
    (SELECT TOP 1 NAME FROM Assets_Group_Subcategory WHERE Assets_Group_Subcategory.ID = Product_Issue.SubCategory) AS SubCategoryName, SubCategory,
    (SELECT TOP 1 CONCAT(EMPFIRSTNAME, ' ', EMPLASTNAME ) AS EmpName FROM EMPLOYEEMASTER WHERE EMPCODE='${EmpCode}') AS EMPNAME,
    Description, Reason,Quantity from Product_Issue where tran_id = '${tran_id}' and Location in (${loc_code})`;

    const result = await sequelize.query(query);
    console.log(result, "komalnuwal");
    res.status(200).send({
      Status: true,
      Message: "Success",
      Query: query,
      Result: result[0][0],
    });
  } catch (e) {
    console.error(e);
    res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching data",
      Query: "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.Updatecategory = async function (req, res) {
  let sequelize

  try {
    sequelize = await dbname(req, req.headers.compcode);
    const Id = req.body.id;
    const name = req.body.name;
    const icon = req.body.icon ? `'${req.body.icon}'` : "icon";
    const DPRATE = req.body.DPRATE;
    const DEPARTMENT = req.body.DEPARTMENT ? `'${req.body.DEPARTMENT}'` : null;
    const NameNew = name.trim();

    const existingRecord = await sequelize.query(
      `SELECT id FROM Assets_Group WHERE name = '${NameNew}' and id != '${Id}'`
    );

    if (existingRecord[0].length > 0) {
      return res.status(400).send({
        success: false,
        Message: `The Category '${NameNew}' already exists.`,
      });
    }
    await sequelize.query(
      `update Assets_Group set name = '${name}',DPRATE=${DPRATE ? DPRATE : null
      }, icon = ${icon ? icon : "icon"
      }, DEPARTMENT = ${DEPARTMENT} where id = '${Id}'`
    );
    const result1 = await sequelize.query(
      `select id,* from Assets_Group where id ='${Id}'`
    );
    res.status(200).send({
      Status: true,
      Message: "Success",
      Query: "",
      Result: result1[0][0],
    });
  } catch (e) {
    console.error(e);
    res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching data",
      Query: "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.AllAssetCategoryView = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const result = await sequelize.query(
      `select (SELECT MISC_NAME FROM MISC_MST WHERE MISC_TYPE = 630 AND MISC_CODE = Assets_Group.DEPARTMENT) AS Department,* from Assets_Group`
    );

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
      Message: "Error occurred while fetching data",
      Query: "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.DepartmentData = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const result = await sequelize.query(
      `select misc_code as value, misc_name as label from misc_mst where misc_type = 630 and export_type < 3`
    );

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
      Message: "Error occurred while fetching data",
      Query: "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.inserData = async function (req, res) {
  console.log(req.body, "req.body");
  const { error, value: AssetGroupdata } = assetsGroupSchema.validate(
    req.body,
    {
      abortEarly: false,
      stripUnknown: true,
    }
  );
  if (error) {
    const errorMessage = error.details.map((err) => err.message).join(", ");
    return res.status(400).send({ success: false, message: errorMessage });
  } else {
    console.log(AssetGroupdata, "AssetGroupdata");
    let sequelize;
    let t;
    try {
      sequelize = await dbname(req, req.headers.compcode);
      const AssetGroup = _AssetGroup(sequelize, DataTypes);

      AssetGroupdata.name = AssetGroupdata.name.trim();

      const existingRecord = await AssetGroup.findOne({
        where: { name: AssetGroupdata.name },
      });

      if (existingRecord) {
        return res.status(400).send({
          success: false,
          Message: `The Category '${AssetGroupdata.name}' already exists.`,
        });
      }
      t = await sequelize.transaction();
      const AssetGroup1 = await AssetGroup.create(AssetGroupdata, {
        transaction: t,
        return: true,
      });
      await t.commit();
      const result = await sequelize.query(
        `select id, name, Created_by, Asset_Type,DPRATE, icon from assets_group where id = '${AssetGroup1.Id}'`
      );
      res.status(200).send(result[0][0]);
    } catch (error) {
      console.error("Error:", error);
      if (t && !t.finished) {
        await t.rollback();
      }
      res.status(500).json({ error: "An error occurred during Saving." });
    } finally {
      if (sequelize) {
        await sequelize.close();
      }
    }
  }
};


exports.Subcategory = async function (req, res) {
  const { error, value: assetsGroupSubcategorydata } =
    assetsGroupSubcategorySchema.validate(req.body, {
      abortEarly: false,
      stripUnknown: true,
    });
  if (error) {
    const errorMessage = error.details.map((err) => err.message).join(", ");
    return res.status(400).send({ success: false, message: errorMessage });
  } else {
    let sequelize
    try {
      sequelize = await dbname(req, req.headers.compcode);
      const AssetsGroupSubcategory = _AssetGroupSubcategory(
        sequelize,
        DataTypes
      );

      assetsGroupSubcategorydata.name = assetsGroupSubcategorydata.name.trim();

      const existingRecord = await AssetsGroupSubcategory.findOne({
        where: { name: assetsGroupSubcategorydata.name },
      });

      if (existingRecord) {
        return res.status(400).send({
          success: false,
          Message: `The Subcategory '${assetsGroupSubcategorydata.name}' already exists.`,
        });
      }

      const t = await sequelize.transaction();
      const AssetsGroupSubcategory1 = await AssetsGroupSubcategory.create(
        assetsGroupSubcategorydata,
        {
          transaction: t,
          return: true,
        }
      );
      await t.commit();
      const result = await sequelize.query(
        `select id, name, Created_by, Group_Id, icon,Series, AMC, Depreciation_Method,common from Assets_Group_Subcategory where id = '${AssetsGroupSubcategory1.Id}'`
      );
      res.status(200).send(result[0][0]);
    } catch (error) {
      console.error("Error:", error);
      res.status(500).json({ error: "An error occurred during Saving." });
    } finally {
      if (sequelize) {
        await sequelize.close();
      }
    }
  }
};

exports.Updatesubcategory = async function (req, res) {
  let sequelize;
  console.log(req.body, "kakaka");
  const Id = req.body.id;
  const name = req.body.name;
  const Icon = req.body.icon ? `'${req.body.icon}'` : null;
  const Series = req.body.Series;
  const AMC = req.body.AMC;
  const common = req.body.common;
  const Depreciation_Method = req.body.Depreciation_Method;
  const UOM = req.body.UOM;
  const itemType = req.body.itemType;
  const HSN = req.body.HSN;
  const Group_Id = req.body.GroupId;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const NameNew = name.trim();

    const existingRecord = await sequelize.query(
      `SELECT id FROM Assets_Group_Subcategory WHERE name = '${NameNew}' and id != '${Id}'`
    );

    if (existingRecord[0].length > 0) {
      return res.status(400).send({
        success: false,
        Message: `The Subcategory '${NameNew}' already exists.`,
      });
    }

    await sequelize.query(
      `update Assets_Group_Subcategory set name = '${name}', Group_Id = ${Group_Id ? `'${Group_Id}'` : null
      }  , icon =${Icon ? Icon : "icon"}, AMC = ${AMC ? 1 : null} ,common = ${common ? 1 : null
      } , Depreciation_Method = ${Depreciation_Method ? `'${Depreciation_Method}'` : null
      },UOM=${UOM ? `'${UOM}'` : null},itemType=${itemType ? `'${itemType}'` : null
      },HSN=${HSN ? `'${HSN}'` : null} where id = '${Id}'`
    );
    const isAdded = await sequelize.query(
      `select * from asset_product  where  subcategory='${Id}'`
    );

    if (isAdded[0].length == 0) {
      await sequelize.query(
        `update Assets_Group_Subcategory set Series=${Series ? 1 : null
        }  where id = '${Id}'`
      );
    }

    const result1 = await sequelize.query(
      `select id,* from Assets_Group_Subcategory where id ='${Id}'`
    );
    res.status(200).send({
      Status: true,
      Message: "Success",
      Query: "",
      Result: result1[0][0],
    });
  } catch (e) {
    console.error(e);
    res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching data",
      Query: "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.AllAssetSubCategoryView = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const result = await sequelize.query(
      `select (select name from Assets_Group where Assets_Group.Id = Assets_Group_Subcategory.Group_Id) as CategoryName,* from Assets_Group_Subcategory`
    );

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
      Message: "Error occurred while fetching data",
      Query: "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.AddPurchaseMonth = async function (req, res) {
  const { SubcategoryId, purchaseData } = req.body;
  const { error } = AssetMonthWisePurchaseSchema.validate(req.body, {
    abortEarly: false,
    stripUnknown: true,
  });

  if (error) {
    const errorMessage = error.details.map((err) => err.message).join(", ");
    return res.status(400).send({ success: false, message: errorMessage });
  }
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);
    const AssetMonthWisePurchase = _AssetMonthWisePurchase(
      sequelize,
      DataTypes
    );

    // Start a transaction
    const t = await sequelize.transaction();

    try {
      const purchasePromises = purchaseData.map(async (data) => {
        // Check if record already exists
        const existingRecord = await AssetMonthWisePurchase.findOne({
          where: {
            SubcategoryId: SubcategoryId,
            Month: data.Month,
          },
          transaction: t,
        });

        if (existingRecord) {
          // Update existing record
          return existingRecord.update(
            { Purchase_Value: data.Purchase_Value },
            { transaction: t }
          );
        } else {
          // Create new record
          return AssetMonthWisePurchase.create(
            {
              SubcategoryId: SubcategoryId,
              Month: data.Month,
              Purchase_Value: data.Purchase_Value,
            },
            { transaction: t }
          );
        }
      });

      await Promise.all(purchasePromises);
      await t.commit();

      res.status(200).send({
        success: true,
        message: "Data successfully added or updated.",
      });
    } catch (err) {
      await t.rollback();
      console.error("Error during transaction:", err);
      res.status(500).json({ error: "An error occurred during saving." });
    }
  } catch (error) {
    console.error("Error:", error);
    res.status(500).json({ error: "An error occurred during initialization." });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.ViewPurchaseMonth = async function (req, res) {
  let sequelize;
  try {
    const subId = req.body.subId;
    sequelize = await dbname(req, req.headers.compcode);
    let query = `SELECT * FROM Asset_MonthWise_PurchaseValue WHERE SubcategoryId = '${subId}'`;
    const branch = await sequelize.query(query);
    res.status(200).send(branch[0]);
  } catch (e) {
    console.log(e);
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

exports.PurchaseEntryAsset = async function (req, res) {
  let sequelize;
  try {
    const Asset_Type = req.body.Asset_Type;
    sequelize = await dbname(req, req.headers.compcode);
    let query;
    query = `SELECT CAST(id AS VARCHAR) AS value, name AS label,DEPARTMENT
      FROM Assets_Group`;
    if (Asset_Type) {
      query += ` where Asset_Type = ${Asset_Type}`;
    }

    const result = await sequelize.query(query);
    res.status(200).send(result[0]);
  } catch (e) {
    console.error(e);
    res.status(500).send({
      Status: false,
      Message: "Error occurred while fetching data",
      Query: "",
      Result: null,
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};