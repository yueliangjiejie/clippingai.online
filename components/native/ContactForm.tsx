"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import type { UiStrings } from "../../lib/ui-strings";

type SendState = "idle" | "sending" | "ok" | "error";

/**
 * The one way to reach the people behind the site. It posts to the site's own
 * Worker, which keeps the message in the site's database, and the status line
 * says whether it was stored.
 */
export function ContactForm({ strings }: { strings: UiStrings }) {
  const [state, setState] = useState<SendState>("idle");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const body = {
      name: String(data.get("name") ?? ""),
      email: String(data.get("email") ?? ""),
      message: String(data.get("message") ?? ""),
      path: window.location.pathname,
    };
    if (!body.email || !body.message) {
      setState("error");
      return;
    }
    setState("sending");
    try {
      const response = await fetch("/api/_site/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error(String(response.status));
      setState("ok");
      form.reset();
    } catch {
      setState("error");
    }
  }

  const status: Record<SendState, string> = {
    idle: "",
    sending: strings.contactSending ?? "",
    ok: strings.contactOk ?? "",
    error: strings.contactFail ?? "",
  };

  return (
    <form className="pg-form" data-shipsite-contact onSubmit={onSubmit}>
      <h2 className="pg-form-title">{strings.contactFormTitle}</h2>
      <label className="pg-field">
        <span className="pg-label">{strings.contactNameLabel}</span>
        <input className="pg-input" type="text" name="name" autoComplete="name" />
      </label>
      <label className="pg-field">
        <span className="pg-label">{strings.contactEmailLabel}</span>
        <input className="pg-input" type="email" name="email" required autoComplete="email" />
      </label>
      <label className="pg-field">
        <span className="pg-label">{strings.contactMessageLabel}</span>
        <textarea className="pg-input pg-textarea" name="message" rows={6} required />
      </label>
      <button className="btn btn-primary" type="submit">
        {state === "sending" ? strings.contactSending : strings.contactSend}
      </button>
      <p
        className="pg-status"
        data-shipsite-status
        role="status"
        aria-live="polite"
        data-state={state}
      >
        {status[state]}
      </p>
      <p className="pg-hint">{strings.contactHint}</p>
    </form>
  );
}
