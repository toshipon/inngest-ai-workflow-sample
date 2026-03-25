import { serve } from "inngest/next";
import { inngest } from "../../../inngest/client";
import { aiWorkflow } from "../../../inngest/functions/ai-workflow";

export const runtime = "nodejs";
export const maxDuration = 60;

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [aiWorkflow],
  servePath: "/api/inngest",
});
