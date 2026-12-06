"use client";

import { useState } from "react";

type Status = { kind: "idle" | "sending" | "sent" | "error"; message?: string };

/** The contact form: the browser validates and prepares the message, the
 * site's own /api/contact route delivers it to the owner's inbox. */
export function ContactForm() {
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const topic = String(data.get("topic") ?? "");
    const email = String(data.get("email") ?? "").trim();
    const message = String(data.get("message") ?? "").trim();
    const missing: string[] = [];
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) missing.push("a valid email address");
    if (!message) missing.push("a message");
    if (missing.length) {
      setStatus({ kind: "error", message: `Please add ${missing.join(" and ")}.` });
      return;
    }
    setStatus({ kind: "sending" });
    try {
      const reply = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic, email, message }),
      });
      if (!reply.ok) throw new Error(String(reply.status));
      setStatus({ kind: "sent", message: "Message sent. We reply to your email, usually within two working days." });
      form.reset();
    } catch {
      setStatus({ kind: "error", message: "Sending failed. Please try again, or write to the address below." });
    }
  }

  return (
    <form className="contact-form" data-shipsite-contact onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor="contact-topic">Topic</label>
        <select id="contact-topic" name="topic" defaultValue="Using the tool">
          <option>Using the tool</option>
          <option>Bug report</option>
          <option>Privacy question</option>
          <option>Business enquiry</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="contact-email">Your email</label>
        <input id="contact-email" name="email" type="email" autoComplete="email" required placeholder="you@example.com" />
      </div>
      <div className="field">
        <label htmlFor="contact-message">Message</label>
        <textarea id="contact-message" name="message" rows={6} required placeholder="What do you need help with?" />
      </div>
      <p className="field-status" role="status">
        {status.kind === "idle" ? " " : status.message}
      </p>
      <button className="btn btn-primary" type="submit" disabled={status.kind === "sending"}>
        {status.kind === "sending" ? "Sending…" : "Send message"}
      </button>
    </form>
  );
}
