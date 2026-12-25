import type { Metadata } from "next";

// Title renders as "Sign in — VidBuilder" via the root template.
export const metadata: Metadata = {
  title: "Sign in",
  description:
    "Sign in to VidBuilder with an email code. Cloud accounts are invite-only during the beta; the editor is free without an account.",
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
