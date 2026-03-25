import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";

function safeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  } catch {
    return false;
  }
}

export function middleware(request: NextRequest) {
  // Allow API endpoints without auth (protected by their own mechanisms)
  if (
    request.nextUrl.pathname.startsWith("/api/inngest") ||
    request.nextUrl.pathname.startsWith("/api/github-webhook")
  ) {
    return NextResponse.next();
  }

  const expectedUser = process.env.BASIC_AUTH_USER;
  const expectedPass = process.env.BASIC_AUTH_PASS;

  // If credentials not configured, deny all access
  if (!expectedUser || !expectedPass) {
    return new NextResponse("Auth not configured", { status: 503 });
  }

  const authHeader = request.headers.get("authorization");
  if (authHeader) {
    const [scheme, encoded] = authHeader.split(" ");
    if (scheme === "Basic" && encoded) {
      try {
        const decoded = atob(encoded);
        const separatorIndex = decoded.indexOf(":");
        if (separatorIndex > 0) {
          const user = decoded.slice(0, separatorIndex);
          const pass = decoded.slice(separatorIndex + 1);
          if (safeCompare(user, expectedUser) && safeCompare(pass, expectedPass)) {
            return NextResponse.next();
          }
        }
      } catch {
        // Invalid base64
      }
    }
  }

  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Inngest AI Workflow"' },
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
