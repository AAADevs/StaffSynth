const baseUrl = process.env.QA_BASE_URL || "http://localhost:3000";
const providedEmail = process.env.QA_EMAIL;
const providedPassword = process.env.QA_PASSWORD;
const password = providedPassword || "TestPass123!";

const encoder = new TextDecoder();

function normalizeCookieHeader(setCookies: string[]): string {
  return setCookies
    .map((cookie) => cookie.split(";")[0])
    .filter(Boolean)
    .join("; ");
}

function getSetCookies(response: Response): string[] {
  const anyHeaders = response.headers as unknown as {
    getSetCookie?: () => string[];
  };
  if (typeof anyHeaders.getSetCookie === "function") {
    return anyHeaders.getSetCookie();
  }
  const single = response.headers.get("set-cookie");
  return single ? [single] : [];
}

function ensureOk(response: Response, label: string): void {
  if (!response.ok) {
    throw new Error(`${label} failed: ${response.status} ${response.statusText}`);
  }
}

async function requestJson(path: string, init: RequestInit) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  return response;
}

async function signIn(email: string, cookieHeader: string | null) {
  const response = await requestJson("/api/auth/signin", {
    method: "POST",
    headers: cookieHeader ? { Cookie: cookieHeader } : undefined,
    body: JSON.stringify({ email, password }),
  });
  return response;
}

async function verifySignupOtp(email: string, code: string) {
  return requestJson("/api/auth/verify-signup-otp", {
    method: "POST",
    body: JSON.stringify({ email, code }),
  });
}

async function signUp(email: string) {
  const response = await requestJson("/api/auth/signup", {
    method: "POST",
    body: JSON.stringify({
      email,
      password,
      firstName: "QA",
      lastName: "Smoke",
      companyName: "QA Smoke Company",
    }),
  });
  return response;
}

async function readFirstSseEvent(cookieHeader: string): Promise<any> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);

  const response = await fetch(`${baseUrl}/api/attendance/events`, {
    headers: {
      Accept: "text/event-stream",
      Cookie: cookieHeader,
    },
    signal: controller.signal,
  });

  ensureOk(response, "SSE connect");

  const reader = response.body?.getReader();
  if (!reader) {
    clearTimeout(timeout);
    throw new Error("SSE stream has no body reader");
  }

  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      buffer += encoder.decode(value, { stream: true });
      const chunks = buffer.split("\n\n");
      buffer = chunks.pop() || "";
      for (const chunk of chunks) {
        const line = chunk.split("\n").find((entry) => entry.startsWith("data: "));
        if (line) {
          const payload = line.replace("data: ", "").trim();
          return JSON.parse(payload);
        }
      }
    }
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }

  throw new Error("No SSE event received within timeout");
}

async function main() {
  console.log(`[QA] Base URL: ${baseUrl}`);

  let cookieHeader = "";
  let email = providedEmail;

  if (email) {
    console.log(`[QA] Signing in with provided credentials: ${email}`);
    const signInResponse = await signIn(email, null);
    ensureOk(signInResponse, "Sign-in");
    cookieHeader = normalizeCookieHeader(getSetCookies(signInResponse));
  } else {
    email = `qa-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
    console.log(`[QA] Signing up with generated user: ${email}`);
    const signUpResponse = await signUp(email);
    ensureOk(signUpResponse, "Sign-up");
    const otpCode = process.env.QA_OTP;
    if (!otpCode) {
      throw new Error(
        "Sign-up requires email OTP verification. Set QA_OTP to the 6-digit code from the inbox (or set QA_EMAIL to sign in with an existing account).",
      );
    }
    const verifyResponse = await verifySignupOtp(email, otpCode);
    ensureOk(verifyResponse, "Verify signup OTP");
    cookieHeader = normalizeCookieHeader(getSetCookies(verifyResponse));
  }

  if (!cookieHeader) {
    throw new Error("No session cookie received; check auth/session config");
  }

  console.log("[QA] Fetching current user session");
  const meResponse = await fetch(`${baseUrl}/api/auth/user`, {
    headers: { Cookie: cookieHeader },
  });
  ensureOk(meResponse, "Fetch current user");
  const meJson = await meResponse.json();
  console.log(`[QA] Auth OK for companyId=${meJson?.companyId || "unknown"}`);

  console.log("[QA] Connecting to SSE");
  const firstEvent = await readFirstSseEvent(cookieHeader);
  if (firstEvent?.type !== "connected") {
    throw new Error(`Unexpected SSE payload: ${JSON.stringify(firstEvent)}`);
  }
  console.log(`[QA] SSE connected (changeStreamsAvailable=${Boolean(firstEvent?.changeStreamsAvailable)})`);

  console.log("[QA] Fetching attendance list");
  const attendanceResponse = await fetch(`${baseUrl}/api/attendance?page=1&limit=1`, {
    headers: { Cookie: cookieHeader },
  });
  ensureOk(attendanceResponse, "Fetch attendance");
  await attendanceResponse.json();

  console.log("[QA] Smoke test completed successfully");
}

main().catch((error) => {
  console.error("[QA] Smoke test failed:", error.message);
  process.exitCode = 1;
});
