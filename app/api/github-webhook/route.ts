import { NextRequest, NextResponse } from "next/server";
import { inngest } from "../../../inngest/client";
import crypto from "crypto";

const ALLOWED_APPROVERS = ["OWNER", "MEMBER", "COLLABORATOR"];

function verifyWebhookSignature(payload: string, signature: string | null): boolean {
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!secret || !signature) return false;

  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(payload).digest("hex");
  try {
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();

  // Require webhook secret in production
  if (!process.env.GITHUB_WEBHOOK_SECRET && process.env.NODE_ENV === "production") {
    console.error("GITHUB_WEBHOOK_SECRET not configured");
    return NextResponse.json({ error: "Server misconfiguration" }, { status: 500 });
  }

  // Verify webhook signature when secret is configured
  if (process.env.GITHUB_WEBHOOK_SECRET) {
    const signature = req.headers.get("x-hub-signature-256");
    if (!verifyWebhookSignature(rawBody, signature)) {
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const event = req.headers.get("x-github-event");

  // Handle issue opened
  if (event === "issues" && payload.action === "opened") {
    const issue = payload?.issue;
    const repo = payload?.repository;
    if (!issue?.number || !issue?.title || !repo?.full_name) {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }

    await inngest.send({
      name: "github/issue.opened",
      data: {
        issueNumber: issue.number,
        title: issue.title,
        body: issue.body || "",
        repo: repo.full_name,
        repoUrl: repo.clone_url,
      },
    });
    return NextResponse.json({ ok: true, event: "issue.opened" });
  }

  // Handle issue comment (for approval)
  if (event === "issue_comment" && payload.action === "created") {
    const comment = payload?.comment;
    const issue = payload?.issue;
    const repo = payload?.repository;
    if (!comment?.body || !issue?.number || !repo?.full_name) {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }

    const body = comment.body.trim().toLowerCase();
    const authorRole = comment.author_association || "";

    // Only allow authorized users to approve
    if (
      (body === "approve" || body === "approved" || body === "lgtm") &&
      ALLOWED_APPROVERS.includes(authorRole)
    ) {
      await inngest.send({
        name: "github/issue.approved",
        data: {
          issueNumber: issue.number,
          repo: repo.full_name,
          approvedBy: comment.user.login,
        },
      });
      return NextResponse.json({ ok: true, event: "issue.approved" });
    }
  }

  return NextResponse.json({ ignored: true });
}
