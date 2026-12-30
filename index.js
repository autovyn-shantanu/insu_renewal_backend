const logRequests = require("./logRequests");
const swaggerUi = require("swagger-ui-express");
const { urlencoded } = require("body-parser");
const express = require("express");
const bodyParser = require("body-parser");
const path = require("path");
const filesystem = require("fs");
const Crmrouter = require('./api/Crm')
const interviewrouter = require('./api/interview')
const eemploye = require('./api/employee')
const hierarchyrouter = require('./api/TeamHierarchy')
const budgetrouter=require('./api/budget')
const docrouter=require('./api/DocManage')
const mobilerouter=require('./api/mobile')
const hrmsrouter=require("./api/hrmsreport")
const arsrouter=require('./api/ars')
const AdvDeductionrouter=require('./api/AdvDeduction')
const assetrouter=require('./api/Asset')
const dailytaskrouter=require('./api/dailytask')
const devicerouter=require('./api/deviceManagement')
const purchaserouter=require('./api/Purchase')
const vendorrouter=require('./api/vendor')
const tvicmrouter=require('./api/Tvicm')
// const { startMetaCapiRetryCron } = require("./routes/metaCapiCron");
// startMetaCapiRetryCron();
// const { startMetaFollowupReminderCron } = require("./routes/metaFollowupReminderCron");
// startMetaFollowupReminderCron();


  

const { authenticateUser } = require("./middleware/auth");
const cors = require("cors");

const user = require("./api/users");
const indexApi = require("./api/indexApi");
const branch = require("./api/branch");
const demoCarAppointment = require("./api/demoCarAppointment");
const demoCarSchedular = require("./api/DemoCarAppointmentsSchedularApi")
const templaterouter = require("./api/template")
const schedulerroutes = require("./api/Schedulerroutes")
const metarouter=require("./api/metaWebhookapi")

const errorLogger = require("./errorLogger");


const { apiModules } = require("./utils/apiModules");
const { PORT } = require("./config/envConfig");
const basicAuth = require("express-basic-auth");

const port = PORT;
const app = express();
require("dotenv").config();
const cookieParser = require("cookie-parser");

const { startInsuranceFollowupCron } = require("./routes/insuranceFollowup.cron");
startInsuranceFollowupCron();

// const { startRosterSchedulerCron } = require("./routes/rosterschudler");
// startRosterSchedulerCron();

app.use(cors({ origin: true }));
app.use(cookieParser())

app.use( 
  bodyParser.json({
    limit: "100mb",
    verify: (req, res, buf) => {
      if (req.originalUrl && req.originalUrl.startsWith("/meta/webhook")) {
        req.rawBody = buf.toString("utf8");
      }
    },
  })
);
app.use(bodyParser.urlencoded({ limit: "100mb", extended: true })); // Adjust the limit as needed
app.use(express.urlencoded({ extended: false }));
app.use(logRequests);

app.use((req, res, next) => {
  const originalJson = res.json;

  res.json = function (data) {
    try {
      if (!res.locals.errorLogged) {

        if (data && (data.success == false || data.error || data.Status == false || data.status == false)) {
          res.locals.errorLogged = true;
          // const err = new Error(data.error || data.message || data.Message || "Unknown error");
          let err;

          if (data.err || data.error) {
            // 🔥 USE ORIGINAL ERROR OBJECT
            err = data.err || data.error;
          } else {
            err = new Error(data.error || data.message || data.Message || "Unknown error");
          }
          // ✅ ONLY LOG — NO RESPONSE
          errorLogger(err, req);
        }
      }
    } catch (e) {
      console.error("Logging wrapper failed:", e);
    }

    return originalJson.call(this, data);
  };

  next();
});


apiModules.forEach((module) => {
  const filePath = path.join(__dirname, `swagger/${module}.json`);
  try {
    if (filesystem.existsSync(filePath)) {
      app.use(
        `/backend/api-docs/${module}`, // ✅ Ensure `/backend` is part of the route
        basicAuth({
          users: { admin: "vyn@#$4748" },
          challenge: true,
          unauthorizedResponse: "Unauthorized Access",
        }),
        swaggerUi.serve,
        (req, res, next) => {
          const swaggerDocument = require(filePath);
          swaggerUi.setup(swaggerDocument, {
            swaggerOptions: {
              url: `/backend/api-docs/${module}`, // ✅ Forces Swagger to keep the correct path
              validatorUrl: null, // Optional: Remove validator errors
            },
          })(req, res, next);
        }
      );
    }
  } catch (error) {
    console.log(error);
  }
});

// Your other API routes
app.use((req, res, next) => {
  authenticateUser(req, res, next);
});

//APies
app.use("/", indexApi);
app.use("/branch", branch);
app.use("/users", user);
app.use("/demo-car-appointment", demoCarAppointment);
app.use("/check-schedular", demoCarSchedular)
app.use('/Crm', Crmrouter)
app.use('/interview', interviewrouter)
app.use("/test-cron", require("./api/cronRunNow"));
app.use("/template", templaterouter)
app.use("/employee", eemploye)
app.use('/TeamHierarchy',hierarchyrouter)
app.use('/budget',budgetrouter)
app.use('/scheduler',schedulerroutes)
app.use('/DocManage',docrouter)
app.use('/mobile',mobilerouter)
app.use('/hrmsreport',hrmsrouter)
app.use('/meta',metarouter)
app.use('/ars',arsrouter)
app.use('/AdvDeduction',AdvDeductionrouter)
app.use('/Asset',assetrouter)
app.use('/dailytask',dailytaskrouter)
app.use('/device',devicerouter)
app.use('/purchase',purchaserouter)
app.use('/vendor',vendorrouter)
app.use('/Tvicm',tvicmrouter)


app.all("*", async (req, res) => {
  res.status(401).send({
    Status: false,
    Message: "Invalid Request",
  });
});
app.use((err, req, res, next) => {
  console.error("🔥 Global Error:", err);
  // ✅ Log error
  errorLogger(err, req);

  // ✅ Prevent crash if already sent
  if (res.headersSent) {
    return next(err);
  }
  // ✅ Send response ONLY ONCE
  res.status(err.status || 500).json({
    success: false,
    message: err.message || "Internal Server Error",
    // optional (for debugging only)
    error: err.original || err.parent || err,
  });
});
// On local/dev startup: scan config-*.json bundles and merge into config.json
if (process.env.NODE_ENV !== 'production') {
  require('./utils/mergeConfigs').mergeAllBundles();
}
app.listen(port, '0.0.0.0', function (err) {
  if (err) {
    console.log("ERROR!", err);
    return;
  }
  console.log(`server started on port ${port}`);
});
