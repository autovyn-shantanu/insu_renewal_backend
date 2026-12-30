const Sequelize = require("sequelize");
const _TvIcmMst = function (sequelize, DataTypes) {
  return sequelize.define(
    "TvIcmMst",
    {
      UTD: {
        autoIncrement: true,
        type: DataTypes.INTEGER,
        allowNull: false,
        primaryKey: true,
      },
      TV_PUR_INV: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      TV_SALE_INV: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      CUST_ID: {
        type: DataTypes.STRING(30),
        allowNull: true,
      },
      FILE_NO: {
        type: DataTypes.STRING(30),
        allowNull: true,
      },
      ICM_SAVE_DATE: {
        type: "SMALLDATETIME",
        allowNull: true,
      },
      VEHREGNO: {
        type: DataTypes.STRING(15),
        allowNull: true,
      },
      CHAS_NO: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      ENGINE_NO: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      SELLER_NAME: {
        type: DataTypes.STRING(200),
        allowNull: true,
      },
      MODEL_VARIANT: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      REG_YEAR: {
        type: DataTypes.STRING(10),
        allowNull: true,
      },
      VEH_TYPE: {
        type: DataTypes.STRING(10),
        allowNull: true,
      },
      SALE_STOCK_TYPE: {
        type: DataTypes.STRING(20),
        allowNull: true,
      },
      DMS_SALE_INV: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      PURCHASE_COST: {
        type: DataTypes.DECIMAL(19, 4),
        allowNull: true,
      },
      PUR_EVAL_NAME: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      SALE_CUST_TYPE: {
        type: DataTypes.STRING(20),
        allowNull: true,
      },
      SALE_CUST_CODE: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      SALE_CUST_MOB: {
        type: DataTypes.STRING(15),
        allowNull: true,
      },
      SALE_CUST_ADD: {
        type: DataTypes.STRING(400),
        allowNull: true,
      },
      SALE_CUST_PINCD: {
        type: DataTypes.STRING(10),
        allowNull: true,
      },
      SALE_CUST_PAN: {
        type: DataTypes.STRING(15),
        allowNull: true,
      },
      SALE_CUST_CITY: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      SALE_CUST_STATE: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      SALE_CUST_GST: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      SALE_FINANCIER: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      SALE_FIN_TYPE: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      SALE_FIN_DONO: {
        type: DataTypes.STRING(150),
        allowNull: true,
      },
      SALE_EXEC_DESG: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      SALE_EXEC_NAME: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      DELV_STAT: {
        type: DataTypes.SMALLINT,
        allowNull: true,
      },
      DELV_DATE: {
        type: "SMALLDATETIME",
        allowNull: true,
      },
      REMARKS: {
        type: DataTypes.STRING(400),
        allowNull: true,
      },
      Created_by: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      SALE_DATE: {
        type: "SMALLDATETIME",
        allowNull: true,
      },
      LOC_CODE: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      DRD_ID: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      MODEL_VAR: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      Appr_1_Code: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      Appr_1_Stat: {
        type: DataTypes.TINYINT,
        allowNull: true,
      },
      Appr_1_Rem: {
        type: DataTypes.STRING(300),
        allowNull: true,
      },
      Appr_2_Code: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      Appr_2_Stat: {
        type: DataTypes.TINYINT,
        allowNull: true,
      },
      Appr_2_Rem: {
        type: DataTypes.STRING(300),
        allowNull: true,
      },
      Appr_3_Code: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      Appr_3_Stat: {
        type: DataTypes.TINYINT,
        allowNull: true,
      },
      Appr_3_Rem: {
        type: DataTypes.STRING(300),
        allowNull: true,
      },
      Fin_Appr: {
        type: DataTypes.TINYINT,
        allowNull: true,
      },
      PUR_BOOK: {
        type: DataTypes.STRING(30),
        allowNull: true,
      },
      SALE_BOOK: {
        type: DataTypes.STRING(30),
        allowNull: true,
      },
      PUR_DATE: {
        type: "SMALLDATETIME",
        allowNull: true,
      },
      PUR_CUST_STATE: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      DRD_ID_SALE: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      VERF_DATE: {
        type: "SMALLDATETIME",
        allowNull: true,
      },
      SALE_REMARKS: {
        type: DataTypes.STRING(200),
        allowNull: true,
      },
      DMS_SALE_INV_NO: {
        type: DataTypes.STRING(200),
        allowNull: true,
      },
      KM_DRIVEN: {
        type: DataTypes.STRING(20),
        allowNull: true,
      },
      DMS_BI: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      DMS_DOC: {
        type: DataTypes.STRING(10),
        allowNull: true,
      },
      VIEW_FLAG: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      Export_Type: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      TvDo: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      InsuStatus: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      OwnerStat: {
        type: DataTypes.STRING(10),
        allowNull: true,
      },
      Running_Date: {
        type: "SMALLDATETIME",
        allowNull: true,
      },
      EXCH_BONUS: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      EXCH_BONUS_REMARK: {
        type: DataTypes.STRING(500),
        allowNull: true,
      },
      FORECLOSE_AMT: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      FORECLOSE_AMT_REMARK: {
        type: DataTypes.STRING(500),
        allowNull: true,
      },
      HP_CANCEL: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      HP_CANCEL_REMARK: {
        type: DataTypes.STRING(500),
        allowNull: true,
      },
      NOC_DEPOSIT: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      NOC_DEPOSIT_REMARK: {
        type: DataTypes.STRING(500),
        allowNull: true,
      },
      RC_DEPOSIT: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      RC_DEPOSIT_REMARK: {
        type: DataTypes.STRING(500),
        allowNull: true,
      },
      BACKLOG: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      BACKLOG_REMARK: {
        type: DataTypes.STRING(500),
        allowNull: true,
      },
      TAX_ERROR: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      TAX_ERROR_REMARK: {
        type: DataTypes.STRING(500),
        allowNull: true,
      },
      CHALLAN_REQ: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      CHALLAN_REQ_REMARK: {
        type: DataTypes.STRING(500),
        allowNull: true,
      },
      CNG_RETESTING: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      CNG_RETESTING_REMARK: {
        type: DataTypes.STRING(500),
        allowNull: true,
      },
      CNG_ENTRY_CHRG: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      CNG_ENTRY_CHRG_REMARK: {
        type: DataTypes.STRING(500),
        allowNull: true,
      },
      TRNSFER_NEW_CAR: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      TRNSFER_NEW_CAR_REMARK: {
        type: DataTypes.STRING(500),
        allowNull: true,
      },
      TRNSFER_NEW_CAR_DOC: {
        type: DataTypes.STRING(DataTypes.TEXT), // Or DataTypes.TEXT or DataTypes.STRING(MAX)
        allowNull: true,
      },
      NOC_DEPOSIT_DOC: {
        type: DataTypes.STRING(DataTypes.TEXT),
        allowNull: true,
      },
      RC_DEPOSIT_DOC: {
        type: DataTypes.STRING(DataTypes.TEXT),
        allowNull: true,
      },
      FORCLOSE_AMT_DOC: {
        type: DataTypes.STRING(DataTypes.TEXT),
        allowNull: true,
      },
      VEHICLE_PRICE: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      VEHICLE_PRICE_REMARK: {
        type: DataTypes.STRING(500),
        allowNull: true,
      },
      NOC_DEPOSIT_REFUND: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      NOC_DEPOSIT_REMARK_REFUND: {
        type: DataTypes.STRING(500),
        allowNull: true,
      },
      RC_DEPOSIT_REFUND: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      RC_DEPOSIT_REMARK_REFUND: {
        type: DataTypes.STRING(500),
        allowNull: true,
      },
      FORECLOSE_AMT_REFUND: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      FORECLOSE_AMT_REMARK_REFUND: {
        type: DataTypes.STRING(500),
        allowNull: true,
      },
      Remaining_Amt: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      Purchase_Type: {
        type: DataTypes.STRING(20),
        allowNull: true,
      },
      PYMT_TO_CUSTOMER: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      INSU_CHARGES: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      DUPLICATE_KEY: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      RC_BOOK_ERROR: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      EVALUATOR_FORM: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      EVALUATOR_FORM_REMARK: {
        type: DataTypes.STRING(500),
        allowNull: true,
      },
      EVALUATOR_FORM_DOC: {
        type: DataTypes.STRING(DataTypes.TEXT),
        allowNull: true,
      },
      DRIVING_LICENSE_DOC: {
        type: DataTypes.STRING(DataTypes.TEXT),
        allowNull: true,
      },
      CUSTOMER_ID_DOC: {
        type: DataTypes.STRING(DataTypes.TEXT),
        allowNull: true,
      },
      INSURANCE_POLICY_DOC: {
        type: DataTypes.STRING(DataTypes.TEXT),
        allowNull: true,
      },
      CAR_PAPERS_DOC: {
        type: DataTypes.STRING(DataTypes.TEXT),
        allowNull: true,
      },
      SURVEY_REPORT_DOC: {
        type: DataTypes.STRING(DataTypes.TEXT),
        allowNull: true,
      },
      TRANSMISSION_TYPE: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      PURCHASE_CAR_COLOR: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      FUEL_TYPE: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      CUST_MOB_NO: {
        type: DataTypes.STRING(20),
        allowNull: true,
      },
      ALT_CUST_MOB_NO: {
        type: DataTypes.STRING(20),
        allowNull: true,
      },
      CUST_ADDRESS: {
        type: DataTypes.STRING(500),
        allowNull: true,
      },
      CJAP: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      DMS_BUYING: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      FASTAG: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      HSRP: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      ORIGINAL_TTO_SIGN: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      E_ADHAR: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      ORIGINAL_RC: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      KYC: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      EXCH_BONUS_PASS: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      RELATIONSHIP: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      NO_OF_KEY: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      BUYING_TYPE: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      PURCHASE_DOCS: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      RVSF_AGENCY_NAME: {
        type: DataTypes.STRING(20),
        allowNull: true,
      },
      NEW_CAR_MODEL: {
        type: DataTypes.STRING(200),
        allowNull: true,
      },
      OTHER_AMOUNT_HOLD: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },
      NEW_CAR_RM_NAME: {
        type: DataTypes.STRING(200),
        allowNull: true,
      },
      OTHER_AMOUNT_HOLD_REMARK: {
        type: DataTypes.STRING(300),
        allowNull: true,
      },
      DELIVERY_MILLAGE: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      DMS_SALE: {
        type: DataTypes.STRING(10),
        allowNull: true,
      },
      OLD_CAR_REG_NO: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      RC_STATUS: {
        type: DataTypes.STRING(10),
        allowNull: true,
      },
      INSURANCE_STATUS: {
        type: DataTypes.STRING(10),
        allowNull: true,
      },
      RTO_READY: {
        type: DataTypes.STRING(10),
        allowNull: true,
      },
      POC_LOCATION: {
        type: DataTypes.STRING(50),
        allowNull: true,
      },
      BANK_NOC: {
        type: DataTypes.STRING(10),
        allowNull: true,
      },
      HP_CANCELLED: {
        type: DataTypes.STRING(10),
        allowNull: true,
      },
      CUSTOMER_BROKER_DECLARATION: {
        type: DataTypes.STRING(10),
        allowNull: true,
      },
      RTC_STAMP_PAPER: {
        type: DataTypes.STRING(10),
        allowNull: true,
      },
      SALE_SR_NO: { type: DataTypes.STRING(50), allowNull: true },
      SALE_LOCATION: { type: DataTypes.STRING(100), allowNull: true },
      SALE_CHANNEL: { type: DataTypes.STRING(100), allowNull: true },
      SALE_DSE_NAME: { type: DataTypes.STRING(150), allowNull: true },
      SALE_TL_NAME: { type: DataTypes.STRING(150), allowNull: true },
      SALE_TVM_GM_NAME: { type: DataTypes.STRING(150), allowNull: true },
      SALE_VERIFIED_BY: { type: DataTypes.STRING(150), allowNull: true },
      BOOKING_FORM_DOC: { type: DataTypes.STRING(500), allowNull: true },
      CUSTOMER_BROKER_DECLARATION_DOC: { type: DataTypes.STRING(300), allowNull: true }, // 10 se 500 kiya
      RCM_TRANSFER: { type: DataTypes.STRING(5), allowNull: true },
      RCM_TRANSFER_NAME: { type: DataTypes.STRING(150), allowNull: true },
      RCM_NOT_TRANSFER_REMARK: { type: DataTypes.STRING(50), allowNull: true },
      RCM_DESC_REMARK: { type: DataTypes.STRING(500), allowNull: true },
      RCM_PORTAL_NO: { type: DataTypes.STRING(100), allowNull: true },
      RCM_RC_DOC: { type: DataTypes.STRING(500), allowNull: true },
      RCM_OTHER_DOC: { type: DataTypes.STRING(500), allowNull: true },
      SALE_CUST_MOB_ALT: { type: DataTypes.STRING(20), allowNull: true },
      Mob_Ver: { type: DataTypes.STRING(10), allowNull: true },
      PUR_RC_DOC: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      PUR_INSU_DOC: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      PUR_KYC_DOC: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      PO_MAKER_NAME: {
        type: DataTypes.STRING(30),
        allowNull: true,
      },

      SALE_NOTE_MAKER: {
        type: DataTypes.STRING(30),
        allowNull: true,
      },
    },

    {
      sequelize,
      tableName: "TV_ICM_MST",
      schema: "dbo",
      timestamps: false,
      indexes: [
        {
          name: "PK__TV_ICM_M__C5B6F0D29B4E65DB",
          unique: true,
          fields: [{ name: "UTD" }],
        },
      ],
    }
  );
};

const Joi = require("joi");

const TvIcmMstSchema = Joi.object({
  UTD: Joi.number().allow(null).allow(""),
  TV_PUR_INV: Joi.string().max(50).allow(null).allow(""),
  TV_SALE_INV: Joi.string().max(50).allow(null).allow(""),
  CUST_ID: Joi.string().max(30).allow(null).allow(""),
  FILE_NO: Joi.string().max(30).allow(null).allow(""),
  ICM_SAVE_DATE: Joi.date().raw().allow(null).allow(""),
  VEHREGNO: Joi.string().max(15).allow(null).allow(""),
  CHAS_NO: Joi.string().max(50).allow(null).allow(""),
  ENGINE_NO: Joi.string().max(50).allow(null).allow(""),
  SELLER_NAME: Joi.string().max(200).allow(null).allow(""),
  SALE_STOCK_TYPE: Joi.string().max(20).allow(null).allow(""),
  DMS_SALE_INV: Joi.string().max(50).allow(null).allow(""),
  MODEL_VARIANT: Joi.string().max(100).allow(null).allow(""),
  REG_YEAR: Joi.string().max(10).allow(null).allow(""),
  VEH_TYPE: Joi.string().max(10).allow(null).allow(""),
  PURCHASE_COST: Joi.number().allow(null).allow(""),
  PUR_EVAL_NAME: Joi.string().max(100).allow(null).allow(""),
  SALE_CUST_TYPE: Joi.string().max(20).allow(null).allow(""),
  SALE_CUST_CODE: Joi.number().integer().allow(null).allow(""),
  SALE_CUST_MOB: Joi.string().max(15).allow(null).allow(""),
  SALE_CUST_ADD: Joi.string().max(400).allow(null).allow(""),
  SALE_CUST_PINCD: Joi.string().max(10).allow(null).allow(""),
  SALE_CUST_PAN: Joi.string().max(15).allow(null).allow(""),
  SALE_CUST_CITY: Joi.number().integer().allow(null).allow(""),
  SALE_CUST_STATE: Joi.number().integer().allow(null).allow(""),
  SALE_CUST_GST: Joi.string().max(50).allow(null).allow(""),
  SALE_FINANCIER: Joi.number().integer().allow(null).allow(""),
  SALE_FIN_TYPE: Joi.number().integer().allow(null).allow(""),
  SALE_FIN_DONO: Joi.string().max(150).allow(null).allow(""),
  SALE_EXEC_DESG: Joi.string().max(100).allow(null).allow(""),
  SALE_EXEC_NAME: Joi.string().max(100).allow(null).allow(""),
  DELV_STAT: Joi.number().integer().allow(null).allow(""),
  DELV_DATE: Joi.date().raw().allow(null).allow(""),
  REMARKS: Joi.string().max(400).allow(null).allow(""),
  SALE_DATE: Joi.date().raw().allow(null).allow(""),
  LOC_CODE: Joi.number().integer().allow(null).allow(""),
  DRD_ID: Joi.number().integer().allow(null).allow(""),
  MODEL_VAR: Joi.string().max(100).allow(null).allow(""),
  Appr_1_Code: Joi.number().integer().allow(null),
  Appr_1_Stat: Joi.number().integer().allow(null),
  Appr_1_Rem: Joi.string().max(300).allow(null).allow(""),
  Appr_2_Code: Joi.number().integer().allow(null),
  Appr_2_Stat: Joi.number().integer().allow(null),
  Appr_2_Rem: Joi.string().max(300).allow(null).allow(""),
  Appr_3_Code: Joi.number().integer().allow(null),
  Appr_3_Stat: Joi.number().integer().allow(null),
  Appr_3_Rem: Joi.string().max(300).allow(null).allow(""),
  Fin_Appr: Joi.number().integer().allow(null),
  PUR_BOOK: Joi.string().max(30).allow(null).allow(""),
  SALE_BOOK: Joi.string().max(30).allow(null).allow(""),
  PUR_DATE: Joi.date().raw().allow(null).allow(""),
  PUR_CUST_STATE: Joi.number().integer().allow(null).allow(""),
  DRD_ID_SALE: Joi.number().integer().allow(null).allow(""),
  VERF_DATE: Joi.date().raw().allow(null).allow(""),
  SALE_REMARKS: Joi.string().max(200).allow(null).allow(""),
  DMS_SALE_INV_NO: Joi.string().max(200).allow(null).allow(""),
  KM_DRIVEN: Joi.string().max(20).allow(null).allow(""),
  DMS_BI: Joi.string().max(50).allow(null).allow(""),
  DMS_DOC: Joi.string().max(10).allow(null).allow(""),
  VIEW_FLAG: Joi.number().integer().allow(null).allow(""),
  Export_Type: Joi.number().integer().allow(null).allow(""),
  TvDo: Joi.number().integer().allow(null).allow(""),
  InsuStatus: Joi.string().max(100).allow(null).allow(""),
  OwnerStat: Joi.string().max(100).allow(null).allow(""),
  Running_Date: Joi.date().raw().allow(null).allow(""),
  EXCH_BONUS: Joi.string().max(50).allow(null).allow(""),
  EXCH_BONUS_REMARK: Joi.string().max(500).allow(null).allow(""),
  FORECLOSE_AMT: Joi.string().max(50).allow(null).allow(""),
  FORECLOSE_AMT_REMARK: Joi.string().max(500).allow(null).allow(""),
  HP_CANCEL: Joi.string().max(50).allow(null).allow(""),
  HP_CANCEL_REMARK: Joi.string().max(500).allow(null).allow(""),
  NOC_DEPOSIT: Joi.string().max(50).allow(null).allow(""),
  NOC_DEPOSIT_REMARK: Joi.string().max(500).allow(null).allow(""),
  RC_DEPOSIT: Joi.string().max(50).allow(null).allow(""),
  RC_DEPOSIT_REMARK: Joi.string().max(500).allow(null).allow(""),
  BACKLOG: Joi.string().max(50).allow(null).allow(""),
  BACKLOG_REMARK: Joi.string().max(500).allow(null).allow(""),
  TAX_ERROR: Joi.string().max(50).allow(null).allow(""),
  TAX_ERROR_REMARK: Joi.string().max(500).allow(null).allow(""),
  CHALLAN_REQ: Joi.string().max(50).allow(null).allow(""),
  CHALLAN_REQ_REMARK: Joi.string().max(500).allow(null).allow(""),
  CNG_RETESTING: Joi.string().max(50).allow(null).allow(""),
  CNG_RETESTING_REMARK: Joi.string().max(500).allow(null).allow(""),
  CNG_ENTRY_CHRG: Joi.string().max(50).allow(null).allow(""),
  CNG_ENTRY_CHRG_REMARK: Joi.string().max(500).allow(null).allow(""),
  TRNSFER_NEW_CAR: Joi.string().max(50).allow(null).allow(""),
  TRNSFER_NEW_CAR_REMARK: Joi.string().max(500).allow(null).allow(""),
  TRNSFER_NEW_CAR_DOC: Joi.string().allow(null).allow(""),
  NOC_DEPOSIT_DOC: Joi.string().allow(null).allow(""),
  RC_DEPOSIT_DOC: Joi.string().allow(null).allow(""),
  FORCLOSE_AMT_DOC: Joi.string().allow(null).allow(""),
  VEHICLE_PRICE: Joi.string().max(50).allow(null).allow(""),
  VEHICLE_PRICE_REMARK: Joi.string().max(500).allow(null).allow(""),
  NOC_DEPOSIT_REFUND: Joi.string().max(50).allow(null).allow(""),
  NOC_DEPOSIT_REMARK_REFUND: Joi.string().max(500).allow(null).allow(""),
  RC_DEPOSIT_REFUND: Joi.string().max(50).allow(null).allow(""),
  RC_DEPOSIT_REMARK_REFUND: Joi.string().max(500).allow(null).allow(""),
  FORECLOSE_AMT_REFUND: Joi.string().max(50).allow(null).allow(""),
  FORECLOSE_AMT_REMARK_REFUND: Joi.string().max(500).allow(null).allow(""),
  Remaining_Amt: Joi.string().max(50).allow(null).allow(""),
  Purchase_Type: Joi.string().max(20).allow(null).allow(""),
  PYMT_TO_CUSTOMER: Joi.string().max(50).allow(null).allow(""),
  INSU_CHARGES: Joi.string().max(50).allow(null).allow(""),
  DUPLICATE_KEY: Joi.string().max(50).allow(null).allow(""),
  RC_BOOK_ERROR: Joi.string().max(50).allow(null).allow(""),
  EVALUATOR_FORM: Joi.string().max(50).allow(null).allow(""),
  EVALUATOR_FORM_REMARK: Joi.string().max(500).allow(null).allow(""),
  EVALUATOR_FORM_DOC: Joi.string().allow(null).allow(""),
  DRIVING_LICENSE_DOC: Joi.string().allow(null).allow(""),
  CUSTOMER_ID_DOC: Joi.string().allow(null).allow(""),
  INSURANCE_POLICY_DOC: Joi.string().allow(null).allow(""),
  CAR_PAPERS_DOC: Joi.string().allow(null).allow(""),
  SURVEY_REPORT_DOC: Joi.string().allow(null).allow(""),
  TRANSMISSION_TYPE: Joi.string().allow(null, ""),
  PURCHASE_CAR_COLOR: Joi.string().allow(null, ""),
  FUEL_TYPE: Joi.string().allow(null, ""),
  CUST_MOB_NO: Joi.string().allow(null, ""),
  ALT_CUST_MOB_NO: Joi.string().allow(null, ""),
  CUST_ADDRESS: Joi.string().allow(null, ""),
  CJAP: Joi.string().allow(null, ""),
  DMS_BUYING: Joi.string().allow(null, ""),
  FASTAG: Joi.string().allow(null, ""),
  HSRP: Joi.string().allow(null, ""),
  ORIGINAL_TTO_SIGN: Joi.string().allow(null, ""),
  E_ADHAR: Joi.string().allow(null, ""),
  ORIGINAL_RC: Joi.string().allow(null, ""),
  KYC: Joi.string().allow(null, ""),
  EXCH_BONUS_PASS: Joi.string().allow(null, ""),
  RELATIONSHIP: Joi.string().allow(null, ""),
  NO_OF_KEY: Joi.number().integer().allow(null, ""),
  BUYING_TYPE: Joi.string().allow(null, ""),
  PURCHASE_DOCS: Joi.alternatives()
    .try(
      Joi.array().items(
        Joi.object({
          srno: Joi.number().required(),
          name: Joi.string().allow(null, ""),
          path: Joi.string().allow(null, ""),
        })
      ),
      Joi.string()
    )
    .allow(null),
  RVSF_AGENCY_NAME: Joi.string().allow(null, ""),
  NEW_CAR_MODEL: Joi.string().allow(null, ""),
  OTHER_AMOUNT_HOLD: Joi.string().allow(null, ""),
  OTHER_AMOUNT_: Joi.string().allow(null, ""),
  NEW_CAR_RM_NAME: Joi.string().allow(null, ""),
  OTHER_AMOUNT_HOLD_REMARK: Joi.string().allow(null, ""),
  DELIVERY_MILLAGE: Joi.string().allow(null, ""),
  DMS_SALE: Joi.string().allow(null, ""),
  OLD_CAR_REG_NO: Joi.string().allow(null, ""),
  RC_STATUS: Joi.string().allow(null, ""),
  INSURANCE_STATUS: Joi.string().allow(null, ""),
  RTO_READY: Joi.string().allow(null, ""),
  POC_LOCATION: Joi.string().allow(null, ""),
  BANK_NOC: Joi.string().allow(null, ""),
  HP_CANCELLED: Joi.string().allow(null, ""),
  CUSTOMER_BROKER_DECLARATION: Joi.string().allow(null, ""),
  RTC_STAMP_PAPER: Joi.string().allow(null, ""),
  SALE_SR_NO: Joi.string().allow(null, ""),
  SALE_LOCATION: Joi.string().allow(null, ""),
  SALE_CHANNEL: Joi.string().allow(null, ""),
  SALE_DSE_NAME: Joi.string().allow(null, ""),
  SALE_TL_NAME: Joi.string().allow(null, ""),
  SALE_TVM_GM_NAME: Joi.string().allow(null, ""),
  SALE_VERIFIED_BY: Joi.string().allow(null, ""),
  BOOKING_FORM_DOC: Joi.string().allow(null, ""),
  CUSTOMER_BROKER_DECLARATION_DOC: Joi.string().allow(null, ""),
  RCM_TRANSFER: Joi.string().allow(null, ""),
  RCM_TRANSFER_NAME: Joi.string().allow(null, ""),
  RCM_NOT_TRANSFER_REMARK: Joi.string().allow(null, ""),
  RCM_DESC_REMARK: Joi.string().allow(null, ""),
  RCM_PORTAL_NO: Joi.string().allow(null, ""),
  RCM_RC_DOC: Joi.string().allow(null, ""),
  RCM_OTHER_DOC: Joi.string().allow(null, ""),
  SALE_CUST_MOB_ALT: Joi.string().allow(null, ""),
  Mob_Ver: Joi.string().allow(null, ""),
  PUR_RC_DOC: Joi.string().allow(null, ""),
  PUR_INSU_DOC: Joi.string().allow(null, ""),
  PUR_KYC_DOC: Joi.string().allow(null, ""),
  PO_MAKER_NAME: Joi.string().max(30).allow(null, "").optional(),
  SALE_NOTE_MAKER: Joi.string().max(30).allow(null, "").optional(),
});

module.exports = { _TvIcmMst, TvIcmMstSchema };
