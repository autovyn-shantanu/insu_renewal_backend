const express = require("express");
const router = express.Router();
const vendor = require("../routes/vendor");
const multer = require("multer");
const upload1 = multer({
  storage: multer.memoryStorage(),
  limits: {
    fieldSize: 100 * 1024 * 1024, // 100 MB in bytes
  },
}).any();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fieldSize: 100 * 1024 * 1024, // 100 MB in bytes
  },
}).fields([
  { name: "VendorDocument", maxCount: 1 },
]);
const excelUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fieldSize: 100 * 1024 * 1024, // 100 MB in bytes
  },
}).fields([{ name: "excel", maxCount: 1 }]);

router.post("/getVendorList", vendor.getVendorList);
router.post("/getVendorMasters", vendor.getVendorMasters);
// add vendor (3 options)
router.post("/createVendorLink", vendor.createVendorLink);
router.post("/resendVendorLink", vendor.resendVendorLink);
router.post("/createVendorManual", vendor.createVendorManual);
router.post("/createLocalSupplier", vendor.createLocalSupplier);
// detail / save / verify / documents
router.post("/getVendorById", vendor.getVendorById);
router.post("/saveVendorSections", vendor.saveVendorSections);
router.post("/verifyGst", vendor.verifyGst);
router.post("/verifyBank", vendor.verifyBank);
router.post("/uploadVendorDoc", upload1,vendor.uploadVendorDoc);
router.post("/deleteVendorDoc", vendor.deleteVendorDoc);
// approval
router.post("/submitVendor", vendor.submitVendor);
router.post("/actOnVendor", vendor.actOnVendor);
router.post("/setVendorActive", vendor.setVendorActive);
// approver grid (approval matrix)
router.post("/getVendorMatrix", vendor.getVendorMatrix);
router.post("/saveVendorMatrix", vendor.saveVendorMatrix);
router.post("/deleteVendorMatrix", vendor.deleteVendorMatrix);

/* ---------- PUBLIC (vendor, no login) ---------- */
router.get("/VendorRegistrationForm", vendor.VendorRegistrationForm);   // the link the vendor opens
router.post("/vendorPublicSave", vendor.vendorPublicSave);
router.post("/vendorPublicUpload",upload1, vendor.vendorPublicUpload);
router.post("/vendorPublicDeleteDoc", vendor.vendorPublicDeleteDoc);
router.post("/saveVendorReorder", vendor.saveVendorReorder);
router.post("/deleteVendorReorder", vendor.deleteVendorReorder);

module.exports = router;
