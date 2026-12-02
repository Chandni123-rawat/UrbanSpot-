require("dotenv").config({ quiet: true });
const { spawnSync } = require("node:child_process");
const db = require("./src/config/db");

async function main() {
    const operation = process.argv[2];
    if (operation === "init") {
        const result = spawnSync(process.env.PSQL_PATH || "psql", [
            "-X", "-v", "ON_ERROR_STOP=1", "--single-transaction", "-f", "database.sql",
            "-h", process.env.DB_HOST, "-p", process.env.DB_PORT, "-U", process.env.DB_USER, "-d", process.env.DB_NAME
        ], { stdio: "inherit", env: { ...process.env, PGPASSWORD: process.env.DB_PASSWORD } });
        if (result.error) throw result.error;
        process.exitCode = result.status ?? 1;
        return;
    }
    if (operation === "admin") {
        const email = require("./src/services/accountValidation").emailAddress(process.argv[3]);
        const result = await db.query(
            "UPDATE users SET role = 'admin', refresh_token = NULL WHERE lower(email) = $1 AND verification_status = 'verified'",
            [email]
        );
        if (!result.rowCount) throw Error("Register and verify this email first.");
        console.log("Admin role assigned. Sign in again.");
        return;
    }
    throw Error("Use init or admin <verified email>.");
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
}).finally(() => db.end());
