import type { ServerConfig } from "./config";
import { emailConfigured } from "./config";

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

/** Resend via plain fetch — no SDK dependency. Returns null when
 * unconfigured so auth can fail closed with an honest 503. */
export function getMailer(config: ServerConfig): Mailer | null {
  if (!emailConfigured(config)) return null;
  return {
    async sendOtp(email: string, code: string) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: config.emailFrom,
          to: [email],
          subject: `Your VidBuilder sign-in code: ${code}`,
          text: `Your VidBuilder sign-in code is ${code}. It expires in 10 minutes.\n\nIf you didn't request this, you can ignore this email.`,
        }),
      });
      if (!res.ok) throw new Error(`Email provider rejected the message (${res.status}).`);
    },
    async sendWorkspaceInvite(email, invite) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: config.emailFrom,
          to: [email],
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
      });
      if (!res.ok) throw new Error(`Email provider rejected the message (${res.status}).`);
    },
    async sendScheduleReminder(email: string, subject: string, text: string) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from: config.emailFrom, to: [email], subject, text }),
      });
      if (!res.ok) throw new Error(`Email provider rejected the message (${res.status}).`);
    },
  };
}
