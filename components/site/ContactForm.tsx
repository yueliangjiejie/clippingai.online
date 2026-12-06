"use client";

// The contact form: posts the message to the site's own Worker (/api/contact),
// which stores it in D1. The status line reports what happened.
import { useState } from "react";

export function ContactForm() {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setStatus("Sending…");
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: String(data.get("email") ?? ""),
          message: String(data.get("message") ?? ""),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { stored?: boolean; error?: string };
      if (res.ok && body.stored) {
        setStatus("Message stored. You will hear back by email, usually within two business days.");
        form.reset();
      } else {
        setStatus(body.error ? `Could not store your message: ${body.error}. Please try again.` : "Could not store your message. Please try again.");
      }
    } catch {
      setStatus("Could not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="contact-form" data-shipsite-contact onSubmit={onSubmit}>
      <div className="field">
        <label htmlFor="contact-email">Your email address</label>
        <input id="contact-email" type="email" name="email" required autoComplete="email" placeholder="you@example.com" />
      </div>
      <div className="field">
        <label htmlFor="contact-message">Your message</label>
        <textarea id="contact-message" name="message" required rows={7} placeholder="What happened, what you expected, and how to reach you" />
      </div>
      <button className="btn-primary" type="submit" disabled={busy} aria-busy={busy}>
        {busy ? "Sending…" : "Send message"}
      </button>
      <p className="contact-status" data-shipsite-status role="status" aria-live="polite">{status}</p>
    </form>
  );
}
