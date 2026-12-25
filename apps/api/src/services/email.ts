export async function sendVerificationEmail(
  toEmail: string,
  code: string,
  purpose: "signup" | "reset" = "signup"
): Promise<{ sent: boolean; mode: "email" | "demo"; provider?: "brevo" | "resend"; error?: string }> {
  const brevoKey = process.env.BREVO_API_KEY?.trim();
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.EMAIL_FROM?.trim();
  const fromName = process.env.EMAIL_FROM_NAME?.trim() || "Twiggy Genie";

  if (!brevoKey && !resendKey) {
    return { sent: false, mode: "demo" };
  }

  const subject =
    purpose === "reset"
      ? "Twiggy Genie — Password Reset Verification Code"
      : "Twiggy Genie — Verify Your Email Address";

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:460px;margin:0 auto;padding:24px;border:1px solid #262626;border-radius:16px;background:#0F0F0F;color:#F0ECE4;">
      <h2 style="margin:0 0 8px;color:#FF5B37;">🧞 Twiggy Genie</h2>
      <p style="margin:0 0 16px;font-size:14px;color:#A3A3A3;line-height:1.5;">
        Use this 6-digit verification code to ${
          purpose === "reset" ? "reset your password" : "verify your new account"
        }. It expires in <strong style="color:#F0ECE4;">5 minutes</strong>.
      </p>
      <div style="font-size:32px;font-weight:800;letter-spacing:8px;text-align:center;padding:16px;background:#1A1A1A;border:1px solid #FF5B37;border-radius:12px;color:#F0ECE4;">
        ${code}
      </div>
      <p style="margin:16px 0 0;font-size:12px;color:#737373;">
        If you didn't request this code, you can safely ignore this email.
      </p>
    </div>
  `;

  // 1. Brevo HTTP API (recommended on Render free tier — sends to any recipient once sender Gmail is verified)
  if (brevoKey) {
    if (!fromEmail) {
      console.error("[Email] BREVO_API_KEY is set, but EMAIL_FROM is missing.");
      return { sent: false, mode: "demo", error: "EMAIL_FROM is not configured." };
    }
    try {
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": brevoKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          sender: { name: fromName, email: fromEmail },
          to: [{ email: toEmail }],
          subject,
          htmlContent: html,
        }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        console.error(`[Email] Brevo API error (${res.status}):`, errText);
        return { sent: false, mode: "demo", error: `Brevo HTTP ${res.status}` };
      }

      return { sent: true, mode: "email", provider: "brevo" };
    } catch (err: any) {
      console.error("[Email] Failed to send OTP via Brevo HTTP API:", err?.message ?? err);
      return { sent: false, mode: "demo", error: err?.message };
    }
  }

  // 2. Resend HTTP API fallback (works over HTTPS 443)
  try {
    const sender = fromEmail
      ? `${fromName} <${fromEmail}>`
      : `${fromName} <onboarding@resend.dev>`;

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: sender,
        to: [toEmail],
        subject,
        html,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error(`[Email] Resend API error (${res.status}):`, errText);
      return { sent: false, mode: "demo", error: `Resend HTTP ${res.status}` };
    }

    return { sent: true, mode: "email", provider: "resend" };
  } catch (err: any) {
    console.error("[Email] Failed to send OTP via Resend HTTP API:", err?.message ?? err);
    return { sent: false, mode: "demo", error: err?.message };
  }
}
