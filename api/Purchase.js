const express = require('express')
const Purchase = require('../routes/Purchase')
const router = express.Router()
const multer = require("multer");
const upload1 = multer({
  storage: multer.memoryStorage(),
  limits: {
    fieldSize: 100 * 1024 * 1024, // 100 MB in bytes
  },
}).any();

router.post('/savePRequest', Purchase.savePRequest)
router.post('/FillTabledataforAssetRequest', Purchase.FillTabledataforAssetRequest)
router.post('/AssetRequestPoNumber', Purchase.AssetRequestPoNumber)
router.post('/uploadedImage', upload1, Purchase.uploadedImage)
router.post('/PurchaseEntryAsset', Purchase.PurchaseEntryAsset)
router.post('/paymentmode', Purchase.paymentmode)
router.post('/FindItems', Purchase.FindItems)
router.post('/PurchaseRequestApprovalView', Purchase.PurchaseRequestApprovalView)
router.post('/getPurchaseRequestView', Purchase.getPurchaseRequestView)
router.post('/getPurchaseRequestAuditTrail', Purchase.getPurchaseRequestAuditTrail)
router.post('/updatePurchaseRequestApproval', Purchase.updatePurchaseRequestApproval)
router.post('/savePurchaseOrder', Purchase.savePurchaseOrder)
// approvematrix page api 
router.post('/GetPOApprovalMatrix', Purchase.GetPOApprovalMatrix)
router.post('/SavePOApprovalMatrix', Purchase.SavePOApprovalMatrix)
router.post("/getVendorList", Purchase.getVendorList);
router.post("/ViewProductforPurchaseByCat", Purchase.ViewProductforPurchaseByCat);
router.post("/getPurchaseOrderView", Purchase.getPurchaseOrderView);
router.post("/PurchaseOrderApprovalView", Purchase.PurchaseOrderApprovalView);
router.post("/PurchaseOrderApprovalUpdate", Purchase.PurchaseOrderApprovalUpdate);
router.post("/getPurchaseRequestViewInGrn", Purchase.getPurchaseRequestViewInGrn);
router.post("/saveGRN", Purchase.saveGRN);
router.post("/getGRNHistory", Purchase.getGRNHistory);
router.post("/getBackOrderView", Purchase.getBackOrderView);
router.post("/getVendorListByCat", Purchase.getVendorListByCat);
router.post("/getPurchaseStockView", Purchase.getPurchaseStockView);
router.post("/saveConsumption", Purchase.saveConsumption);
router.post("/getItemPriceDetails", Purchase.getItemPriceDetails);
router.post("/ViewProductForTransfer", Purchase.ViewProductForTransfer);
router.post(
  "/SaveBranchTransfer",
  Purchase.SaveBranchTransfer
);

router.post(
  "/ViewBranchTransfer",
  Purchase.ViewBranchTransfer
);

router.post("/getAssetProductOptions", Purchase.getAssetProductOptions);
router.post("/getConsumptionView", Purchase.getConsumptionView);
router.post("/getPurchaseDashboard", Purchase.getPurchaseDashboard);
router.post("/getsubcategoryandUOM", Purchase.getsubcategoryandUOM);
router.post("/SetProductforPurchase", Purchase.SetProductforPurchase);
router.post("/AddProductItems", Purchase.AddProductItems);
router.post("/UpdateProductItems", Purchase.UpdateProductItems);
router.post("/EmployeeData", Purchase.EmployeeData);
router.post("/getVendorRateContract", Purchase.getVendorRateContract);
router.post("/getVendorReorderList", Purchase.getVendorReorderList);
router.post("/getsubcategoryandUOM", Purchase.getsubcategoryandUOM);
router.post("/ViewProductforPurchase", Purchase.ViewProductforPurchase);
router.post("/payout", Purchase.payout);
router.post("/getItemRateContractDetails", Purchase.getItemRateContractDetails);
router.post("/getSuggestedOrders", Purchase.getSuggestedOrders);
router.post("/updatePurchaseOrder", Purchase.updatePurchaseOrder);
router.post("/submitDraftPO", Purchase.submitDraftPO);
router.post("/UpdateEmployeeAssetIssue",Purchase.UpdateEmployeeAssetIssue);
router.post("/Updatecategory", Purchase.Updatecategory);
router.post("/AllAssetCategoryView", Purchase.AllAssetCategoryView);
router.post("/DepartmentData", Purchase.DepartmentData);
router.post("/", Purchase.inserData);
router.post("/Subcategory", Purchase.Subcategory);
router.post("/Updatesubcategory", Purchase.Updatesubcategory);
router.post("/AllAssetSubCategoryView", Purchase.AllAssetSubCategoryView);
router.post("/AddPurchaseMonth", Purchase.AddPurchaseMonth);
router.post("/ViewPurchaseMonth", Purchase.ViewPurchaseMonth);
router.post("/PurchaseEntryAsset", Purchase.PurchaseEntryAsset);











module.exports = router