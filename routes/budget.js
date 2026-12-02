const { Sequelize, DataTypes, literal } = require("sequelize");
const { dbname } = require("../utils/dbconfig");
const Joi = require("joi");
const { _Budget, BudgetSchema } = require("../models/Budget");


exports.master = async function (req, res) {
    const sequelize = await dbname(req, req.headers.compcode);
    try {
        const Locations = await sequelize.query(`SELECT Godw_Code as value, Godw_Name as label from Godown_Mst where Export_type < 3`);
        res.status(200)
            .send({ success: true, data: Locations[0] });
    }
    catch (e) {
        console.log(e);
    }
    finally {
        await sequelize.close();
    }
}

exports.type = async function (req, res) {
    const sequelize = await dbname(req, req.headers.compcode);
    try {
        const CATEGORY = req.body.CATEGORY;
        let TYPE = ``;
        if (CATEGORY == 1) {
            TYPE = `SELECT Misc_Name AS label, Misc_Code as value from Misc_Mst WHERE Misc_Type = 68 AND Export_Type < 3`;
        }
        else if (CATEGORY == 2) {
            TYPE = `SELECT DISTINCT(EMPLOYEEDESIGNATION) AS value, EMPLOYEEDESIGNATION AS label FROM EMPLOYEEMASTER WHERE EMPLOYEEDESIGNATION is NOT NULL AND EMPLOYEEDESIGNATIOn <> ''`;
        }
        const a = await sequelize.query(TYPE);
        res.status(200)
            .send({ success: true, data: a[0] });
    }
    catch (e) {
        console.log(e);
    }
    finally {
        await sequelize.close();
    }
}

exports.finOpenings = async function (req, res) {
    const sequelize = await dbname(req, req.headers.compcode);
    const flag = req.body?.flag;
    try {
        let filteredData, filteredData1, filteredData2, filteredData3;

        if (flag == 1) {
            const a = await sequelize.query(`SELECT
(SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION) AS DEPARTMENT,
(SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION) AS department,
(SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION) AS name,
ISNULL((SELECT SUM(salary) FROM Manpower_Budget WHERE Budget_Type = '2' AND name = (SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION)), 0) AS Total_Units,
ISNULL((SELECT SUM(salary) FROM Manpower_Budget WHERE Budget_Type = '2' AND name = (SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION)), 0) AS budgeted,
ISNULL((SELECT COUNT(1) FROM EMPLOYEEMASTER WHERE DIVISION = E.DIVISION AND Export_Type < 3), 0) AS Department_Count,
ISNULL((SELECT COUNT(1) FROM EMPLOYEEMASTER WHERE DIVISION = E.DIVISION AND Export_Type < 3), 0) AS department_count,
ISNULL((SELECT COUNT(1) FROM EMPLOYEEMASTER WHERE DIVISION = E.DIVISION AND Export_Type < 3), 0) AS count,
ISNULL((SELECT COUNT(1) FROM EMPLOYEEMASTER WHERE DIVISION = E.DIVISION AND Export_Type < 3), 0) AS filled,
CASE 
    WHEN ISNULL(nj.Open_Count, 0) > 0 THEN nj.Open_Count
    WHEN ISNULL((SELECT SUM(salary) FROM Manpower_Budget WHERE Budget_Type = '2' AND name = (SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION)), 0) > ISNULL((SELECT COUNT(1) FROM EMPLOYEEMASTER WHERE DIVISION = E.DIVISION AND Export_Type < 3), 0)
    THEN ISNULL((SELECT SUM(salary) FROM Manpower_Budget WHERE Budget_Type = '2' AND name = (SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION)), 0) - ISNULL((SELECT COUNT(1) FROM EMPLOYEEMASTER WHERE DIVISION = E.DIVISION AND Export_Type < 3), 0)
    ELSE 0 
END AS Openings,
CASE 
    WHEN ISNULL(nj.Open_Count, 0) > 0 THEN nj.Open_Count
    WHEN ISNULL((SELECT SUM(salary) FROM Manpower_Budget WHERE Budget_Type = '2' AND name = (SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION)), 0) > ISNULL((SELECT COUNT(1) FROM EMPLOYEEMASTER WHERE DIVISION = E.DIVISION AND Export_Type < 3), 0)
    THEN ISNULL((SELECT SUM(salary) FROM Manpower_Budget WHERE Budget_Type = '2' AND name = (SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION)), 0) - ISNULL((SELECT COUNT(1) FROM EMPLOYEEMASTER WHERE DIVISION = E.DIVISION AND Export_Type < 3), 0)
    ELSE 0 
END AS shortfall,
CASE 
    WHEN ISNULL((SELECT SUM(salary) FROM Manpower_Budget WHERE Budget_Type = '2' AND name = (SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION)), 0) > 0 AND ISNULL((SELECT COUNT(1) FROM EMPLOYEEMASTER WHERE DIVISION = E.DIVISION AND Export_Type < 3), 0) > ISNULL((SELECT SUM(salary) FROM Manpower_Budget WHERE Budget_Type = '2' AND name = (SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION)), 0)
    THEN ISNULL((SELECT COUNT(1) FROM EMPLOYEEMASTER WHERE DIVISION = E.DIVISION AND Export_Type < 3), 0) - ISNULL((SELECT SUM(salary) FROM Manpower_Budget WHERE Budget_Type = '2' AND name = (SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION)), 0)
    ELSE 0 
END AS excess,
CASE 
    WHEN ISNULL((SELECT SUM(salary) FROM Manpower_Budget WHERE Budget_Type = '2' AND name = (SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION)), 0) > 0 AND ISNULL((SELECT COUNT(1) FROM EMPLOYEEMASTER WHERE DIVISION = E.DIVISION AND Export_Type < 3), 0) > ISNULL((SELECT SUM(salary) FROM Manpower_Budget WHERE Budget_Type = '2' AND name = (SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION)), 0)
    THEN ISNULL((SELECT COUNT(1) FROM EMPLOYEEMASTER WHERE DIVISION = E.DIVISION AND Export_Type < 3), 0) - ISNULL((SELECT SUM(salary) FROM Manpower_Budget WHERE Budget_Type = '2' AND name = (SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION)), 0)
    ELSE 0 
END AS excess_count,
CASE 
    WHEN ISNULL((SELECT SUM(salary) FROM Manpower_Budget WHERE Budget_Type = '2' AND name = (SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION)), 0) > 0 AND ISNULL((SELECT COUNT(1) FROM EMPLOYEEMASTER WHERE DIVISION = E.DIVISION AND Export_Type < 3), 0) > ISNULL((SELECT SUM(salary) FROM Manpower_Budget WHERE Budget_Type = '2' AND name = (SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION)), 0)
    THEN ISNULL((SELECT COUNT(1) FROM EMPLOYEEMASTER WHERE DIVISION = E.DIVISION AND Export_Type < 3), 0) - ISNULL((SELECT SUM(salary) FROM Manpower_Budget WHERE Budget_Type = '2' AND name = (SELECT TOP 1 Misc_Name FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION)), 0)
    ELSE 0 
END AS excessCount
FROM
(
    SELECT DISTINCT DIVISION FROM EMPLOYEEMASTER WHERE DIVISION IS NOT NULL AND DIVISION <> ''
    UNION
    SELECT DISTINCT Misc_Code AS DIVISION FROM Misc_Mst WHERE Misc_Type = 68 AND Misc_Name IN (SELECT DISTINCT name FROM Manpower_Budget WHERE Budget_Type = '2' AND name IS NOT NULL AND name <> '')
) AS E
LEFT JOIN (
    SELECT em.DIVISION, COUNT(1) AS Open_Count
    FROM NEW_JOINING nj
    JOIN (
        SELECT DISTINCT EMPLOYEEDESIGNATION, DIVISION
        FROM EMPLOYEEMASTER
        WHERE DIVISION IS NOT NULL AND DIVISION <> ''
    ) em ON em.EMPLOYEEDESIGNATION = nj.DESIGNATION
    GROUP BY em.DIVISION
) nj ON nj.DIVISION = E.DIVISION;`);

            filteredData = a[0].filter(entry => entry.DEPARTMENT && (entry.Total_Units > 0 || entry.Department_Count > 0 || entry.Openings > 0));
            filteredData2 = a[0].filter(entry => entry.DEPARTMENT && entry.Total_Units < entry.Department_Count);

            const b = await sequelize.query(`
SELECT
E.EMPLOYEEDESIGNATION,
E.EMPLOYEEDESIGNATION AS designation,
E.EMPLOYEEDESIGNATION AS name,
CASE 
    WHEN ISNULL(b.Total_Units, 0) > 0 THEN b.Total_Units
    ELSE (ISNULL(em.Filled_Count, 0) + ISNULL(nj.Open_Count, 0))
END AS Total_Units,
CASE 
    WHEN ISNULL(b.Total_Units, 0) > 0 THEN b.Total_Units
    ELSE (ISNULL(em.Filled_Count, 0) + ISNULL(nj.Open_Count, 0))
END AS budgeted,
ISNULL(em.Filled_Count, 0) AS Designation_Count,
ISNULL(em.Filled_Count, 0) AS designation_count,
ISNULL(em.Filled_Count, 0) AS DesignationCount,
ISNULL(em.Filled_Count, 0) AS DESIGNATION_COUNT,
ISNULL(em.Filled_Count, 0) AS Department_Count,
ISNULL(em.Filled_Count, 0) AS count,
ISNULL(em.Filled_Count, 0) AS filled,
CASE 
    WHEN ISNULL(nj.Open_Count, 0) > 0 THEN nj.Open_Count
    WHEN ISNULL(b.Total_Units, 0) > ISNULL(em.Filled_Count, 0) THEN (ISNULL(b.Total_Units, 0) - ISNULL(em.Filled_Count, 0))
    ELSE 0 
END AS Openings,
CASE 
    WHEN ISNULL(nj.Open_Count, 0) > 0 THEN nj.Open_Count
    WHEN ISNULL(b.Total_Units, 0) > ISNULL(em.Filled_Count, 0) THEN (ISNULL(b.Total_Units, 0) - ISNULL(em.Filled_Count, 0))
    ELSE 0 
END AS shortfall,
CASE 
    WHEN ISNULL(b.Total_Units, 0) > 0 AND ISNULL(em.Filled_Count, 0) > ISNULL(b.Total_Units, 0) 
    THEN ISNULL(em.Filled_Count, 0) - ISNULL(b.Total_Units, 0)
    ELSE 0 
END AS excess,
CASE 
    WHEN ISNULL(b.Total_Units, 0) > 0 AND ISNULL(em.Filled_Count, 0) > ISNULL(b.Total_Units, 0) 
    THEN ISNULL(em.Filled_Count, 0) - ISNULL(b.Total_Units, 0)
    ELSE 0 
END AS excess_count,
CASE 
    WHEN ISNULL(b.Total_Units, 0) > 0 AND ISNULL(em.Filled_Count, 0) > ISNULL(b.Total_Units, 0) 
    THEN ISNULL(em.Filled_Count, 0) - ISNULL(b.Total_Units, 0)
    ELSE 0 
END AS excessCount
FROM
(
    SELECT DISTINCT EMPLOYEEDESIGNATION FROM EMPLOYEEMASTER WHERE EMPLOYEEDESIGNATION IS NOT NULL AND EMPLOYEEDESIGNATION <> ''
    UNION
    SELECT DISTINCT TYPE AS EMPLOYEEDESIGNATION FROM BUDGET WHERE CATEGORY = 'designation' AND TYPE IS NOT NULL AND TYPE <> ''
    UNION
    SELECT DISTINCT DESIGNATION AS EMPLOYEEDESIGNATION FROM NEW_JOINING WHERE DESIGNATION IS NOT NULL AND DESIGNATION <> ''
) AS E
LEFT JOIN (
    SELECT TYPE, SUM(UNIT) AS Total_Units 
    FROM BUDGET 
    WHERE CATEGORY = 'designation' 
    GROUP BY TYPE
) b ON b.TYPE = E.EMPLOYEEDESIGNATION
LEFT JOIN (
    SELECT EMPLOYEEDESIGNATION, COUNT(1) AS Filled_Count 
    FROM EMPLOYEEMASTER 
    WHERE Export_Type < 3 
    GROUP BY EMPLOYEEDESIGNATION
) em ON em.EMPLOYEEDESIGNATION = E.EMPLOYEEDESIGNATION
LEFT JOIN (
    SELECT DESIGNATION, COUNT(1) AS Open_Count 
    FROM NEW_JOINING 
    WHERE DESIGNATION IS NOT NULL AND DESIGNATION <> ''
    GROUP BY DESIGNATION
) nj ON nj.DESIGNATION = E.EMPLOYEEDESIGNATION;`);

            filteredData1 = b[0].filter(entry => entry.EMPLOYEEDESIGNATION && (entry.Total_Units > 0 || entry.Department_Count > 0 || entry.Openings > 0));
            filteredData3 = b[0].filter(entry => entry.EMPLOYEEDESIGNATION && (entry.Total_Units < entry.Department_Count || entry.Total_Units < (entry.Designation_Count || 0)));
        } else {
            const a = await sequelize.query(`SELECT
(SELECT TOP 1 Misc_Name FROm Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = E.DIVISION) AS DEPARTMENT,
((SELECT SUM(UNIT) AS Total_Units
FROM BUDGET
WHERE TYPE = E.DIVISION AND LOC_CODE = Loc_Code) ) - ((SELECT COUNT(1) AS Department_Count
FROM EMPLOYEEMASTER
WHERE DIVISION = E.DIVISION AND LOC_CODE = Loc_Code)) AS Openings
FROM
(SELECT DISTINCT DIVISION FROM EMPLOYEEMASTER) AS E;`);
            filteredData = a[0].filter(entry => entry.Openings !== null && entry.DIVISION !== null && entry.Openings > 0);
            filteredData2 = a[0].filter(entry => entry.Openings !== null && entry.DIVISION !== null && entry.Openings < 0);

            const b = await sequelize.query(`
SELECT
EMPLOYEEDESIGNATION,
((SELECT SUM(UNIT) AS Total_Units
FROM BUDGET
WHERE TYPE = E.EMPLOYEEDESIGNATION AND LOC_CODE = Loc_Code) ) - ((SELECT COUNT(1) AS Department_Count
FROM EMPLOYEEMASTER
WHERE EMPLOYEEDESIGNATION = E.EMPLOYEEDESIGNATION AND LOC_CODE = Loc_Code)) AS Openings
FROM
(SELECT DISTINCT EMPLOYEEDESIGNATION FROM EMPLOYEEMASTER WHERE EMPLOYEEDESIGNATION is NOT NULL AND EMPLOYEEDESIGNATION <> '') AS E;`);
            filteredData1 = b[0].filter(entry => entry.Openings !== null && entry.EMPLOYEEDESIGNATION !== null && entry.Openings > 0);
            filteredData3 = b[0].filter(entry => entry.Openings !== null && entry.EMPLOYEEDESIGNATION !== null && entry.Openings < 0);
        }
        const c = await sequelize.query(`select EMPCODE, (isnull(Title,'' ) + ' ' + EmpFirstName + ' ' + EmpLastName) AS name, CONVERT(VARCHAR, CURRENTJOINDATE, 103) AS Date from EMPLOYEEMASTER where Export_Type = 1 AND MONTH(CURRENTJOINDATE) = MONTH(GETDATE()) AND YEAR(CURRENTJOINDATE) = YEAR(GETDATE())`);
        const d = await sequelize.query(`select EMPCODE, (isnull(Title,'' ) + ' ' + EmpFirstName + ' ' + EmpLastName) AS name, CONVERT(VARCHAR, LASTWOR_DATE, 103) AS Date from EMPLOYEEMASTER where Export_Type = 1 AND MONTH(LASTWOR_DATE) = MONTH(GETDATE()) AND YEAR(LASTWOR_DATE) = YEAR(GETDATE())`);
        const e = await sequelize.query(`select EMPCODE, (isnull(Title,'' ) + ' ' + EmpFirstName + ' ' + EmpLastName) AS name from EMPLOYEEMASTER where Export_Type = 1 AND MONTH(LASTWOR_DATE) < 4 OR LASTWOR_DATE is NULL`);
        const newJoin = c[0].length;
        const leaveEmp = d[0].length;
        const ttlEmp = e[0].length;
        const grossemp = ttlEmp - leaveEmp - newJoin;
        const f = await sequelize.query(`SELECT 
(SELECT TOP 1 Misc_Name from Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = Salary.Division AND Export_Type < 3) AS SalaryDivision,
ISNULL(Budget.Total_Gross_Salary, 0) AS ApprovedBudget,
ISNULL(Salary.Total_Gross_Salary, 0) AS ActualSalaryCost,
ISNULL(Salary.Total_Gross_Salary, 0) - ISNULL(Budget.Total_Gross_Salary, 0) AS Salary_Budget_Difference
FROM
(
    SELECT EMPLOYEEMASTER.Division, SUM(SALARYSTRUCTURE.Gross_Salary) AS Total_Gross_Salary
    FROM EMPLOYEEMASTER
    JOIN SALARYSTRUCTURE ON EMPLOYEEMASTER.EMPCODE = SALARYSTRUCTURE.Emp_Code
    WHERE EMPLOYEEMASTER.Export_Type < 3
    GROUP BY EMPLOYEEMASTER.Division
) AS Salary
LEFT JOIN
(
    SELECT value AS Division, SUM(salary) AS Total_Gross_Salary 
    FROM Manpower_Budget
    WHERE Budget_Type = '2'
    GROUP BY value
) AS Budget
ON Salary.Division = Budget.Division;`);
        const filteredData5 = f[0].filter(entry => entry.Salary_Budget_Difference !== null && entry.SalaryDivision !== null && entry.Salary_Budget_Difference > 0);
        const filteredData6 = f[0].filter(entry => entry.Salary_Budget_Difference !== null && entry.SalaryDivision !== null && entry.Salary_Budget_Difference < 0);
        const g = await sequelize.query(`SELECT Salary.EMPLOYEEDESIGNATION, Salary.Total_Gross_Salary - Budget.Total_Gross_Salary AS Salary_Budget_Difference
FROM
(SELECT EMPLOYEEMASTER.EMPLOYEEDESIGNATION, SUM(SALARYSTRUCTURE.Gross_Salary) AS Total_Gross_Salary
FROM EMPLOYEEMASTER
JOIN SALARYSTRUCTURE ON EMPLOYEEMASTER.EMPCODE = SALARYSTRUCTURE.Emp_Code
GROUP BY EMPLOYEEMASTER.EMPLOYEEDESIGNATION) AS Salary
JOIN
(SELECT TYPE AS EMPLOYEEDESIGNATION, SUM(VALUE) AS Total_Gross_Salary FROM BUDGET
WHERE CATEGORY = 'designation'
GROUP BY TYPE) AS Budget
ON
Salary.EMPLOYEEDESIGNATION = Budget.EMPLOYEEDESIGNATION;`);
        const filteredData7 = g[0].filter(entry => entry.Salary_Budget_Difference !== null && entry.EMPLOYEEDESIGNATION !== null && entry.Salary_Budget_Difference > 0);
        const filteredData8 = g[0].filter(entry => entry.Salary_Budget_Difference !== null && entry.EMPLOYEEDESIGNATION !== null && entry.Salary_Budget_Difference < 0);
        const manpowerBudgetTotal = filteredData.reduce((sum, item) => sum + (Number(item.Total_Units) || 0), 0);
        res.status(200).send({
            success: true, data: filteredData,
            data1: filteredData1, data2: filteredData2,
            data3: newJoin, data4: leaveEmp, data5: manpowerBudgetTotal,
            data6: filteredData3, data7: filteredData5,
            data8: filteredData6, data9: filteredData7, data10: filteredData8,
            data11: grossemp, data12: c[0], data13: d[0]
        });
    }
    catch (e) {
        console.log(e);
    }
    finally {
        await sequelize.close();
    }
}

exports.BudgetView = async function (req, res) {
    const sequelize = await dbname(req, req.headers.compcode);
    try {
        const a = await sequelize.query(`SELECT Utd,TYPE,CATEGORY,
CASE
WHEN CATEGORY = 'department' THEN (SELECT Misc_Name from Misc_Mst WHERE Misc_Type = 68 AND Misc_Code = TYPE AND Export_Type < 3)
WHEN CATEGORY = 'designation' THEN TYPE
END AS TYPE_label,
(SELECT TOP 1 Godw_Name from GODOWN_MST WHERE Godw_Code = LOC_CODE) AS LOC_CODE_label,
LOC_CODE,UNIT,VALUE from BUDGET`);
        res.status(200).send({ success: true, data: a[0] });
    }
    catch (e) {
        console.log(e);
    }
    finally {
        await sequelize.close();
    }
}

exports.insertData = async function (req, res) {
    const sequelize = await dbname(req, req.headers.compcode);
    try {
        const BodyData = req.body;
        const { error, value: BudgetData } = BudgetSchema.validate(BodyData, {
            abortEarly: false,
            stripUnknown: true,
        });
        const Created_by = BudgetData.Created_by;
        if (!error) {
            const errorMessage = error.details.map((err) => err.message).join(", ");
            return res.status(400).send({ success: false, message: errorMessage });
        } else {
            const t = await sequelize.transaction();
            console.log(BodyData)
            const budgetmaster = _Budget(sequelize, DataTypes);
            try {
                await budgetmaster.bulkCreate(
                    BodyData.map((items) => ({ ...items })),
                    { transaction: t }
                );
                await t.commit();
                res.status(200).send({ success: true, Message: "Data saved" });
            } catch (error) {
                res.status(200).send({
                    success: false,
                    message: "An error occurred while creating Budget Data.",
                    error,
                });
                await t.rollback();
            }
        }
    }
    catch (e) {
        console.log(e);
    }
    finally {
        await sequelize.close();
    }
}

exports.UpdateData = async function (req, res) {
    const BodyData = req.body;
    console.log(BodyData)
    const { error, value: BudgetData } = BudgetSchema.validate(BodyData, {
        abortEarly: false,
        stripUnknown: true,
    });
    const Created_by = BudgetData.Created_by;
    if (error) {
        const errorMessage = error.details.map(err => err.message).join(', ');
        console.log(errorMessage)
        return res.status(400).send({ success: false, message: errorMessage });
    } else {
        const sequelize = await dbname(req, req.headers.compcode);
        const t = await sequelize.transaction();
        console.log(BodyData)
        const budgetmaster = _Budget(sequelize, DataTypes);
        try {
            await budgetmaster.update({ ...BodyData, Created_by: BodyData.Created_by }, {
                where: { Utd: BodyData.Utd }
            }, { transaction: t });
            await t.commit();
            res.send(`Data Updated Successfully`)
        } catch (error) {
            console.log(error)
            await t.rollback();
            res.send({ success: false, message: 'An error occurred while Updating Data', error });
        } finally {
            await sequelize.close();
            console.log('Connection has been closed.');
        }
    }
};