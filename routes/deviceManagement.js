const { QueryTypes } = require("sequelize");
const { dbname } = require("../utils/dbconfig");

function emptyToNull(val) {
  if (val === undefined || val === null) return null;
  const str = String(val).trim();
  return str === "" ? null : str;
}

// Save GPS Device (tran_type = 1) or SIM (tran_type = 2) with tran_type-wise auto sequence_no
exports.saveDevice = async function (req, res) {
  let sequelize;
  let t;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const tranType = Number(req.body.tran_type);
    const rawDeviceType = emptyToNull(req.body.device_type);
    const deviceType = tranType === 1 ? rawDeviceType : null;
    const number = emptyToNull(req.body.number);
    const createdBy = emptyToNull(req.body.Created_By);

    if (tranType !== 1 && tranType !== 2) {
      return res.status(400).send({
        Status: false,
        Message: "Invalid tran_type. Use 1 for GPS Device or 2 for SIM",
      });
    }

    if (tranType === 1 && deviceType !== "1" && deviceType !== "2") {
      return res.status(400).send({
        Status: false,
        Message: "Invalid device_type. Use 1 for EC33 or 2 for EC08",
      });
    }

    if (!number) {
      return res.status(400).send({
        Status: false,
        Message: tranType === 1 ? "Device IMEI number is mandatory" : "SIM number is mandatory",
      });
    }

    t = await sequelize.transaction();

    const existing = await sequelize.query(
      `SELECT TOP 1 UTD
       FROM Device_Management
       WHERE tran_type = :tran_type AND number = :number`,
      {
        replacements: {
          tran_type: tranType,
          number,
        },
        type: QueryTypes.SELECT,
        transaction: t,
      }
    );

    if (existing.length > 0) {
      await t.rollback();
      return res.status(400).send({
        Status: false,
        Message: tranType === 1 ? "Device IMEI number already exists" : "SIM number already exists",
      });
    }

    const seqQuery =
      tranType === 1
        ? `SELECT ISNULL(MAX(sequence_no), 0) + 1 AS nextSeq
           FROM Device_Management WITH (UPDLOCK, HOLDLOCK)
           WHERE tran_type = :tran_type AND device_type = :device_type`
        : `SELECT ISNULL(MAX(sequence_no), 0) + 1 AS nextSeq
           FROM Device_Management WITH (UPDLOCK, HOLDLOCK)
           WHERE tran_type = :tran_type`;

    const seqRows = await sequelize.query(seqQuery, {
      replacements:
        tranType === 1
          ? { tran_type: tranType, device_type: deviceType }
          : { tran_type: tranType },
      type: QueryTypes.SELECT,
      transaction: t,
    });

    const nextSeq = seqRows[0]?.nextSeq || 1;

    const inserted = await sequelize.query(
      `INSERT INTO Device_Management
        (tran_type, device_type, sequence_no, number, Created_By)
       OUTPUT INSERTED.UTD, INSERTED.tran_type, INSERTED.device_type, INSERTED.sequence_no, INSERTED.number, INSERTED.Created_By, INSERTED.CREATED_AT
       VALUES
        (:tran_type, :device_type, :sequence_no, :number, :Created_By)`,
      {
        replacements: {
          tran_type: tranType,
          device_type: deviceType,
          sequence_no: nextSeq,
          number,
          Created_By: createdBy,
        },
        type: QueryTypes.SELECT,
        transaction: t,
      }
    );

    await t.commit();
    return res.status(200).send({
      Status: true,
      Message: tranType === 1 ? "GPS Device Saved Successfully" : "SIM Saved Successfully",
      Result: inserted[0] || null,
    });
  } catch (e) {
    console.error("saveDevice error:", e);
    if (t && !t.finished) await t.rollback();
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error saving device/SIM",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// Update GPS Device (tran_type = 1) or SIM (tran_type = 2) by UTD
exports.updateDevice = async function (req, res) {
  let sequelize;
  let t;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const utd = Number(req.body.UTD);
    const number = emptyToNull(req.body.number);
    const hasTranType = req.body.tran_type !== undefined && req.body.tran_type !== null && String(req.body.tran_type).trim() !== "";
    const requestedTranType = hasTranType ? Number(req.body.tran_type) : null;
    const hasDeviceType = req.body.device_type !== undefined && req.body.device_type !== null && String(req.body.device_type).trim() !== "";
    const requestedDeviceType = hasDeviceType ? String(req.body.device_type).trim() : null;

    if (!Number.isInteger(utd) || utd <= 0) {
      return res.status(400).send({
        Status: false,
        Message: "Valid UTD is mandatory",
      });
    }

    if (hasTranType && requestedTranType !== 1 && requestedTranType !== 2) {
      return res.status(400).send({
        Status: false,
        Message: "Invalid tran_type. Use 1 for GPS Device or 2 for SIM",
      });
    }

    if (!number) {
      return res.status(400).send({
        Status: false,
        Message: requestedTranType === 2 ? "SIM number is mandatory" : "Device/SIM number is mandatory",
      });
    }

    t = await sequelize.transaction();

    const currentRows = await sequelize.query(
      `SELECT TOP 1 UTD, tran_type, device_type, sequence_no
       FROM Device_Management WITH (UPDLOCK, HOLDLOCK)
       WHERE UTD = :UTD`,
      {
        replacements: { UTD: utd },
        type: QueryTypes.SELECT,
        transaction: t,
      }
    );

    if (currentRows.length === 0) {
      await t.rollback();
      return res.status(404).send({
        Status: false,
        Message: "Device/SIM record not found",
      });
    }

    const currentRecord = currentRows[0];
    const finalTranType = hasTranType ? requestedTranType : Number(currentRecord.tran_type);
    const currentDeviceType = emptyToNull(currentRecord.device_type);
    const finalDeviceType =
      finalTranType === 1 ? (hasDeviceType ? requestedDeviceType : currentDeviceType) : null;

    if (finalTranType === 1 && finalDeviceType !== "1" && finalDeviceType !== "2") {
      await t.rollback();
      return res.status(400).send({
        Status: false,
        Message: "Invalid device_type. Use 1 for EC33 or 2 for EC08",
      });
    }

    const duplicate = await sequelize.query(
      `SELECT TOP 1 UTD
       FROM Device_Management
       WHERE tran_type = :tran_type AND number = :number AND UTD <> :UTD`,
      {
        replacements: {
          tran_type: finalTranType,
          number,
          UTD: utd,
        },
        type: QueryTypes.SELECT,
        transaction: t,
      }
    );

    if (duplicate.length > 0) {
      await t.rollback();
      return res.status(400).send({
        Status: false,
        Message: finalTranType === 1 ? "Device IMEI number already exists" : "SIM number already exists",
      });
    }

    let finalSeqNo = currentRecord.sequence_no;
    const tranTypeChanged = finalTranType !== Number(currentRecord.tran_type);
    const deviceTypeChanged = finalTranType === 1 && finalDeviceType !== currentDeviceType;

    if (tranTypeChanged || deviceTypeChanged) {
      const seqQuery =
        finalTranType === 1
          ? `SELECT ISNULL(MAX(sequence_no), 0) + 1 AS nextSeq
             FROM Device_Management WITH (UPDLOCK, HOLDLOCK)
             WHERE tran_type = :tran_type AND device_type = :device_type`
          : `SELECT ISNULL(MAX(sequence_no), 0) + 1 AS nextSeq
             FROM Device_Management WITH (UPDLOCK, HOLDLOCK)
             WHERE tran_type = :tran_type`;

      const seqRows = await sequelize.query(seqQuery, {
        replacements:
          finalTranType === 1
            ? { tran_type: finalTranType, device_type: finalDeviceType }
            : { tran_type: finalTranType },
        type: QueryTypes.SELECT,
        transaction: t,
      });
      finalSeqNo = seqRows[0]?.nextSeq || 1;
    }

    const updated = await sequelize.query(
      `UPDATE Device_Management
       SET tran_type = :tran_type,
           device_type = :device_type,
           sequence_no = :sequence_no,
           number = :number
       OUTPUT INSERTED.UTD, INSERTED.tran_type, INSERTED.device_type, INSERTED.sequence_no, INSERTED.number, INSERTED.Created_By, INSERTED.CREATED_AT
       WHERE UTD = :UTD`,
      {
        replacements: {
          UTD: utd,
          tran_type: finalTranType,
          device_type: finalDeviceType,
          sequence_no: finalSeqNo,
          number,
        },
        type: QueryTypes.SELECT,
        transaction: t,
      }
    );

    await t.commit();
    return res.status(200).send({
      Status: true,
      Message: finalTranType === 1 ? "GPS Device Updated Successfully" : "SIM Updated Successfully",
      Result: updated[0] || null,
    });
  } catch (e) {
    console.error("updateDevice error:", e);
    if (t && !t.finished) await t.rollback();
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error updating device/SIM",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// Fetch GPS Devices (tran_type = 1) and SIMs (tran_type = 2)
exports.getDeviceList = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const hasTranType =
      req.query.tran_type !== undefined &&
      req.query.tran_type !== null &&
      String(req.query.tran_type).trim() !== "";
    const tranType = hasTranType ? Number(req.query.tran_type) : null;

    if (hasTranType && tranType !== 1 && tranType !== 2) {
      return res.status(400).send({
        Status: false,
        Message: "Invalid tran_type. Use 1 for GPS Device or 2 for SIM",
      });
    }

    const hasDeviceType =
      req.query.device_type !== undefined &&
      req.query.device_type !== null &&
      String(req.query.device_type).trim() !== "";
    const deviceType = hasDeviceType ? String(req.query.device_type).trim() : null;

    if (hasDeviceType && deviceType !== "1" && deviceType !== "2") {
      return res.status(400).send({
        Status: false,
        Message: "Invalid device_type. Use 1 for EC33 or 2 for EC08",
      });
    }

    const conditions = [];
    const replacements = {};
    if (hasTranType) {
      conditions.push("tran_type = :tran_type");
      replacements.tran_type = tranType;
    }
    if (hasDeviceType) {
      conditions.push("device_type = :device_type");
      replacements.device_type = deviceType;
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const result = await sequelize.query(
      `SELECT UTD, tran_type, device_type, sequence_no, number, Created_By, CREATED_AT
       FROM Device_Management
       ${whereClause}
       ORDER BY tran_type ASC, device_type ASC, sequence_no DESC`,
      {
        replacements,
        type: QueryTypes.SELECT,
      }
    );

    return res.status(200).send({
      Status: true,
      Message: "Success",
      Result: result,
    });
  } catch (e) {
    console.error("getDeviceList error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error fetching device/SIM list",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// Fetch active Dealer IDs (dlr_id) from DBCON (DB_CON & Encrypted_db_connections)
exports.getDealerList = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(
      { query: "", headers: { compcode: "DBCON", name: req.headers?.name || "scheduler" } },
      "DBCON"
    );

    if (!sequelize) {
      return res.status(500).send({
        Status: false,
        Message: "DBCON connection unavailable",
        Result: [],
      });
    }

    const r1 = await sequelize
      .query(
        `SELECT DISTINCT UPPER(LTRIM(RTRIM(dlr_id))) AS dlr_id
         FROM DB_CON
         WHERE export_type < 3 AND LTRIM(RTRIM(ISNULL(dlr_id, ''))) <> ''`,
        { type: QueryTypes.SELECT }
      )
      .catch(() => []);

    const r2 = await sequelize
      .query(
        `SELECT DISTINCT UPPER(LTRIM(RTRIM(dlr_id))) AS dlr_id
         FROM Encrypted_db_connections
         WHERE export_type < 3 AND LTRIM(RTRIM(ISNULL(dlr_id, ''))) <> ''`,
        { type: QueryTypes.SELECT }
      )
      .catch(() => []);

    const set = new Set();
    [...(r1 || []), ...(r2 || [])].forEach((row) => {
      if (row?.dlr_id) {
        set.add(String(row.dlr_id).trim().toUpperCase());
      }
    });

    const list = Array.from(set).sort((a, b) => a.localeCompare(b));

    return res.status(200).send({
      Status: true,
      Message: "Success",
      Result: list,
    });
  } catch (e) {
    console.error("getDealerList error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error fetching dealer list",
      Result: [],
    });
  } finally {
    if (sequelize) {
      try {
        await sequelize.close();
      } catch (closeErr) {
        /* ignore */
      }
    }
  }
};

// Fetch available (unassigned) GPS Devices (tran_type = 1) and SIMs (tran_type = 2)
exports.getAvailableDevicesAndSims = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const devices = await sequelize.query(
      `SELECT dm.UTD, dm.tran_type, dm.device_type, dm.sequence_no, dm.number
       FROM Device_Management dm
       WHERE dm.tran_type = 1
         AND NOT EXISTS (
           SELECT 1
           FROM Device_Allocation da
           WHERE da.device_seq_no = dm.sequence_no
             AND da.device_number = dm.number
         )
       ORDER BY dm.device_type ASC, dm.sequence_no ASC`,
      { type: QueryTypes.SELECT }
    );

    const sims = await sequelize.query(
      `SELECT dm.UTD, dm.tran_type, dm.sequence_no, dm.number
       FROM Device_Management dm
       WHERE dm.tran_type = 2
         AND NOT EXISTS (
           SELECT 1
           FROM Device_Allocation da
           WHERE da.sim_seq_no IS NOT NULL
             AND da.sim_number IS NOT NULL
             AND da.sim_seq_no = dm.sequence_no
             AND da.sim_number = dm.number
         )
       ORDER BY dm.sequence_no ASC`,
      { type: QueryTypes.SELECT }
    );

    return res.status(200).send({
      Status: true,
      Message: "Success",
      Devices: devices,
      Sims: sims,
    });
  } catch (e) {
    console.error("getAvailableDevicesAndSims error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error fetching available devices and SIMs",
      Devices: [],
      Sims: [],
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// Save Device Allocation (assign GPS Device + optional SIM to a Dealer)
exports.saveDeviceAllocation = async function (req, res) {
  let sequelize;
  let t;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const dlrId = emptyToNull(req.body.dlr_id);
    const deviceSeqNo = Number(req.body.device_seq_no);
    const deviceNumber = emptyToNull(req.body.device_number);

    const rawSimSeq = req.body.sim_seq_no;
    const hasSimSeq = rawSimSeq !== undefined && rawSimSeq !== null && String(rawSimSeq).trim() !== "";
    const simSeqNo = hasSimSeq ? Number(rawSimSeq) : null;
    const simNumber = emptyToNull(req.body.sim_number);

    const rawChargeType = emptyToNull(req.body.charge_type);
    const issueDate = emptyToNull(req.body.issue_date);
    const createdBy = emptyToNull(req.body.Created_By);

    if (!dlrId) {
      return res.status(400).send({
        Status: false,
        Message: "dlr_id is mandatory",
      });
    }

    if (!Number.isInteger(deviceSeqNo) || deviceSeqNo <= 0 || !deviceNumber) {
      return res.status(400).send({
        Status: false,
        Message: "Valid device_seq_no and device_number are mandatory",
      });
    }

    if ((hasSimSeq && !simNumber) || (!hasSimSeq && simNumber)) {
      return res.status(400).send({
        Status: false,
        Message: "Both sim_seq_no and sim_number are required when assigning a SIM",
      });
    }

    if (hasSimSeq && (!Number.isInteger(simSeqNo) || simSeqNo <= 0)) {
      return res.status(400).send({
        Status: false,
        Message: "sim_seq_no must be a valid positive integer",
      });
    }

    let chargeType = null;
    if (rawChargeType) {
      const upper = rawChargeType.toUpperCase();
      if (upper === "FOC" || upper === "FREE OF COST" || upper === "FREE OF COST (FOC)") {
        chargeType = "FOC";
      } else if (upper === "PAID") {
        chargeType = "Paid";
      }
    }

    if (!chargeType) {
      return res.status(400).send({
        Status: false,
        Message: "charge_type must be 'FOC' or 'Paid'",
      });
    }

    if (!issueDate || !/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) {
      return res.status(400).send({
        Status: false,
        Message: "Valid issue_date (YYYY-MM-DD) is mandatory",
      });
    }

    t = await sequelize.transaction();

    const deviceExists = await sequelize.query(
      `SELECT TOP 1 UTD
       FROM Device_Management
       WHERE tran_type = 1 AND sequence_no = :device_seq_no AND number = :device_number`,
      {
        replacements: {
          device_seq_no: deviceSeqNo,
          device_number: deviceNumber,
        },
        type: QueryTypes.SELECT,
        transaction: t,
      }
    );

    if (deviceExists.length === 0) {
      await t.rollback();
      return res.status(404).send({
        Status: false,
        Message: "Selected GPS Device not found in Device_Management",
      });
    }

    const deviceAllocated = await sequelize.query(
      `SELECT TOP 1 UTD, dlr_id
       FROM Device_Allocation WITH (UPDLOCK, HOLDLOCK)
       WHERE device_seq_no = :device_seq_no AND device_number = :device_number`,
      {
        replacements: {
          device_seq_no: deviceSeqNo,
          device_number: deviceNumber,
        },
        type: QueryTypes.SELECT,
        transaction: t,
      }
    );

    if (deviceAllocated.length > 0) {
      await t.rollback();
      return res.status(400).send({
        Status: false,
        Message: `GPS Device #${deviceSeqNo} (${deviceNumber}) is already allocated to dealer ${deviceAllocated[0].dlr_id}`,
      });
    }

    if (hasSimSeq && simNumber) {
      const simExists = await sequelize.query(
        `SELECT TOP 1 UTD
         FROM Device_Management
         WHERE tran_type = 2 AND sequence_no = :sim_seq_no AND number = :sim_number`,
        {
          replacements: {
            sim_seq_no: simSeqNo,
            sim_number: simNumber,
          },
          type: QueryTypes.SELECT,
          transaction: t,
        }
      );

      if (simExists.length === 0) {
        await t.rollback();
        return res.status(404).send({
          Status: false,
          Message: "Selected SIM not found in Device_Management",
        });
      }

      const simAllocated = await sequelize.query(
        `SELECT TOP 1 UTD, dlr_id
         FROM Device_Allocation WITH (UPDLOCK, HOLDLOCK)
         WHERE sim_seq_no = :sim_seq_no AND sim_number = :sim_number`,
        {
          replacements: {
            sim_seq_no: simSeqNo,
            sim_number: simNumber,
          },
          type: QueryTypes.SELECT,
          transaction: t,
        }
      );

      if (simAllocated.length > 0) {
        await t.rollback();
        return res.status(400).send({
          Status: false,
          Message: `SIM #${simSeqNo} (${simNumber}) is already allocated to dealer ${simAllocated[0].dlr_id}`,
        });
      }
    }

    const inserted = await sequelize.query(
      `INSERT INTO Device_Allocation
        (dlr_id, device_seq_no, device_number, sim_seq_no, sim_number, charge_type, issue_date, Created_By)
       OUTPUT INSERTED.UTD, INSERTED.dlr_id, INSERTED.device_seq_no, INSERTED.device_number,
              INSERTED.sim_seq_no, INSERTED.sim_number, INSERTED.charge_type, INSERTED.issue_date,
              INSERTED.Created_By, INSERTED.CREATED_AT
       VALUES
        (:dlr_id, :device_seq_no, :device_number, :sim_seq_no, :sim_number, :charge_type, :issue_date, :Created_By)`,
      {
        replacements: {
          dlr_id: dlrId.toUpperCase(),
          device_seq_no: deviceSeqNo,
          device_number: deviceNumber,
          sim_seq_no: simSeqNo,
          sim_number: simNumber,
          charge_type: chargeType,
          issue_date: issueDate,
          Created_By: createdBy,
        },
        type: QueryTypes.SELECT,
        transaction: t,
      }
    );

    await t.commit();
    return res.status(200).send({
      Status: true,
      Message: "Device Allocated Successfully",
      Result: inserted[0] || null,
    });
  } catch (e) {
    console.error("saveDeviceAllocation error:", e);
    if (t && !t.finished) await t.rollback();
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error saving device allocation",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// Fetch Device Allocations (optional dlr_id filter)
exports.getDeviceAllocations = async function (req, res) {
  let sequelize;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const dlrId = emptyToNull(req.query.dlr_id);
    const whereClause = dlrId ? "WHERE dlr_id = :dlr_id" : "";

    const result = await sequelize.query(
      `SELECT UTD,
              dlr_id,
              device_seq_no,
              device_number,
              sim_seq_no,
              sim_number,
              charge_type,
              CONVERT(varchar(10), issue_date, 23) AS issue_date,
              Created_By,
              CREATED_AT
       FROM Device_Allocation
       ${whereClause}
       ORDER BY UTD DESC`,
      {
        replacements: dlrId ? { dlr_id: dlrId.toUpperCase() } : {},
        type: QueryTypes.SELECT,
      }
    );

    return res.status(200).send({
      Status: true,
      Message: "Success",
      Result: result,
    });
  } catch (e) {
    console.error("getDeviceAllocations error:", e);
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error fetching device allocations",
      Result: [],
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};

// Update Device Allocation by UTD
exports.updateDeviceAllocation = async function (req, res) {
  let sequelize;
  let t;
  try {
    sequelize = await dbname(req, req.headers.compcode);

    const utd = Number(req.body.UTD);
    const dlrId = emptyToNull(req.body.dlr_id);
    const deviceSeqNo = Number(req.body.device_seq_no);
    const deviceNumber = emptyToNull(req.body.device_number);

    const rawSimSeq = req.body.sim_seq_no;
    const hasSimSeq = rawSimSeq !== undefined && rawSimSeq !== null && String(rawSimSeq).trim() !== "";
    const simSeqNo = hasSimSeq ? Number(rawSimSeq) : null;
    const simNumber = emptyToNull(req.body.sim_number);

    const rawChargeType = emptyToNull(req.body.charge_type);
    const issueDate = emptyToNull(req.body.issue_date);

    if (!Number.isInteger(utd) || utd <= 0) {
      return res.status(400).send({
        Status: false,
        Message: "Valid UTD is mandatory",
      });
    }

    if (!dlrId) {
      return res.status(400).send({
        Status: false,
        Message: "dlr_id is mandatory",
      });
    }

    if (!Number.isInteger(deviceSeqNo) || deviceSeqNo <= 0 || !deviceNumber) {
      return res.status(400).send({
        Status: false,
        Message: "Valid device_seq_no and device_number are mandatory",
      });
    }

    if ((hasSimSeq && !simNumber) || (!hasSimSeq && simNumber)) {
      return res.status(400).send({
        Status: false,
        Message: "Both sim_seq_no and sim_number are required when assigning a SIM",
      });
    }

    if (hasSimSeq && (!Number.isInteger(simSeqNo) || simSeqNo <= 0)) {
      return res.status(400).send({
        Status: false,
        Message: "sim_seq_no must be a valid positive integer",
      });
    }

    let chargeType = null;
    if (rawChargeType) {
      const upper = rawChargeType.toUpperCase();
      if (upper === "FOC" || upper === "FREE OF COST" || upper === "FREE OF COST (FOC)") {
        chargeType = "FOC";
      } else if (upper === "PAID") {
        chargeType = "Paid";
      }
    }

    if (!chargeType) {
      return res.status(400).send({
        Status: false,
        Message: "charge_type must be 'FOC' or 'Paid'",
      });
    }

    if (!issueDate || !/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) {
      return res.status(400).send({
        Status: false,
        Message: "Valid issue_date (YYYY-MM-DD) is mandatory",
      });
    }

    t = await sequelize.transaction();

    const currentRows = await sequelize.query(
      `SELECT TOP 1 UTD
       FROM Device_Allocation WITH (UPDLOCK, HOLDLOCK)
       WHERE UTD = :UTD`,
      {
        replacements: { UTD: utd },
        type: QueryTypes.SELECT,
        transaction: t,
      }
    );

    if (currentRows.length === 0) {
      await t.rollback();
      return res.status(404).send({
        Status: false,
        Message: "Device allocation record not found",
      });
    }

    const deviceExists = await sequelize.query(
      `SELECT TOP 1 UTD
       FROM Device_Management
       WHERE tran_type = 1 AND sequence_no = :device_seq_no AND number = :device_number`,
      {
        replacements: {
          device_seq_no: deviceSeqNo,
          device_number: deviceNumber,
        },
        type: QueryTypes.SELECT,
        transaction: t,
      }
    );

    if (deviceExists.length === 0) {
      await t.rollback();
      return res.status(404).send({
        Status: false,
        Message: "Selected GPS Device not found in Device_Management",
      });
    }

    const deviceAllocated = await sequelize.query(
      `SELECT TOP 1 UTD, dlr_id
       FROM Device_Allocation WITH (UPDLOCK, HOLDLOCK)
       WHERE device_seq_no = :device_seq_no AND device_number = :device_number AND UTD <> :UTD`,
      {
        replacements: {
          device_seq_no: deviceSeqNo,
          device_number: deviceNumber,
          UTD: utd,
        },
        type: QueryTypes.SELECT,
        transaction: t,
      }
    );

    if (deviceAllocated.length > 0) {
      await t.rollback();
      return res.status(400).send({
        Status: false,
        Message: `GPS Device #${deviceSeqNo} (${deviceNumber}) is already allocated to dealer ${deviceAllocated[0].dlr_id}`,
      });
    }

    if (hasSimSeq && simNumber) {
      const simExists = await sequelize.query(
        `SELECT TOP 1 UTD
         FROM Device_Management
         WHERE tran_type = 2 AND sequence_no = :sim_seq_no AND number = :sim_number`,
        {
          replacements: {
            sim_seq_no: simSeqNo,
            sim_number: simNumber,
          },
          type: QueryTypes.SELECT,
          transaction: t,
        }
      );

      if (simExists.length === 0) {
        await t.rollback();
        return res.status(404).send({
          Status: false,
          Message: "Selected SIM not found in Device_Management",
        });
      }

      const simAllocated = await sequelize.query(
        `SELECT TOP 1 UTD, dlr_id
         FROM Device_Allocation WITH (UPDLOCK, HOLDLOCK)
         WHERE sim_seq_no = :sim_seq_no AND sim_number = :sim_number AND UTD <> :UTD`,
        {
          replacements: {
            sim_seq_no: simSeqNo,
            sim_number: simNumber,
            UTD: utd,
          },
          type: QueryTypes.SELECT,
          transaction: t,
        }
      );

      if (simAllocated.length > 0) {
        await t.rollback();
        return res.status(400).send({
          Status: false,
          Message: `SIM #${simSeqNo} (${simNumber}) is already allocated to dealer ${simAllocated[0].dlr_id}`,
        });
      }
    }

    const updated = await sequelize.query(
      `UPDATE Device_Allocation
       SET dlr_id = :dlr_id,
           device_seq_no = :device_seq_no,
           device_number = :device_number,
           sim_seq_no = :sim_seq_no,
           sim_number = :sim_number,
           charge_type = :charge_type,
           issue_date = :issue_date
       OUTPUT INSERTED.UTD, INSERTED.dlr_id, INSERTED.device_seq_no, INSERTED.device_number,
              INSERTED.sim_seq_no, INSERTED.sim_number, INSERTED.charge_type,
              CONVERT(varchar(10), INSERTED.issue_date, 23) AS issue_date,
              INSERTED.Created_By, INSERTED.CREATED_AT
       WHERE UTD = :UTD`,
      {
        replacements: {
          UTD: utd,
          dlr_id: dlrId.toUpperCase(),
          device_seq_no: deviceSeqNo,
          device_number: deviceNumber,
          sim_seq_no: simSeqNo,
          sim_number: simNumber,
          charge_type: chargeType,
          issue_date: issueDate,
        },
        type: QueryTypes.SELECT,
        transaction: t,
      }
    );

    await t.commit();
    return res.status(200).send({
      Status: true,
      Message: "Device Allocation Updated Successfully",
      Result: updated[0] || null,
    });
  } catch (e) {
    console.error("updateDeviceAllocation error:", e);
    if (t && !t.finished) await t.rollback();
    return res.status(500).send({
      Status: false,
      Message: e.message || "Error updating device allocation",
    });
  } finally {
    if (sequelize) {
      await sequelize.close();
    }
  }
};




