import nodemailer from "nodemailer";
import type { ServerConfig } from "./config";
import { resendConfigured, smtpConfigured } from "./config";

export interface Mailer {
  sendOtp(email: string, code: string): Promise<void>;
  sendScheduleReminder(email: string, subject: string, text: string): Promise<void>;
  /** Team-workspace invite (Slice 6). The link carries the single-use
   * token; the owner can also copy it from the workspace page. */
  sendWorkspaceInvite(
    email: string,
    invite: { workspaceName: string; inviterEmail: string; role: string; acceptUrl: string; expiresAt: Date },
  ): Promise<void>;
}

interface Outgoing {
  to: string;
  subject: string;
  text: string;
}
type SendFn = (msg: Outgoing) => Promise<void>;

/** Minimal shape of a nodemailer transport, so tests can inject a mock
 * without a network or a real SMTP server. */
export interface SmtpTransportLike {
  sendMail(opts: { from: string; to: string; subject: string; text: string }): Promise<unknown>;
}
export interface MailerDeps {
  fetchFn?: typeof fetch;
  createSmtpTransport?: (opts: {
    host: string;
    port: number;
    secure: boolean;
    requireTLS: boolean;
    auth: { user: string; pass: string };
  }) => SmtpTransportLike;
}

/** The three messages are built once here so every transport sends
 * byte-identical mail; transports only differ in delivery. */
function mailerFrom(send: SendFn): Mailer {
  return {
    sendOtp: (email, code) =>
      send({
        to: email,
        subject: `Your VidBuilder sign-in code: ${code}`,
        text: `Your VidBuilder sign-in code is ${code}. It expires in 10 minutes.\n\nIf you didn't request this, you can ignore this email.`,
      }),
    sendWorkspaceInvite: (email, invite) =>
      send({
        to: email,
        subject: `You're invited to the "${invite.workspaceName}" workspace on VidBuilder`,
        text: [
          `${invite.inviterEmail} invited you to join the "${invite.workspaceName}" team workspace on VidBuilder as ${invite.role === "viewer" ? "a viewer (read-only)" : "an editor"}.`,
          "",
          `Accept the invite: ${invite.acceptUrl}`,
          "",
          `The link expires on ${invite.expiresAt.toUTCString()} and can be used once. Sign in with this email address (${email}) to accept.`,
          "If you didn't expect this invite, you can ignore this email.",
        ].join("\n"),
      }),
    sendScheduleReminder: (email, subject, text) => send({ to: email, subject, text }),
  };
}

/** Resend via plain fetch — no SDK dependency. */
function resendMailer(config: ServerConfig, fetchFn: typeof fetch): Mailer {
  return mailerFrom(async (msg) => {
    const res = await fetchFn("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: config.emailFrom,
        to: [msg.to],
        subject: msg.subject,
        text: msg.text,
      }),
    });
    if (!res.ok) throw new Error(`Email provider rejected the message (${res.status}).`);
  });
}

/**
 * SMTP via nodemailer. Hand-rolling SMTP was rejected: STARTTLS upgrade,
 * AUTH mechanisms, dot-stuffing and header encoding are exactly the
 * places a hand-rolled client silently breaks or leaks credentials;
 * nodemailer is zero-dependency and audit-clean, so the cost is one
 * small package in the standalone bundle.
 *
 * Failure honesty: the thrown error carries only nodemailer's stable
 * error code (e.g. EAUTH, ECONNECTION) when present — never the server
 * response, username or password, which can echo credentials back.
 */
function smtpMailer(config: ServerConfig, createTransport: NonNullable<MailerDeps["createSmtpTransport"]>): Mailer {
  const { host, port, user, pass } = config.smtp;
  const from = config.smtp.from || config.emailFrom;
  // smtpConfigured() guarantees these; narrow for the type checker.
  if (!host || !port || !user || !pass || !from) {
    throw new Error("Email is not configured on this deployment.");
  }
  const transport = createTransport({
    host,
    port,
    // Implicit TLS on 465; otherwise STARTTLS is *required* (not just
    // opportunistic) so credentials are never sent in clear if the
    // upgrade is stripped/unavailable — that fails closed instead.
    // SMTP_SECURE overrides the implicit-TLS choice.
    secure: config.smtp.secure ?? port === 465,
    requireTLS: !(config.smtp.secure ?? port === 465),
    auth: { user, pass },
  });
  return mailerFrom(async (msg) => {
    try {
      await transport.sendMail({ from, to: msg.to, subject: msg.subject, text: msg.text });
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code;
      const suffix = typeof code === "string" && /^[A-Z0-9_]+$/.test(code) ? ` (${code})` : "";
      throw new Error(`Email provider rejected the message${suffix}.`);
    }
  });
}

/**
 * Email transport, precedence: Resend when configured, else SMTP when
 * configured, else null so callers fail closed with an honest 503.
 * A partially configured transport never half-activates: Resend needs
 * key + EMAIL_FROM, SMTP needs host/port/user/pass + a From
 * (SMTP_FROM or EMAIL_FROM).
 */
export function getMailer(config: ServerConfig, deps: MailerDeps = {}): Mailer | null {
  if (resendConfigured(config)) return resendMailer(config, deps.fetchFn ?? fetch);
  if (smtpConfigured(config)) {
    return smtpMailer(
      config,
      deps.createSmtpTransport ?? ((opts) => nodemailer.createTransport(opts)),
    );
  }
  return null;
}
