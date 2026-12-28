// import { proposalWorkflowGraph } from "@/lib/workflow/graph"; // your compiled graph path
// import * as fs from "node:fs/promises";
// import path from "node:path";

// export async function GET() {
//   try {
//     const drawableGraph = await proposalWorkflowGraph.getGraphAsync();
//     const imageBlob = await drawableGraph.drawMermaidPng();
//     const imageBuffer = new Uint8Array(await imageBlob.arrayBuffer());

//     // Define path inside public folder
//     const outputPath = path.join(process.cwd(), "public", "workflow-graph.png");
//     await fs.writeFile(outputPath, imageBuffer);

//     return Response.json({ success: true, message: "Image saved to public/workflow-graph.png" });
//   } catch (error) {
//     return Response.json({ success: false, error: error }, { status: 500 });
//   }
// }

//src/api/workflow/route.ts
import * as fs from "node:fs/promises";
import path from "node:path";
import { authErrorResponse, requireUser } from "@/lib/auth/session";

export async function GET() {
  try {
    const user = await requireUser();
    if (user.role !== "admin") return Response.json({ error: "Administrator access is required." }, { status: 403 });
    // Dynamically import graph module to avoid top-level compilation issues
    const { getCompiledGraph } = await import("@/lib/workflow/graph");
    const graph = await getCompiledGraph();

    const drawableGraph = await graph.getGraphAsync();
    const imageBlob = await drawableGraph.drawMermaidPng();
    const imageBuffer = new Uint8Array(await imageBlob.arrayBuffer());

    // Define path inside public folder
    const outputPath = path.join(process.cwd(), "public", "workflow-graph.png");
    await fs.writeFile(outputPath, imageBuffer);

    return Response.json({ success: true, message: "Image saved to public/workflow-graph.png" });
  } catch (error: any) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;
    console.error("Graph Visualization Generation Error:", error);
    return Response.json({ success: false, error: error.message || error }, { status: 500 });
  }
}
