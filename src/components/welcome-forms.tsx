"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, type ReactNode } from "react";
import { Button, InputText } from "@/components/ui";
import { CodeInput } from "@/components/code-input";
import { DateInput } from "@/components/date-input";
import { confirmTotpSetup, finishOnboarding, saveOnboardingAbout } from "@/app/actions";

type State = { ok: true; data: undefined } | { ok: false; error: string } | null;

/** Goes to `next` once the step's action went through. */
function useNextOnSuccess(state: State, next: string) {
  const router = useRouter();
  useEffect(() => {
    if (state?.ok) router.replace(next);
  }, [state, next, router]);
}

function ErrorNote({ state }: { state: State }) {
  if (!state || state.ok) return null;
  return (
    <p role="alert" className="flex gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-700 dark:text-red-300">
      <i className="pi pi-exclamation-circle mt-0.5 text-sm" aria-hidden />
      {state.error}
    </p>
  );
}

/** The bar at the bottom of a step: Previous on the left, the step's main button on the right. */
function StepFooter({ back, pending, label, disabled }: { back?: string; pending: boolean; label: string; disabled?: boolean }) {
  return (
    <div className="mt-auto flex items-center justify-between gap-3 border-t border-border px-6 py-4 sm:px-10">
      {back ? (
        <Link href={back} className="flex items-center gap-2 text-sm font-medium text-muted hover:text-foreground">
          <i className="pi pi-arrow-left text-xs" aria-hidden /> Previous
        </Link>
      ) : (
        <span />
      )}
      <Button disabled={pending || disabled} icon={pending ? "pi pi-spin pi-spinner" : "pi pi-arrow-right"} iconPos="right" label={pending ? "Saving…" : label} />
    </div>
  );
}

function Body({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-md flex-1 space-y-5 px-6 pb-8 sm:px-0">{children}</div>;
}

function Field({ label, hint, children, optional }: { label: string; hint?: string; children: ReactNode; optional?: boolean }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-muted">
      <span>
        {label}
        {optional && <span className="font-normal"> (optional)</span>}
      </span>
      {children}
      {hint && <span className="font-normal">{hint}</span>}
    </label>
  );
}

export type AboutValues = { name: string; phone: string; birthDate: string; address: string };

/** Step 2: about you. */
export function AboutForm({ initial, today }: { initial: AboutValues; today: string }) {
  const [state, action, pending] = useActionState(saveOnboardingAbout, null);
  useNextOnSuccess(state, "/welcome?step=3");
  const [values, setValues] = useState(initial);
  const field = (k: keyof AboutValues) => ({
    name: k,
    value: values[k],
    onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [k]: e.target.value })),
  });

  return (
    <form action={action} className="flex flex-1 flex-col">
      <Body>
        <Field label="Full name">
          <InputText {...field("name")} required maxLength={120} autoFocus className="w-full text-foreground" />
        </Field>
        <Field label="Mobile number" optional hint="So colleagues can reach you.">
          <InputText {...field("phone")} type="tel" maxLength={40} placeholder="+387 61 234 567" className="w-full text-foreground" />
        </Field>
        <Field label="Birth date" optional>
          <DateInput {...field("birthDate")} max={today} className="w-full" />
        </Field>
        <Field label="Address" optional>
          <InputText {...field("address")} maxLength={300} placeholder="Street, city" className="w-full text-foreground" />
        </Field>
        <ErrorNote state={state} />
      </Body>
      <StepFooter back={undefined} pending={pending} label="Next step" disabled={!values.name.trim()} />
    </form>
  );
}

/** Step 3: you at the company. Finishing it shows the "all set" screen. */
export function CompanyForm({
  initial,
  today,
  team,
}: {
  initial: { jobTitle: string; startedOn: string };
  today: string;
  team: { name: string; leader: string | null } | null;
}) {
  const [state, action, pending] = useActionState(finishOnboarding, null);
  useNextOnSuccess(state, "/welcome?step=done");
  const [jobTitle, setJobTitle] = useState(initial.jobTitle);
  const [startedOn, setStartedOn] = useState(initial.startedOn);

  return (
    <form action={action} className="flex flex-1 flex-col">
      <Body>
        <Field label="Job title">
          <InputText
            name="jobTitle"
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
            required
            maxLength={120}
            autoFocus
            placeholder="e.g. Bookkeeper"
            className="w-full text-foreground"
          />
        </Field>
        <Field label="When did you start working here?" optional>
          <DateInput name="startedOn" value={startedOn} onChange={(e) => setStartedOn(e.target.value)} max={today} className="w-full" />
        </Field>
        <div className="rounded-lg border border-border px-4 py-3 text-sm">
          <p className="text-xs font-medium text-muted">Your team</p>
          {team ? (
            <p className="mt-0.5">
              <span className="font-medium">{team.name}</span>
              {team.leader && <span className="text-muted"> · led by {team.leader}</span>}
            </p>
          ) : (
            <p className="mt-0.5 text-muted">Not in a team yet. Your team lead or super admin adds you in HR.</p>
          )}
        </div>
        <ErrorNote state={state} />
      </Body>
      <StepFooter back="/welcome?step=2" pending={pending} label="Finish" disabled={!jobTitle.trim()} />
    </form>
  );
}
