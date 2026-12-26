"use client";

import { startTransition, useActionState, type FormEvent, type ReactNode } from "react";

/** One attendance action. A refusal is shown beside the client it concerns and keeps what was typed. */
export function AttendanceForm({ action, className, children }: { action: (form: FormData) => Promise<{ error: string } | void>; className?: string; children: ReactNode }) {
  const [error, run, pending] = useActionState(async (_previous: string | null, form: FormData) => {
    try {
      return (await action(form))?.error ?? null;
    } catch {
      return "The change could not be confirmed. Reload the roster to check before trying again.";
    }
  }, null);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    startTransition(() => run(form));
  };
  return (
    // `action` lets React replay a click made before the page is interactive; `submit` avoids its reset of typed text.
    <form action={run} onSubmit={submit} aria-busy={pending}>
      <fieldset disabled={pending} className={className}>{children}</fieldset>
      {error && !pending ? <p role="alert" className="mt-2 text-xs font-medium text-rose-700 dark:text-rose-400">{error}</p> : null}
    </form>
  );
}
