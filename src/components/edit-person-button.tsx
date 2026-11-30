"use client";

import { useActionState, useCallback, useEffect, useState } from "react";
import { updateUser } from "@/app/actions";
import { DateInput } from "@/components/date-input";
import { Modal } from "@/components/modal";
import { Button, InputText, Select } from "@/components/ui";
import { notify } from "@/lib/toast";

export type EditablePerson = {
  id: number;
  name: string;
  email: string;
  teamId: number | null;
  role: "super_admin" | "member";
  hubstaffUserId: number | null;
  jobTitle: string | null;
  startedOn: string | null;
  isLeader: boolean;
  annualLeaveDays: number;
  phone: string | null;
  birthDate: string | null;
  address: string | null;
  /** The viewer may change their vacation days (not a team lead's own: those are set above them). */
  canSetDays: boolean;
};

type Teams = { id: number; name: string }[];

const field = "flex flex-col gap-1 text-xs font-medium text-muted";

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-4">
      <legend className="mb-3 text-[11px] font-semibold uppercase tracking-wide text-muted">{title}</legend>
      {children}
    </fieldset>
  );
}

/**
 * `full`: a super admin, who changes everything. A team lead changes everything but the email, team, role and Hubstaff
 * id, which they see read-only.
 */
function EditPersonForm({ person, teams, full, onDone }: { person: EditablePerson; teams: Teams; full: boolean; onDone: () => void }) {
  const [state, action, pending] = useActionState(updateUser.bind(null, person.id), null);
  const [startedOn, setStartedOn] = useState(person.startedOn ?? "");
  const [birthDate, setBirthDate] = useState(person.birthDate ?? "");
  const [teamId, setTeamId] = useState(person.teamId === null ? "" : String(person.teamId));
  useEffect(() => {
    if (!state?.ok) return;
    notify({ message: `${person.name} saved` });
    onDone();
  }, [state, onDone, person.name]);
  // A leader who moves to another team (or none) stops leading their team.
  const leavesLead = full && person.isLeader && teamId !== (person.teamId === null ? "" : String(person.teamId));
  const roleLabel = person.isLeader ? "Team lead" : person.role === "super_admin" ? "Super admin" : "Staff";

  return (
    <form action={action} className="space-y-6">
      <Group title="Work">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={field}>
            Name
            <InputText name="name" required autoFocus defaultValue={person.name} className="w-full text-foreground" />
          </label>
          <label className={field}>
            Job title
            <InputText name="jobTitle" defaultValue={person.jobTitle ?? ""} placeholder="Optional" className="w-full text-foreground" />
          </label>
        </div>
        {full ? (
          <>
            <label className={field}>
              Email
              <InputText name="email" type="email" required defaultValue={person.email} className="w-full text-foreground" />
              <span className="font-normal">They sign in with this Google account.</span>
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={field}>
                Team
                <Select name="teamId" value={teamId} onChange={(e) => setTeamId(e.target.value)} className="w-full text-foreground">
                  <option value="">No team</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </label>
              <label className={field}>
                Role
                <Select name="role" defaultValue={person.role} className="w-full text-foreground">
                  <option value="member">Staff</option>
                  <option value="super_admin">Super admin</option>
                </Select>
              </label>
            </div>
            {leavesLead && (
              <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                {person.name} leads their current team. Moving them stops them leading it.
              </p>
            )}
          </>
        ) : (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg bg-foreground/[0.03] px-3 py-2.5 text-sm">
            <div className="col-span-2 min-w-0">
              <dt className="text-xs text-muted">Email</dt>
              <dd className="truncate">{person.email}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Team</dt>
              <dd>{teams.find((t) => t.id === person.teamId)?.name ?? "No team"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Role</dt>
              <dd>{roleLabel}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-muted">Hubstaff user id</dt>
              <dd className="tabular-nums">{person.hubstaffUserId ?? "Not set"}</dd>
            </div>
            <p className="col-span-2 text-xs text-muted">Email, team, role and Hubstaff id are changed by a super admin.</p>
          </dl>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={field}>
            Start date
            <DateInput name="startedOn" value={startedOn} onChange={(e) => setStartedOn(e.target.value)} className="w-full" />
          </label>
          {full && (
            <label className={field}>
              Hubstaff user id
              <InputText
                name="hubstaffUserId"
                inputMode="numeric"
                defaultValue={person.hubstaffUserId ?? ""}
                placeholder="Not set"
                className="w-full tabular-nums text-foreground"
              />
            </label>
          )}
          {person.canSetDays ? (
            <label className={field}>
              Vacation days a year
              <InputText
                name="annualLeaveDays"
                type="number"
                min={0}
                max={365}
                step={0.5}
                required
                defaultValue={String(person.annualLeaveDays)}
                className="w-full tabular-nums text-foreground"
              />
              <span className="font-normal">A single year can be changed on Balances.</span>
            </label>
          ) : (
            <div className={field}>
              Vacation days a year
              <p className="flex h-10 items-center text-sm font-normal text-foreground tabular-nums">{person.annualLeaveDays}</p>
              <span className="font-normal">Your own days are set by your team lead or a super admin.</span>
            </div>
          )}
        </div>
      </Group>

      <Group title="Personal">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={field}>
            Phone
            <InputText name="phone" type="tel" defaultValue={person.phone ?? ""} placeholder="Optional" className="w-full text-foreground" />
          </label>
          <label className={field}>
            Birthday
            <DateInput name="birthDate" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} className="w-full" />
          </label>
        </div>
        <label className={field}>
          Address
          <InputText name="address" defaultValue={person.address ?? ""} placeholder="Optional" className="w-full text-foreground" />
        </label>
      </Group>

      {state && !state.ok && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" severity="secondary" outlined onClick={onDone}>
          Cancel
        </Button>
        <Button disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
      </div>
    </form>
  );
}

/** The edit popup on its own, for a menu that opens it (People's ⋯). */
export function EditPersonDialog({ person, teams, full, onClose }: { person: EditablePerson; teams: Teams; full: boolean; onClose: () => void }) {
  return (
    <Modal title={`Edit ${person.name}`} onClose={onClose}>
      <EditPersonForm person={person} teams={teams} full={full} onDone={onClose} />
    </Modal>
  );
}

/** Pencil: opens the person's details to edit in a popup. */
export function EditPersonButton({ person, teams, full }: { person: EditablePerson; teams: Teams; full: boolean }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <Button size="small" text icon="pi pi-pencil" aria-label={`Edit ${person.name}`} title="Edit" onClick={() => setOpen(true)} />
      {open && (
        <Modal title={`Edit ${person.name}`} onClose={close}>
          <EditPersonForm person={person} teams={teams} full={full} onDone={close} />
        </Modal>
      )}
    </>
  );
}
