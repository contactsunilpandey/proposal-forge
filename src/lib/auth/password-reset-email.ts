import nodemailer from "nodemailer";

export function passwordResetEmailConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM && process.env.APP_BASE_URL
    && (!process.env.SMTP_USER || process.env.SMTP_PASSWORD));
}

export async function sendPasswordResetEmail(input: { to: string; token: string; displayName: string }) {
  if (!passwordResetEmailConfigured()) return false;
  const port = Number.parseInt(process.env.SMTP_PORT || "587", 10);
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: (process.env.SMTP_SECURE || "false").toLowerCase() === "true",
    ...(process.env.SMTP_USER ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD || "" } } : {}),
  });
  const base = process.env.APP_BASE_URL!.replace(/\/$/, "");
  const resetUrl = `${base}/reset-password?token=${encodeURIComponent(input.token)}`;
  await transporter.sendMail({
    from: process.env.SMTP_FROM,
    to: input.to,
    subject: "Reset your proposal assistant password",
    text: `Hello ${input.displayName},\n\nUse this link within 30 minutes to reset your password:\n${resetUrl}\n\nIf you did not request this change, ignore this email.`,
    html: `<p>Hello ${escapeHtml(input.displayName)},</p><p>Use the link below within 30 minutes to reset your password:</p><p><a href="${escapeHtml(resetUrl)}">Reset password</a></p><p>If you did not request this change, ignore this email.</p>`,
  });
  return true;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[character]!);
}
