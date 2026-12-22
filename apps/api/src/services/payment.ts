import crypto from "crypto";

export function isRazorpayConfigured(): boolean {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

export function getRazorpayKeyId(): string | null {
  return isRazorpayConfigured() ? process.env.RAZORPAY_KEY_ID!.trim() : null;
}

export interface CreatePaymentOrderResult {
  provider: "RAZORPAY" | "DEMO";
  key_id: string | null;
  razorpay_order_id: string | null;
  amount_paise: number;
  amount_rupees: number;
  currency: "INR";
  error?: string;
}

export async function createRazorpayOrder(
  amountRupees: number,
  receipt: string
): Promise<CreatePaymentOrderResult> {
  const amountPaise = Math.max(100, Math.round(amountRupees * 100));

  if (!isRazorpayConfigured()) {
    return {
      provider: "DEMO",
      key_id: null,
      razorpay_order_id: null,
      amount_paise: amountPaise,
      amount_rupees: amountRupees,
      currency: "INR",
    };
  }

  const keyId = process.env.RAZORPAY_KEY_ID!.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET!.trim();
  const authHeader = "Basic " + Buffer.from(`${keyId}:${keySecret}`).toString("base64");

  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: authHeader,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency: "INR",
      receipt: receipt.slice(0, 40),
      payment_capture: 1,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "Unknown Razorpay error");
    return {
      provider: "RAZORPAY",
      key_id: keyId,
      razorpay_order_id: null,
      amount_paise: amountPaise,
      amount_rupees: amountRupees,
      currency: "INR",
      error: `Razorpay order creation failed (${res.status}): ${errText.slice(0, 200)}`,
    };
  }

  const data = (await res.json()) as { id: string; amount: number; currency: string };
  return {
    provider: "RAZORPAY",
    key_id: keyId,
    razorpay_order_id: data.id,
    amount_paise: data.amount,
    amount_rupees: amountRupees,
    currency: "INR",
  };
}

export function verifyRazorpaySignature(
  razorpayOrderId: string,
  razorpayPaymentId: string,
  razorpaySignature: string
): boolean {
  if (!isRazorpayConfigured()) return false;
  const secret = process.env.RAZORPAY_KEY_SECRET!.trim();
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest("hex");

  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(razorpaySignature, "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

const DEMO_RIDERS = [
  { name: "Arjun K.", phone: "+91 98401 22109" },
  { name: "Karthik R.", phone: "+91 97890 44512" },
  { name: "Priya M.", phone: "+91 98842 33071" },
  { name: "Vikram S.", phone: "+91 99621 77834" },
  { name: "Deepak N.", phone: "+91 94440 11298" },
];

export function pickDeliveryRider(seed: string): { name: string; phone: string } {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return DEMO_RIDERS[hash % DEMO_RIDERS.length];
}
