import { describe, expect, it, vi } from "vitest";
import { getConfig, emailConfigured, resendConfigured, smtpConfigured } from "./config";
import { getMailer, type SmtpTransportLike } from "./mailer";

const smtpEnv = {
  SMTP_HOST: "mail.example.com",
  SMTP_PORT: "587",
  SMTP_USER: "login@example.com",
  SMTP_PASS: "smtp-secret-value",
  SMTP_FROM: "VidBuilder <login@example.com>",
};
const resendEnv = {
  RESEND_API_KEY: "re_test_key",
  EMAIL_FROM: "VidBuilder <login@example.com>",
};

function mockSmtp(impl?: SmtpTransportLike["sendMail"]) {
  const sent: Parameters<SmtpTransportLike["sendMail"]>[0][] = [];
  const transport: SmtpTransportLike = {
    sendMail: impl ?? (async (opts) => { sent.push(opts); return {}; }),
  };
  const factory = vi.fn(
    (opts: { host: string; port: number; secure: boolean; requireTLS: boolean; auth: { user: string; pass: string } }) => {
      void opts;
      return transport;
    },
  );
  return { sent, factory };
}

describe("email config detection", () => {
  it("nothing configured: no transport, fail closed", () => {
    const config = getConfig({});
    expect(emailConfigured(config)).toBe(false);
    expect(getMailer(config)).toBeNull();
  });

  it("partial SMTP never half-activates", () => {
    for (const omit of Object.keys(smtpEnv)) {
      const env = { ...smtpEnv } as Record<string, string>;
      delete env[omit];
      const config = getConfig(env);
      expect(smtpConfigured(config), `missing ${omit}`).toBe(false);
      expect(getMailer(config), `missing ${omit}`).toBeNull();
    }
  });

  it("SMTP_FROM may fall back to EMAIL_FROM", () => {
    const rest = { ...smtpEnv } as Record<string, string>;
    delete rest.SMTP_FROM;
    const config = getConfig({ ...rest, EMAIL_FROM: "VidBuilder <login@example.com>" });
    expect(smtpConfigured(config)).toBe(true);
  });

  it("invalid SMTP_PORT fails closed instead of defaulting", () => {
    for (const bad of ["abc", "0", "65536", "58.7", "-587"]) {
      const config = getConfig({ ...smtpEnv, SMTP_PORT: bad });
      expect(smtpConfigured(config), bad).toBe(false);
      expect(getMailer(config), bad).toBeNull();
    }
  });

  it("partial Resend does not block a complete SMTP config", () => {
    const config = getConfig({ RESEND_API_KEY: "re_only_key", ...smtpEnv });
    expect(resendConfigured(config)).toBe(false);
    expect(emailConfigured(config)).toBe(true);
    const { factory } = mockSmtp();
    expect(getMailer(config, { createSmtpTransport: factory })).not.toBeNull();
    expect(factory).toHaveBeenCalledOnce();
  });
});

describe("transport precedence", () => {
  it("Resend wins when both are configured; SMTP is never constructed", async () => {
    const config = getConfig({ ...resendEnv, ...smtpEnv });
    const fetchFn = vi.fn(async () => new Response("{}", { status: 200 }));
    const { factory } = mockSmtp();
    const mailer = getMailer(config, { fetchFn: fetchFn as typeof fetch, createSmtpTransport: factory });
    await mailer!.sendOtp("user@example.com", "123456");
    expect(fetchFn).toHaveBeenCalledOnce();
    expect(factory).not.toHaveBeenCalled();
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(JSON.parse(String(init.body))).toMatchObject({
      from: resendEnv.EMAIL_FROM,
      to: ["user@example.com"],
      subject: "Your VidBuilder sign-in code: 123456",
    });
  });

  it("SMTP is used when Resend is unconfigured", async () => {
    const config = getConfig(smtpEnv);
    const fetchFn = vi.fn(async () => new Response("{}", { status: 200 }));
    const { sent, factory } = mockSmtp();
    const mailer = getMailer(config, { fetchFn: fetchFn as typeof fetch, createSmtpTransport: factory });
    await mailer!.sendOtp("user@example.com", "654321");
    expect(fetchFn).not.toHaveBeenCalled();
    expect(factory).toHaveBeenCalledWith({
      host: "mail.example.com",
      port: 587,
      secure: false, // STARTTLS port
      requireTLS: true,
      auth: { user: "login@example.com", pass: "smtp-secret-value" },
    });
    expect(sent).toEqual([{
      from: "VidBuilder <login@example.com>",
      to: "user@example.com",
      subject: "Your VidBuilder sign-in code: 654321",
      text: expect.stringContaining("654321"),
    }]);
  });

  it("port 465 implies implicit TLS; SMTP_SECURE overrides both ways", () => {
    const a = mockSmtp();
    getMailer(getConfig({ ...smtpEnv, SMTP_PORT: "465" }), { createSmtpTransport: a.factory });
    expect(a.factory.mock.calls[0][0]).toMatchObject({ port: 465, secure: true, requireTLS: false });

    const b = mockSmtp();
    getMailer(getConfig({ ...smtpEnv, SMTP_PORT: "465", SMTP_SECURE: "false" }), { createSmtpTransport: b.factory });
    expect(b.factory.mock.calls[0][0]).toMatchObject({ secure: false });

    const c = mockSmtp();
    getMailer(getConfig({ ...smtpEnv, SMTP_SECURE: "true" }), { createSmtpTransport: c.factory });
    expect(c.factory.mock.calls[0][0]).toMatchObject({ port: 587, secure: true });
  });
});

describe("send success / failure mapping", () => {
  it("all three methods send through SMTP with identical content", async () => {
    const { sent, factory } = mockSmtp();
    const mailer = getMailer(getConfig(smtpEnv), { createSmtpTransport: factory })!;
    await mailer.sendOtp("a@example.com", "111111");
    await mailer.sendScheduleReminder("a@example.com", "Reminder", "Post soon");
    await mailer.sendWorkspaceInvite("b@example.com", {
      workspaceName: "Team",
      inviterEmail: "owner@example.com",
      role: "viewer",
      acceptUrl: "https://vidbuilder.example/workspaces/accept?token=x",
      expiresAt: new Date("2027-01-01T00:00:00Z"),
    });
    expect(sent.map((m) => m.subject)).toEqual([
      "Your VidBuilder sign-in code: 111111",
      "Reminder",
      'You\'re invited to the "Team" workspace on VidBuilder',
    ]);
    expect(sent[2].text).toContain("a viewer (read-only)");
    expect(sent[2].text).toContain("https://vidbuilder.example/workspaces/accept?token=x");
    expect(sent.every((m) => m.from === smtpEnv.SMTP_FROM)).toBe(true);
  });

  it("SMTP failure maps to an honest error without leaking secrets or server text", async () => {
    const failure = Object.assign(
      new Error("535 auth failed for login@example.com with smtp-secret-value"),
      { code: "EAUTH", response: "535 5.7.8 smtp-secret-value rejected" },
    );
    const { factory } = mockSmtp(async () => { throw failure; });
    const mailer = getMailer(getConfig(smtpEnv), { createSmtpTransport: factory })!;
    const err = (await mailer.sendOtp("a@example.com", "111111").catch((e: Error) => e)) as Error;
    expect(err.message).toBe("Email provider rejected the message (EAUTH).");
    expect(err.message).not.toContain("smtp-secret-value");
    expect(err.message).not.toContain("login@example.com");
  });

  it("SMTP failure without a stable code still fails honestly", async () => {
    const { factory } = mockSmtp(async () => { throw new Error("socket hang up"); });
    const mailer = getMailer(getConfig(smtpEnv), { createSmtpTransport: factory })!;
    await expect(mailer.sendScheduleReminder("a@example.com", "s", "t"))
      .rejects.toThrow("Email provider rejected the message.");
  });

  it("Resend non-2xx keeps the existing honest error", async () => {
    const fetchFn = vi.fn(async () => new Response("nope", { status: 422 }));
    const mailer = getMailer(getConfig(resendEnv), { fetchFn: fetchFn as typeof fetch })!;
    await expect(mailer.sendOtp("a@example.com", "111111"))
      .rejects.toThrow("Email provider rejected the message (422).");
  });
});
