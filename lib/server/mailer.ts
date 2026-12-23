import type { ServerConfig } from "./config";
import { emailConfigured } from "./config";

export interface Mailer {
  sendOtp(email: string, code: string): Promise<void>;
  sendScheduleReminder(email: string, subject: string, text: string): Promise<void>;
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
