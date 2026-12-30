const Sequelize = require("sequelize");

/*
 * PO_DTL -> PR + PO item lines (TRAN_ID = PO_MST.TRAN_ID)
 * DISCOUNT        = discount %
 * DISCOUNT_AMOUNT = discount in rupees
 * PENDING_QTY     = ORDER_QTY - RECEIVED_QTY - SHORT_QTY
 */
const _PoDtl = function (sequelize, DataTypes) {
    const dec = (p, s, def) => ({
        type: DataTypes.DECIMAL(p, s),
        allowNull: false,
        defaultValue: def,
    });

    return sequelize.define(
        "PoDtl",
        {
            UTD: { autoIncrement: true, type: DataTypes.BIGINT, allowNull: false, primaryKey: true, field: "UTD" },

            TRAN_ID: {
                type: DataTypes.BIGINT,
                allowNull: false,
                field: "TRAN_ID",
                references: { model: "PO_MST", key: "TRAN_ID" },
            },
            SR_NO: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1, field: "SR_NO" },
            REF_DTL_ID: { type: DataTypes.BIGINT, allowNull: true, field: "REF_DTL_ID" },

            // ---------- Item ----------
            CATEGORY_ID: { type: DataTypes.BIGINT, allowNull: true, field: "CATEGORY_ID" },
            CATEGORY_NAME: { type: DataTypes.STRING(150), allowNull: true, field: "CATEGORY_NAME" },
            SUB_CATEGORY_ID: { type: DataTypes.BIGINT, allowNull: true, field: "SUB_CATEGORY_ID" },
            SUB_CATEGORY_NAME: { type: DataTypes.STRING(150), allowNull: true, field: "SUB_CATEGORY_NAME" },
            ITEM_ID: { type: DataTypes.BIGINT, allowNull: true, field: "ITEM_ID" },
            ITEM_CODE: { type: DataTypes.STRING(50), allowNull: true, field: "ITEM_CODE" },
            ITEM_NAME: { type: DataTypes.STRING(250), allowNull: true, field: "ITEM_NAME" },
            ITEM_DESC: { type: DataTypes.STRING(500), allowNull: true, field: "ITEM_DESC" },
            ITEM_TYPE: { type: DataTypes.STRING(30), allowNull: true, field: "ITEM_TYPE" },
            HSN_CODE: { type: DataTypes.STRING(20), allowNull: true, field: "HSN_CODE" },
            OTHER_ITEM: { type: DataTypes.STRING(250), allowNull: true, field: "OTHER_ITEM" },
            IS_OTHER_ITEM: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: "IS_OTHER_ITEM" },
            UOM: { type: DataTypes.STRING(50), allowNull: true, field: "UOM" },

            // ---------- Quantity ----------
            REQUEST_QTY: { ...dec(18, 3, 0), field: "REQUEST_QTY" },
            APPROVED_QTY: { ...dec(18, 3, 0), field: "APPROVED_QTY" },
            ORDER_QTY: { ...dec(18, 3, 0), field: "ORDER_QTY" },
            RECEIVED_QTY: { ...dec(18, 3, 0), field: "RECEIVED_QTY" },
            RETURN_QTY: { ...dec(18, 3, 0), field: "RETURN_QTY" },
            SHORT_QTY: { ...dec(18, 3, 0), field: "SHORT_QTY" },
            ACCEPTED_QTY: { ...dec(18, 3, 0), field: "ACCEPTED_QTY" }, // GRN line: RECEIVED - RETURN
            PENDING_QTY: { ...dec(18, 3, 0), field: "PENDING_QTY" },

            // ---------- Rate & Tax ----------
            ESTIMATED_RATE: { type: DataTypes.DECIMAL(18, 2), allowNull: true, field: "ESTIMATED_RATE" },
            RATE: { ...dec(18, 2, 0), field: "RATE" },
            DISCOUNT: { ...dec(8, 2, 0), field: "DISCOUNT" },
            DISCOUNT_AMOUNT: { ...dec(18, 2, 0), field: "DISCOUNT_AMOUNT" },
            TAXABLE_AMOUNT: { ...dec(18, 2, 0), field: "TAXABLE_AMOUNT" },
            GST_PERCT: { ...dec(8, 2, 0), field: "GST_PERCT" },
            GST_AMOUNT: { ...dec(18, 2, 0), field: "GST_AMOUNT" },
            TOTAL_AMOUNT: { ...dec(18, 2, 0), field: "TOTAL_AMOUNT" },

            // ---------- Stock ----------
            AVAILABLE_STOCK: { ...dec(18, 3, 0), field: "AVAILABLE_STOCK" },
            MIN_STOCK: { ...dec(18, 3, 0), field: "MIN_STOCK" },
            MAX_STOCK: { ...dec(18, 3, 0), field: "MAX_STOCK" },

            // ---------- Delivery ----------
            EXPECTED_DATE: { type: DataTypes.DATEONLY, allowNull: true, field: "EXPECTED_DATE" },
            RECEIVED_DATE: { type: DataTypes.DATEONLY, allowNull: true, field: "RECEIVED_DATE" },

            // ---------- Additional ----------
            RETURN_REASON: { type: DataTypes.STRING(500), allowNull: true, field: "RETURN_REASON" },
            REMARK: { type: DataTypes.STRING(1000), allowNull: true, field: "REMARK" },
            RATE_CONTRACT_ID: { type: DataTypes.BIGINT, allowNull: true, field: "RATE_CONTRACT_ID" },
            CONTRACT_RATE: { type: DataTypes.DECIMAL(18, 2), allowNull: true, field: "CONTRACT_RATE" },
            LAST_PURCHASE_RATE: { type: DataTypes.DECIMAL(18, 2), allowNull: true, field: "LAST_PURCHASE_RATE" },

            // ---------- Audit ----------
            CREATED_BY: { type: DataTypes.STRING(50), allowNull: true, field: "CREATED_BY" },
            CREATED_AT: { type: DataTypes.DATE, allowNull: false, defaultValue: Sequelize.literal("getdate()"), field: "CREATED_AT" },
            MODIFIED_BY: { type: DataTypes.STRING(50), allowNull: true, field: "MODIFIED_BY" },
            MODIFIED_AT: { type: DataTypes.DATE, allowNull: true, field: "MODIFIED_AT" },

            Export_Type: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1, field: "Export_Type" },
        },
        {
            sequelize,
            tableName: "PO_DTL",
            schema: "dbo",
            timestamps: false,
            indexes: [
                { name: "PK__PO_DTL", unique: true, fields: [{ name: "UTD" }] },
                { name: "IX_PO_DTL_TRAN_ID", fields: [{ name: "TRAN_ID" }] },
                { name: "IX_PO_DTL_ITEM", fields: [{ name: "ITEM_ID" }] },
            ],
        }
    );
};

module.exports = _PoDtl;

/* init-models.js me:
 *
 * PoMst.hasMany(PoDtl, { as: "items", foreignKey: "TRAN_ID" });
 * PoDtl.belongsTo(PoMst, { as: "master", foreignKey: "TRAN_ID" });
 */
