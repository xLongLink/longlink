import { frontend, longlink, run } from "@xlonglink/sdk";
import { projectRoutes } from "./src/routes/projects";

await run("template/migrations", async (config, database) => {
    const web = await frontend("template/src/views", "dist/web", [
        { path: "projects.jsx", label: "Projects" },
    ]);
    const app = longlink(config, database, web);
    app.use(projectRoutes(database));
    return app;
});
