const Sequelize = require("sequelize");

/*
 * PO_MST -> PR + PO master
 * TRAN_TYPE    : 1=PR, 2=PO, 3=GRN
 * REF_TRAN_ID  : PO -> source PR TRAN_ID | GRN -> source PO TRAN_ID
 *
 * init-models.js me linking associations:
 *   PoMst.hasMany(PoDtl, { as: "items", foreignKey: "TRAN_ID" });
 *   PoDtl.belongsTo(PoMst, { as: "master", foreignKey: "TRAN_ID" });
 *   PoMst.belongsTo(PoMst, { as: "refDoc", foreignKey: "REF_TRAN_ID", constraints: false });
 *   PoMst.hasMany(PoMst, { as: "grns", foreignKey: "REF_TRAN_ID", constraints: false, scope: { TRAN_TYPE: 3 } });
 *   PoMst.hasMany(PoMst, { as: "pos",  foreignKey: "REF_TRAN_ID", constraints: false, scope: { TRAN_TYPE: 2 } });
 * REQUEST_TYPE : 1=Employee Wise, 2=Branch Wise, 3=Common
 * SOURCE_TYPE  : 1=Rate Contract, 2=Reorder Plan, 3=Purchase Request, 4=Manual, 5=Suggested
 * DOC_STATUS   : 0=Draft, 1=Pending, 2=Approved, 3=Rejected, 4=On Hold, 5=Sent Back,
 *                6=Completed/Closed, 7=Partially Completed, 8=Sent to Vendor,
 *                9=Short Closed, 10=PO Created (PR only)
 * APPR_n_STATUS: 0=Waiting, 1=Pending, 2=Approved, 3=Rejected, 4=On Hold, 5=Sent Back
 * TERMS_MODE   : 1=Standard, 2=Vendor, 3=Custom
 */
const _POMst = function (sequelize, DataTypes) {
    const dec = (p, s, def) => ({
        type: DataTypes.DECIMAL(p, s),
        allowNull: false,
        defaultValue: def,
    });

    return sequelize.define(
        "PoMst",
        {
            TRAN_ID: { autoIncrement: true, type: DataTypes.BIGINT, allowNull: false, primaryKey: true, field: "TRAN_ID" },

            // ---------- Transaction ----------
            TRAN_TYPE: { type: DataTypes.INTEGER, allowNull: false, field: "TRAN_TYPE" },
            DOC_NO: { type: DataTypes.STRING(50), allowNull: true, field: "DOC_NO" },
            DOC_DATE: { type: DataTypes.DATEONLY, allowNull: false, field: "DOC_DATE" },
            REF_TRAN_ID: { type: DataTypes.BIGINT, allowNull: true, field: "REF_TRAN_ID" },
            LINKED_TRAN_ID: { type: DataTypes.BIGINT, allowNull: true, field: "LINKED_TRAN_ID" },
            SOURCE_TYPE: { type: DataTypes.INTEGER, allowNull: true, field: "SOURCE_TYPE" },

            // ---------- Request ----------
            REQUEST_TYPE: { type: DataTypes.INTEGER, allowNull: true, field: "REQUEST_TYPE" },
            FOR_EMPLOYEE: { type: DataTypes.STRING(200), allowNull: true, field: "FOR_EMPLOYEE" },
            DEPARTMENT_ID: { type: DataTypes.INTEGER, allowNull: true, field: "DEPARTMENT_ID" },
            BRANCH_ID: { type: DataTypes.INTEGER, allowNull: true, field: "BRANCH_ID" },
            DELIVERY_BRANCH_ID: { type: DataTypes.INTEGER, allowNull: true, field: "DELIVERY_BRANCH_ID" },
            REQUESTED_BY: { type: DataTypes.STRING(50), allowNull: true, field: "REQUESTED_BY" },
            ASSET_CATEGORY_ID: { type: DataTypes.BIGINT, allowNull: true, field: "ASSET_CATEGORY_ID" },

            // ---------- Vendor ----------
            VENDOR_ID: { type: DataTypes.BIGINT, allowNull: true, field: "VENDOR_ID" },
            VENDOR_NAME: { type: DataTypes.STRING(200), allowNull: true, field: "VENDOR_NAME" },
            VENDOR_CONTACT_NAME: { type: DataTypes.STRING(150), allowNull: true, field: "VENDOR_CONTACT_NAME" },
            VENDOR_MOBILE: { type: DataTypes.STRING(20), allowNull: true, field: "VENDOR_MOBILE" },
            VENDOR_EMAIL: { type: DataTypes.STRING(150), allowNull: true, field: "VENDOR_EMAIL" },
            VENDOR_GSTIN: { type: DataTypes.STRING(20), allowNull: true, field: "VENDOR_GSTIN" },
            VENDOR_ADDRESS: { type: DataTypes.STRING(500), allowNull: true, field: "VENDOR_ADDRESS" },

            // ---------- Terms & Delivery ----------
            PAYMENT_TERMS: { type: DataTypes.STRING(500), allowNull: true, field: "PAYMENT_TERMS" },
            DELIVERY_TERMS: { type: DataTypes.STRING(500), allowNull: true, field: "DELIVERY_TERMS" },
            EXPECTED_DELIVERY_DATE: { type: DataTypes.DATEONLY, allowNull: true, field: "EXPECTED_DELIVERY_DATE" },
            TERMS_MODE: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1, field: "TERMS_MODE" },
            TERMS_TEXT: { type: DataTypes.TEXT, allowNull: true, field: "TERMS_TEXT" },

            // ---------- Amounts ----------
            SUB_TOTAL: { ...dec(18, 2, 0), field: "SUB_TOTAL" },
            DISCOUNT_AMOUNT: { ...dec(18, 2, 0), field: "DISCOUNT_AMOUNT" },
            TAXABLE_AMOUNT: { ...dec(18, 2, 0), field: "TAXABLE_AMOUNT" },
            GST_AMOUNT: { ...dec(18, 2, 0), field: "GST_AMOUNT" },
            ROUND_OFF: { ...dec(18, 2, 0), field: "ROUND_OFF" },
            NET_AMOUNT: { ...dec(18, 2, 0), field: "NET_AMOUNT" },

            // ---------- Status ----------
            DOC_STATUS: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: "DOC_STATUS" },

            // ---------- Approval L1 ----------
            APPR_1_CODE: { type: DataTypes.STRING(50), allowNull: true, field: "APPR_1_CODE" },
            APPR_1_STATUS: { type: DataTypes.INTEGER, allowNull: true, field: "APPR_1_STATUS" },
            APPR_1_DATE: { type: DataTypes.DATE, allowNull: true, field: "APPR_1_DATE" },
            APPR_1_REMARK: { type: DataTypes.STRING(500), allowNull: true, field: "APPR_1_REMARK" },

            // ---------- Approval L2 ----------
            APPR_2_CODE: { type: DataTypes.STRING(50), allowNull: true, field: "APPR_2_CODE" },
            APPR_2_STATUS: { type: DataTypes.INTEGER, allowNull: true, field: "APPR_2_STATUS" },
            APPR_2_DATE: { type: DataTypes.DATE, allowNull: true, field: "APPR_2_DATE" },
            APPR_2_REMARK: { type: DataTypes.STRING(500), allowNull: true, field: "APPR_2_REMARK" },

            // ---------- Approval L3 ----------
            APPR_3_CODE: { type: DataTypes.STRING(50), allowNull: true, field: "APPR_3_CODE" },
            APPR_3_STATUS: { type: DataTypes.INTEGER, allowNull: true, field: "APPR_3_STATUS" },
            APPR_3_DATE: { type: DataTypes.DATE, allowNull: true, field: "APPR_3_DATE" },
            APPR_3_REMARK: { type: DataTypes.STRING(500), allowNull: true, field: "APPR_3_REMARK" },

            NEXT_LEVEL_APPR_CODE: { type: DataTypes.STRING(50), allowNull: true, field: "NEXT_LEVEL_APPR_CODE" },
            CURRENT_APPR_LEVEL: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: "CURRENT_APPR_LEVEL" },
            TOTAL_APPR_LEVELS: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: "TOTAL_APPR_LEVELS" },
            APPR_SLA_HOURS: { type: DataTypes.INTEGER, allowNull: true, field: "APPR_SLA_HOURS" },
            APPR_PENDING_SINCE: { type: DataTypes.DATE, allowNull: true, field: "APPR_PENDING_SINCE" },
            APPROVED_AT: { type: DataTypes.DATE, allowNull: true, field: "APPROVED_AT" },

            // ---------- Vendor Acknowledgement ----------
            VENDOR_ACK_STATUS: { type: DataTypes.INTEGER, allowNull: true, field: "VENDOR_ACK_STATUS" },
            VENDOR_ACK_DATE: { type: DataTypes.DATE, allowNull: true, field: "VENDOR_ACK_DATE" },

            // ---------- Sent to vendor / approver ----------
            SENT_WA_VENDOR_AT: { type: DataTypes.DATE, allowNull: true, field: "SENT_WA_VENDOR_AT" },
            SENT_MAIL_VENDOR_AT: { type: DataTypes.DATE, allowNull: true, field: "SENT_MAIL_VENDOR_AT" },
            SENT_WA_APPROVER_AT: { type: DataTypes.DATE, allowNull: true, field: "SENT_WA_APPROVER_AT" },
            SENT_MAIL_APPROVER_AT: { type: DataTypes.DATE, allowNull: true, field: "SENT_MAIL_APPROVER_AT" },
            SENT_MANUAL_AT: { type: DataTypes.DATE, allowNull: true, field: "SENT_MANUAL_AT" },

            // ---------- Invoice ----------
            INVOICE_NO: { type: DataTypes.STRING(100), allowNull: true, field: "INVOICE_NO" },
            INVOICE_DATE: { type: DataTypes.DATEONLY, allowNull: true, field: "INVOICE_DATE" },
            GRN_CHECKS_DONE: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: "GRN_CHECKS_DONE" },

            // ---------- Goods receipt summary ----------
            TOTAL_RECEIVED_QTY: { ...dec(18, 3, 0), field: "TOTAL_RECEIVED_QTY" },
            TOTAL_RETURN_QTY: { ...dec(18, 3, 0), field: "TOTAL_RETURN_QTY" },
            TOTAL_PENDING_QTY: { ...dec(18, 3, 0), field: "TOTAL_PENDING_QTY" },
            STOCK_IN_STATUS: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: "STOCK_IN_STATUS" },
            STOCK_IN_DATE: { type: DataTypes.DATE, allowNull: true, field: "STOCK_IN_DATE" },

            // ---------- Other ----------
            REMARK: { type: DataTypes.STRING(1000), allowNull: true, field: "REMARK" },
            // multiple files -> JSON array string. Use get/set so you read/write a normal array.
            DOCUMENT_PATH: {
                type: DataTypes.TEXT,
                allowNull: true,
                field: "DOCUMENT_PATH",
                get() {
                    const v = this.getDataValue("DOCUMENT_PATH");
                    if (!v) return [];
                    try { return JSON.parse(v); } catch (e) { return [v]; }
                },
                set(val) {
                    this.setDataValue("DOCUMENT_PATH", val == null ? null : JSON.stringify(val));
                },
            },

            // ---------- Location & Audit ----------
            LOC_CODE: { type: DataTypes.INTEGER, allowNull: true, field: "LOC_CODE" },
            CREATED_BY: { type: DataTypes.STRING(50), allowNull: true, field: "CREATED_BY" },
            CREATED_AT: { type: DataTypes.DATE, allowNull: false, defaultValue: Sequelize.literal("getdate()"), field: "CREATED_AT" },
            MODIFIED_BY: { type: DataTypes.STRING(50), allowNull: true, field: "MODIFIED_BY" },
            MODIFIED_AT: { type: DataTypes.DATE, allowNull: true, field: "MODIFIED_AT" },

            Export_Type: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1, field: "Export_Type" },
        },
        {
            sequelize,
            tableName: "PO_MST",
            schema: "dbo",
            timestamps: false,
            indexes: [
                { name: "PK__PO_MST", unique: true, fields: [{ name: "TRAN_ID" }] },
                { name: "IX_PO_MST_TYPE_STATUS", fields: [{ name: "TRAN_TYPE" }, { name: "DOC_STATUS" }] },
                { name: "IX_PO_MST_VENDOR", fields: [{ name: "VENDOR_ID" }] },
                { name: "IX_PO_MST_REF", fields: [{ name: "REF_TRAN_ID" }] },
            ],
        }
    );
};

module.exports = _POMst;
