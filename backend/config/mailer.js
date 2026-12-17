const fs = require("fs");
const path = require("path");
require("dotenv").config();

const RESEND_API_URL = "https://api.resend.com/emails";
const VERIFIED_FROM = "Nature Fit Restaurant <inquiries@naturefit.site>";

function mailFrom() {
  const configured = String(process.env.MAIL_FROM || "").trim();
  if (/@naturefit\.site\s*>?$/i.test(configured)) return configured;
  return VERIFIED_FROM;
}

/**
 * Confirms a Resend API key is present on startup (logs only — does not crash the server).
 * Unlike SMTP, there's no "connection" to verify — this is just a config sanity check.
 */
function captureDir() {
  const configured = String(process.env.EMAIL_CAPTURE_DIR || "").trim();
  if (!configured) return "";
  return path.isAbsolute(configured) ? configured : path.resolve(__dirname, "..", configured);
}

function captureEmail(kind, payload) {
  const dir = captureDir();
  if (!dir) return null;
  fs.mkdirSync(dir, { recursive: true });
  const record = { kind, ...payload, capturedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(dir, "latest.json"), JSON.stringify(record, null, 2));
  fs.writeFileSync(path.join(dir, `${Date.now()}-${kind}.json`), JSON.stringify(record, null, 2));
  return { id: "local-capture" };
}

async function verifyMailer() {
  if (captureDir()) {
    console.log("✅ Email: local capture is on. Messages are saved on this computer and are not sent.");
    return;
  }
  if (!process.env.RESEND_API_KEY) {
    console.error("⚠️  Resend: RESEND_API_KEY is missing from environment variables");
    return;
  }
  console.log("✅ Resend: API key found, ready to send email");
}

/**
 * Sends an admin notification email whenever a new contact message is submitted.
 * Uses Resend's HTTPS API directly (fetch) instead of an SMTP socket connection —
 * this avoids outbound SMTP ports being blocked/restricted on some free-tier hosts.
 */
async function sendContactNotification({ fullName, email, phone, subject, message }) {
  const captured = captureEmail("contact", { to: email, name: fullName, subject });
  if (captured) return captured;
  const payload = {
    from: mailFrom(),
    to: [process.env.ADMIN_EMAIL],
    reply_to: email,
    subject: `New Contact Form Submission: ${subject}`,
    text: `
New message from Nature Fit Restaurant website contact form:

Name: ${fullName}
Email: ${email}
Phone: ${phone}
Subject: ${subject}

Message:
${message}
    `.trim(),
    html: `
      <div style="font-family: Arial, sans-serif; max-width:600px; margin:0 auto;">
        <h2 style="color:#1B4332;">New Contact Form Submission</h2>
        <p style="color:#555;">You've received a new message from the Nature Fit Restaurant website.</p>
        <table style="width:100%; border-collapse:collapse; margin-top:16px;">
          <tr><td style="padding:8px 0; font-weight:bold; width:120px;">Name</td><td style="padding:8px 0;">${escapeHtml(fullName)}</td></tr>
          <tr><td style="padding:8px 0; font-weight:bold;">Email</td><td style="padding:8px 0;">${escapeHtml(email)}</td></tr>
          <tr><td style="padding:8px 0; font-weight:bold;">Phone</td><td style="padding:8px 0;">${escapeHtml(phone)}</td></tr>
          <tr><td style="padding:8px 0; font-weight:bold;">Subject</td><td style="padding:8px 0;">${escapeHtml(subject)}</td></tr>
        </table>
        <p style="font-weight:bold; margin-top:16px;">Message:</p>
        <p style="white-space:pre-wrap; background:#FBF7EF; padding:14px; border-radius:8px; color:#1F2A24;">${escapeHtml(message)}</p>
      </div>
    `,
  };

  const response = await fetch(RESEND_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => "");
    throw new Error(`Resend API error (${response.status}): ${errorBody}`);
  }

  return response.json();
}

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function buildInquiryEmail({ inquiry, customer, profile, mealLabels, dayLabels, allergyNote }) {
  const to = process.env.INQUIRY_EMAIL || "naturefitdxb@gmail.com";
  const name = customer.full_name || "Customer";
  const phone = customer.phone_e164 || "Not provided";
  const email = customer.email || "";
  const allergies = (profile.allergies || []).join(", ");
  const extraGoals = (profile.extraGoals || []).join(", ") || "None";
  const submitted = inquiry.createdAt ? new Date(inquiry.createdAt).toISOString() : "Unknown";
  const calories = profile.calorieGuidance ? "Guidance requested" : `${profile.calorieKcal} kcal`;
  const protein = profile.proteinGuidance ? "Guidance requested" : `${profile.proteinGrams} g`;
  const ageText = profile.age ? String(profile.age) : "Not provided";
  const heightText = profile.heightCm ? `${profile.heightCm} cm` : "Not provided";
  const weightText = profile.weightKg ? `${profile.weightKg} kg` : "Not provided";
  const diet = `${profile.diet}${profile.dietOther ? ` (${profile.dietOther})` : ""}`;
  const allergyText = `${allergies}${profile.allergyOther ? ` (${profile.allergyOther})` : ""}`;
  const text = `
New Nature Fit meal-plan inquiry #${inquiry.id}
Submitted: ${submitted}

Reply to this email to reach the customer. You can also call the phone number below.

Customer: ${name}
Phone: ${phone}
Email: ${email || "Not provided"}

Requested meal plan: ${inquiry.planName}
Meals in this request: ${mealLabels.join(", ")}
Days: ${dayLabels.join(", ")}
Duration: ${inquiry.durationDays} days
Notes: ${inquiry.notes || "None"}

Fitness goal: ${profile.primaryGoal}
Other goals: ${extraGoals}
Meals per day: ${profile.mealsPerDay || "Not provided"}
Preferred duration: ${profile.preferredDuration ? `${profile.preferredDuration} days` : "Not provided"}
Daily calories: ${calories}
Daily protein: ${protein}
Diet: ${diet}
Allergies: ${allergyText}
Foods to avoid: ${profile.dislikes || "None"}

Age: ${ageText}
Gender: ${profile.gender || "Not provided"}
Height: ${heightText}
Weight: ${weightText}

Delivery address: ${profile.deliveryAddress || "Not provided"}
Delivery instructions: ${profile.deliveryInstructions || "None"}

${allergyNote}
  `.trim();

  const replyHref = email ? `mailto:${encodeURIComponent(email)}` : "";
  const callHref = /^\+[1-9]\d{7,14}$/.test(phone) ? `tel:${phone}` : "";
  const actions = [
    replyHref
      ? `<a href="${replyHref}" style="display:inline-block;margin:0 8px 8px 0;background:#1B4332;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;">Reply to ${escapeHtml(name)}</a>`
      : "",
    callHref
      ? `<a href="${callHref}" style="display:inline-block;margin:0 8px 8px 0;background:#FBF7EF;color:#1B4332;text-decoration:none;padding:10px 16px;border-radius:8px;border:1px solid #1B4332;">Call ${escapeHtml(phone)}</a>`
      : "",
  ].join("");
  const row = (label, value) =>
    `<tr><td style="padding:6px 16px 6px 0;font-weight:bold;vertical-align:top;white-space:nowrap;">${label}</td><td style="padding:6px 0;">${escapeHtml(value)}</td></tr>`;
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;color:#1F2A24;">
      <h2 style="color:#1B4332;">Meal plan inquiry #${escapeHtml(inquiry.id)}</h2>
      <p>Hit <strong>Reply</strong> in Gmail to write back to this customer. Their address is set as the reply address.</p>
      <p>${actions}</p>
      <table style="width:100%;border-collapse:collapse;">
        ${row("Customer", name)}
        ${row("Phone", phone)}
        ${row("Email", email || "Not provided")}
        ${row("Plan", inquiry.planName)}
        ${row("Meals", mealLabels.join(", "))}
        ${row("Days", dayLabels.join(", "))}
        ${row("Duration", `${inquiry.durationDays} days`)}
        ${row("Notes", inquiry.notes || "None")}
        ${row("Goal", profile.primaryGoal)}
        ${row("Other goals", extraGoals)}
        ${row("Meals per day", String(profile.mealsPerDay || "Not provided"))}
        ${row("Calories", calories)}
        ${row("Protein", protein)}
        ${row("Diet", diet)}
        ${row("Allergies", allergyText)}
        ${row("Foods to avoid", profile.dislikes || "None")}
        ${row("Age", ageText)}
        ${row("Gender", profile.gender || "Not provided")}
        ${row("Height", heightText)}
        ${row("Weight", weightText)}
        ${row("Delivery", profile.deliveryAddress || "Not provided")}
        ${row("Instructions", profile.deliveryInstructions || "None")}
        ${row("Submitted", submitted)}
      </table>
      <p style="color:#555;">${escapeHtml(allergyNote)}</p>
    </div>
  `;

  return {
    to,
    subject: `Meal plan inquiry: ${inquiry.planName} — ${name}`,
    text,
    html,
    replyTo: email || undefined,
  };
}

async function sendInquiryNotification(details) {
  const captured = captureEmail("inquiry", { to: details && details.email, subject: "Meal plan inquiry" });
  if (captured) return captured;
  if (!process.env.RESEND_API_KEY) {
    throw new Error("RESEND_API_KEY is not configured");
  }

  const message = buildInquiryEmail(details);
  const response = await fetch(RESEND_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: mailFrom(),
      to: [message.to],
      reply_to: message.replyTo,
      subject: message.subject,
      text: message.text,
      html: message.html,
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => "");
    throw new Error(`Resend API error (${response.status}): ${errorBody}`);
  }
  return response.json();
}

async function sendPortalSetupEmail({ to, name, link }) {
  const captured = captureEmail("portal-setup", { to, name, link });
  if (captured) return captured;
  if (!process.env.RESEND_API_KEY) {
    throw new Error("RESEND_API_KEY is not configured");
  }
  const safeName = escapeHtml(name || "there");
  const response = await fetch(RESEND_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: mailFrom(),
      to: [to],
      subject: "Set your Nature Fit password",
      text: `Hello ${name || "there"},\n\nUse this link within 30 minutes to set the password for your Nature Fit meal-plan portal:\n${link}\n\nIf you did not ask for this, you can ignore the email. Nature Fit will still confirm any plan with you directly.`,
      html: `<p>Hello ${safeName},</p><p>Use this link within 30 minutes to set the password for your Nature Fit meal-plan portal.</p><p><a href="${escapeHtml(link)}">Set my password</a></p><p>If you did not ask for this, you can ignore the email.</p>`,
    }),
  });
  if (!response.ok) {
    const errorBody = await response.text().catch(() => "");
    throw new Error(`Resend API error (${response.status}): ${errorBody}`);
  }
  return response.json();
}

async function sendRenewalReminder({ to, name, message }) {
  const captured = captureEmail("renewal-reminder", { to, name, message });
  if (captured) return captured;
  if (!process.env.RESEND_API_KEY) {
    throw new Error("RESEND_API_KEY is not configured");
  }
  const safeName = escapeHtml(name || "there");
  const safeMessage = escapeHtml(message || "");
  const response = await fetch(RESEND_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: mailFrom(),
      to: [to],
      subject: "Your Nature Fit meal plan",
      text: `Hello ${name || "there"},\n\n${message}\n\nNature Fit will contact you directly about pricing and payment. This email does not take payment and does not start a new plan.`,
      html: `<p>Hello ${safeName},</p><p>${safeMessage}</p><p>Nature Fit will contact you directly about pricing and payment. This email does not take payment and does not start a new plan.</p>`,
    }),
  });
  if (!response.ok) {
    const errorBody = await response.text().catch(() => "");
    throw new Error(`Resend API error (${response.status}): ${errorBody}`);
  }
  return response.json();
}

module.exports = {
  verifyMailer,
  sendContactNotification,
  sendInquiryNotification,
  buildInquiryEmail,
  mailFrom,
  sendPortalSetupEmail,
  sendRenewalReminder,
};