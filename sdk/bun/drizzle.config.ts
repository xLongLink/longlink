import { defineConfig } from "drizzle-kit";

export default defineConfig({
    dialect: "postgresql",
    schema: "./template/src/models/*.ts",
    out: "./template/migrations",
});
