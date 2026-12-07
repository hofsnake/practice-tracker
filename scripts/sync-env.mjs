import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const output = execFileSync("supabase", ["status", "-o", "env"], {
  encoding: "utf8",
  env: process.env,
});
const env = {};
for (const line of output.split("\n")) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) continue;
  const eq = trimmed.indexOf("=");
  if (eq === -1) continue;
  let value = trimmed.slice(eq + 1).trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1);
  }
  env[trimmed.slice(0, eq)] = value;
}

const url = env.API_URL;
const anon = env.ANON_KEY;
const service = env.SERVICE_ROLE_KEY;
const db = env.DB_URL;
if (!url || !anon || !service || !db) {
  throw new Error("supabase status did not return API_URL, ANON_KEY, SERVICE_ROLE_KEY, and DB_URL.");
}

writeFileSync(
  ".env",
  [
    `VITE_SUPABASE_URL=${url}`,
    `VITE_SUPABASE_ANON_KEY=${anon}`,
    `SUPABASE_URL=${url}`,
    `SUPABASE_ANON_KEY=${anon}`,
    `SUPABASE_SERVICE_ROLE_KEY=${service}`,
    `DB_URL=${db}`,
    "",
  ].join("\n"),
);
console.log("Wrote .env from local Supabase status.");
