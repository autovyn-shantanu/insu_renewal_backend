const { DataTypes, literal } = require("sequelize");
const { _MiscMst } = require("../models/MiscMst");
const { dbname } = require("../utils/dbconfig");

exports.findMasters = async function (req, res) {
    const sequelize = await dbname(req, req.headers.compcode);
    try {
        const MiscMst = _MiscMst(sequelize, DataTypes);
        const multi_loc = req.body.multi_loc;
        if (!multi_loc) {
            return res.status(400).send({
                success: false,
                message: "Location not found. Please select a valid location.",
            });
        }
        const DMSMode = req.body.DMSMode;
        const SaleTab = req.body.SaleTab;
        const VEHREGNO = req.body.VEHREGNO;
        const SALE_CUST_CITY = await MiscMst.findAll({
            attributes: [
                [literal("CAST([misc_code] AS VARCHAR)"), "value"],
                ["misc_name", "label"],
            ],
            where: { misc_type: 1 },
        });
        const SALE_CUST_STATE = await MiscMst.findAll({
            attributes: [
                [literal("CAST([misc_code] AS VARCHAR)"), "value"],
                ["misc_name", "label"],
            ],
            where: { misc_type: 3 },
        });
        const SALE_FINANCIER = await MiscMst.findAll({
            attributes: [
                [literal("CAST([misc_code] AS VARCHAR)"), "value"],
                ["misc_name", "label"],
            ],
            where: { misc_type: 8 },
        });
        const SALE_FIN_TYPE = await MiscMst.findAll({
            attributes: [
                [literal("CAST([misc_code] AS VARCHAR)"), "value"],
                ["misc_name", "label"],
            ],
            where: { misc_type: 18 },
        });
        const SALE_EXEC_DESG =
            await sequelize.query(`SELECT EMPLOYEEDESIGNATION AS value, EMPLOYEEDESIGNATION AS label
            FROM EMPLOYEEMASTER
            WHERE EMPLOYEEDESIGNATION IS NOT NULL AND EMPLOYEEDESIGNATION <> ''
            GROUP BY EMPLOYEEDESIGNATION`);
        const SALE_CUST_CODE = await sequelize.query(
            `select LTRIM(STR(Ledg_Code, 20, 0)) as value, Ledg_Name AS label from Ledg_Mst where group_code = 58 AND Loc_code in (${multi_loc}) AND Ledg_Name <> '' AND Ledg_Name is not null`,
        );

        const PurcBook = await sequelize.query(
            `select (SELECT CAST(Misc_Code AS VARCHAR) from Misc_mst where Misc_type = 56 and Misc_Dtl1 = Book_Code AND ISNULL(Export_type, 0) < 3) as value, Book_Name as label from book_mst WHERE Inv_Book = 3 AND Book_Type = 7 AND Loc_Code in (${multi_loc},${DMSMode ? 0 : null
            }) AND ISNULL(Export_type, 0) < 3`,
        );
        // If the user enters a designation in the EVALUATER field of COMP_KEYDATA,
        // the Evaluator dropdown will fetch employees based on that designation.
        // If the field is left NULL or blank, the dropdown will automatically fetch
        // employees with the default EVALUATER designation.
        const [Evaluator] = await sequelize.query(`
            SELECT TOP 1 TV_EVALUATER_DROPDOWN
            FROM COMP_KEYDATA
            `);
        const rawDesignation = Evaluator?.[0]?.TV_EVALUATER_DROPDOWN;
        const evaluatorDesignation =
            rawDesignation && String(rawDesignation).trim().toUpperCase() !== "NULL"
                ? String(rawDesignation).trim()
                : "EVALUATOR";
        console.log("Raw Evaluator:", rawDesignation);
        console.log("Final Evaluator Designation:", evaluatorDesignation);
        const Evaluators = await sequelize.query(
            `SELECT
            EMPCODE AS value,
            CONCAT(EMPCODE, ' ', EMPFIRSTNAME, ' ', EMPLASTNAME) AS label
            FROM EMPLOYEEMASTER
            WHERE EMPLOYEEDESIGNATION LIKE '%' + :designation + '%'`,
            {
                replacements: {
                    designation: evaluatorDesignation,
                },
            },
        );
        let Dse;

        const compcode = (req.headers.compcode || "")
            .split(".")[0]
            .trim()
            .toUpperCase();
        console.log("compcode ", compcode);
        if (compcode === "MLAPL") {
            Dse = await sequelize.query(
                `SELECT
                    EMPCODE AS value,
                    (EMPCODE + ' ' + EMPFIRSTNAME + ' ' + EMPLASTNAME) AS label
                FROM EMPLOYEEMASTER
                WHERE
                    EMPLOYEEDESIGNATION LIKE '%POC SALES EXECUTIVE%'
                    OR EMPLOYEEDESIGNATION LIKE '%Dealer Sales Executive%'`,
            );
        } else {
            Dse = await sequelize.query(
                `select EMPCODE as value, (EMPCODE +' ' + EMPFIRSTNAME + ' ' + EMPLASTNAME) as label from EMPLOYEEMASTER WHERE EMPLOYEEDESIGNATION like '%TVDSE%' or EMPLOYEEDESIGNATION like '%TV SALES EXECUTIVE%' or EMPLOYEEDESIGNATION like '%POC DSE%'`,
            );
        }
        const SaleBook = await sequelize.query(
            `select (SELECT CAST(Misc_Code AS VARCHAR) from Misc_mst where Misc_type = 56 and Misc_Dtl1 = Book_Code AND ISNULL(Export_type, 0) < 3) as value, Book_Name as label from book_mst WHERE Inv_Book = 3 AND Book_Type = 8 AND Loc_Code in (${multi_loc},${DMSMode ? 0 : null
            }) AND ISNULL(Export_type, 0) < 3`,
        );
        const ExpLedger = await sequelize.query(
            `select LTRIM(STR(Ledg_Code, 20, 0)) as value, Ledg_Name AS label from Ledg_Mst where group_code in (21,58,59,2394,53) AND Loc_code in (${multi_loc}) AND Ledg_Name <> '' AND Ledg_Name is not null`,
        );
        const CreatedDo = await sequelize.query(
            `select CONCAT(UTD ,'-',VEHREGNO) AS label, CAST(UTD AS VARCHAR) AS value from TV_DO where LOC_CODE in (${multi_loc}) AND Export_Type = 1`,
        );
        const MaxDoNo = await sequelize.query(
            `SELECT ISNULL(MAX(UTD), 0) + 1 AS MaxDoNo FROM TV_DO`,
        );
        const UsersList = await sequelize.query(
            `select CAST(User_Code AS VARCHAR) AS value , User_Name AS label FROM user_Tbl WHERE Module_Code = 10 AND ISNULL(Export_type, 0) < 3`,
        );
        const salePoLoc = await sequelize.query(
            `SELECT
                CAST(Misc_Code AS VARCHAR) AS value,
                Misc_Name AS label
                FROM Misc_Mst
                WHERE Misc_Type = '695'`,
        );
        const Branches = await sequelize.query(
            `select CAST(Godw_Code AS VARCHAR) AS value , Godw_Name AS label FROM Godown_Mst WHERE ISNULL(Export_type, 0) < 3`,
        );
        const ApproverlistSale = await sequelize.query(
            `select * FROM Expense_Approval_Matrix WHERE module = 'tv' AND Branch_Code in (${multi_loc})`,
        );
        const ApproverlistPurchase = await sequelize.query(
            `select * FROM Expense_Approval_Matrix WHERE module = 'tvp' AND Branch_Code in (${multi_loc})`,
        );
        const SaleExcutiveName = await sequelize.query(
            `select EMPCODE as value, (EMPCODE +' ' + EMPFIRSTNAME + ' ' + EMPLASTNAME) as label from EMPLOYEEMASTER WHERE LASTWOR_DATE IS NULL`,
        );
        const AccExcutiveName = await sequelize.query(
            `select EMPCODE as value, (EMPCODE +' ' + EMPFIRSTNAME + ' ' + EMPLASTNAME) as label from EMPLOYEEMASTER WHERE LASTWOR_DATE IS NULL AND EMPLOYEEDESIGNATION like '%BACK-OFFICE%' OR EMPLOYEEDESIGNATION like '%OFFICE%' `,
        );
        const RMName = await sequelize.query(
            `SELECT
                EMPCODE AS value,
                (EMPCODE + ' ' + EMPFIRSTNAME + ' ' + EMPLASTNAME) AS label
            FROM EMPLOYEEMASTER
            WHERE LASTWOR_DATE IS NULL`,
        );
        const Approvers =
            await sequelize.query(`SELECT COALESCE(MAX(Approver_Count), 0) AS Approver_Count
            FROM (
            SELECT
            (CASE
            WHEN Approver_1A IS NOT NULL AND Approver_2A IS NOT NULL AND Approver_3A IS NOT NULL THEN 3
            WHEN (Approver_1A IS NOT NULL AND Approver_2A IS NOT NULL) OR
            (Approver_1A IS NOT NULL AND Approver_3A IS NOT NULL) OR
            (Approver_2A IS NOT NULL AND Approver_3A IS NOT NULL) THEN 2
            WHEN Approver_1A IS NOT NULL OR Approver_2A IS NOT NULL OR Approver_3A IS NOT NULL THEN 1
            ELSE 0
            END) AS Approver_Count
            FROM
            Expense_Approval_Matrix
            WHERE
            module = 'tv'
            AND Branch_Code in (${multi_loc})
            ) AS subquery;
            `);
        const ApproverContact = await sequelize.query(`SELECT
            (u1.user_name + ' - ' + u1.user_mob) AS Approver_1A_Mob,
            (u2.user_name + ' - ' + u2.user_mob) AS Approver_2A_Mob,
            (u3.user_name + ' - ' + u3.user_mob) AS Approver_3A_Mob
            FROM
            Expense_Approval_Matrix e
            LEFT JOIN
            USER_TBL u1 ON e.Approver_1A = u1.user_Code AND ISNULL(u1.Export_type, 0) = 1 AND u1.Module_Code = 10
            LEFT JOIN
            USER_TBL u2 ON e.Approver_2A = u2.user_Code AND ISNULL(u2.Export_type, 0) = 1 AND u2.Module_Code = 10
            LEFT JOIN
            USER_TBL u3 ON e.Approver_3A = u3.user_Code AND ISNULL(u3.Export_type, 0) = 1 AND u3.Module_Code = 10
            WHERE
            e.module = 'tv';`);
        let SaleInvoice = "";
        if (SaleTab) {
            SaleInvoice = await sequelize.query(`SELECT TRANS_ID FROM GD_FDI_TRANS
            WHERE TRANS_TYPE = 'ps' AND AUTOVYN_FLAG NOT IN (-1)
            AND GE1 IN (SELECT TRANS_REF_NUM FROM GD_FDI_TRANS
            WHERE TRANS_TYPE = 'b')
            AND GE1 NOT IN (SELECT ge1 FROM GD_FDI_TRANS
            where TRANS_TYPE = 'pc') AND
            GE1 = '${VEHREGNO}' AND
            LOC_CD in (SELECT NEWCAR_RCPT
            from Godown_Mst Where
            DMS_TV_Code in (SELECT DMS_TV_Code from Godown_Mst Where Godw_Code in (${multi_loc})))`);
        }
        console.log(SaleInvoice, "SaleInvoice");
        const ApprCount = Approvers[0][0].Approver_Count;
        const RVSF_AGENCY_NAME_OPTION = await MiscMst.findAll({
            attributes: [
                [literal("CAST([misc_code] AS VARCHAR)"), "value"],
                ["misc_name", "label"],
            ],
            where: { misc_type: 690 },
        });
        let data = {
            SALE_CUST_CITY,
            SALE_CUST_STATE,
            SALE_FINANCIER,
            SALE_FIN_TYPE,
            SALE_CUST_CODE,
            SALE_EXEC_DESG,
            PurcBook,
            SaleBook,
            ExpLedger,
            ApprCount,
            Branches,
            salePoLoc,
            ApproverContact,
            Evaluators,
            Dse,
            RMName,
            CreatedDo,
            UsersList,
            ApproverlistSale,
            ApproverlistPurchase,
            DMS_SALE_INV: SaleInvoice[0] ? SaleInvoice[0][0]?.TRANS_ID : "",
            DoNo: MaxDoNo[0] ? MaxDoNo[0][0]?.MaxDoNo : 1,
            RVSF_AGENCY_NAME_OPTION,
            SaleExcutiveName,
            AccExcutiveName,
        };
        await sequelize.close();
        res.send({ success: true, data: data });
    } catch (err) {
        res.status(500).send("Error Occured While Fetching Data");
        console.log(err);
    } finally {
        if (sequelize) {
            await sequelize.close();
        }
    }
};
