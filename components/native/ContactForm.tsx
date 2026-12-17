"use client";
import { useState, type FormEvent } from "react";
import type { UiStrings } from "@/lib/ui-strings";

export default function ContactForm({ strings }: { strings: UiStrings }) {
  const [status, setStatus] = useState<string>("");
  const [sending, setSending] = useState(false);
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const form = event.currentTarget;
    const body = JSON.stringify(Object.fromEntries(new FormData(form)));
    setSending(true);
    setStatus("");
    try {
      const response = await fetch("/api/_site/contact", { method: "POST", headers: {"Content-Type": "application/json"}, body });
      if (!response.ok) {
        setStatus(response.status === 429 ? strings.letterLimit : strings.letterFailure);
        return;
      }
      form.reset();
      setStatus(strings.letterSuccess);
    } catch {
      setStatus(strings.letterFailure);
    } finally {
      setSending(false);
    }
  }
  return (
    <form data-shipsite-contact className="letter" onSubmit={send} onChange={() => setStatus("")}>
      <label>{strings.letterName}<input name="name" autoComplete="name" maxLength={120} required readOnly={sending} /></label>
      <label>{strings.letterEmail}<input name="email" type="email" autoComplete="email" required maxLength={320} readOnly={sending} /></label>
      <label>{strings.letterBody}<textarea name="message" rows={5} required maxLength={5000} readOnly={sending} /></label>
      <button type="submit" aria-busy={sending} disabled={sending}>{sending ? strings.letterSending : strings.letterSend}</button>
      <p data-shipsite-status role="status" aria-live="polite">{status}</p>
    </form>
  );
}
