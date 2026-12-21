import nodemailer from "nodemailer";

export async function sendVerificationEmail(
  toEmail: string,
  code: string,
  purpose: "signup" | "reset" = "signup"
): Promise<{ sent: boolean; mode: "email" | "demo"; error?: string }> {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, "");

  if (!user || !pass) {
    return { sent: false, mode: "demo" };
  }

  try {
    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user, pass },
    });

    const subject =
      purpose === "reset"
        ? "Twiggy Genie — Password Reset Verification Code"
        : "Twiggy Genie — Verify Your Email Address";

    const html = `
      <div style="font-family:Inter,Arial,sans-serif;max-width:460px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;background:#ffffff;color:#0f172a;">
        <h2 style="margin:0 0 8px;color:#ea580c;">🧞 Twiggy Genie</h2>
        <p style="margin:0 0 16px;font-size:14px;color:#475569;">
          Use this 6-digit verification code to ${
            purpose === "reset" ? "reset your password" : "verify your new account"
          }. It expires in <strong>5 minutes</strong>.
        </p>
        <div style="font-size:32px;font-weight:800;letter-spacing:8px;text-align:center;padding:16px;background:#fff7ed;border:1px solid #fed7aa;border-radius:12px;color:#c2410c;">
          ${code}
        </div>
        <p style="margin:16px 0 0;font-size:12px;color:#94a3b8;">
          If you didn't request this code, you can safely ignore this email.
        </p>
      </div>
    `;

    await transporter.sendMail({
      from: `"Twiggy Genie" <${user}>`,
      to: toEmail,
      subject,
      html,
    });

    return { sent: true, mode: "email" };
  } catch (err: any) {
    console.error("[Email] Failed to send OTP via Gmail SMTP:", err?.message ?? err);
    return { sent: false, mode: "demo", error: err?.message };
  }
}
