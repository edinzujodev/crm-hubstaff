"use client";

import { Button, InputText, Select } from "@/components/ui";
import Link from "next/link";
import { useCallback, useState } from "react";
import { resetTwoFactor, setUserBlocked, signOutUser } from "@/app/actions";
import { RowMenu } from "@/components/row-menu";
import { notify } from "@/lib/toast";
import { DataGrid } from "@/components/data-grid";
import { Avatar } from "@/components/avatar";
import { useConfirm } from "@/components/confirm-modal";
import { EditPersonDialog } from "@/components/edit-person-button";

export type Person = {
  id: number;
  name: string;
  email: string;
  teamId: number | null;
  role: "super_admin" | "member";
  hubstaffUserId: number | null;
  isLeader: boolean;
  jobTitle: string | null;
  startedOn: string | null;
  annualLeaveDays: number;
  phone: string | null;
  birthDate: string | null;
  address: string | null;
  /** The viewer may change their vacation days (not a team lead's own). */
  canSetDays: boolean;
  /** Two-step verification (authenticator app) is set up. */
  twoFactor: boolean;
  /** Blocked by a super admin: signed out and can't sign in. */
  blocked: boolean;
  /** The viewer themselves (they can't sign out or block themselves from here). */
  isMe: boolean;
};

/**
 * The ⋯ at the end of a person's row: Edit, and for a super admin also signing them out everywhere and blocking or
 * unblocking their access (not for their own row).
 */
function PersonMenu({
  person,
  teams,
  admin,
}: {
  person: Person;
  teams: Team[];
  admin: boolean;
}) {
  const [ask, confirmModal] = useConfirm();
  const [pending, setPending] = useState(false);
  const [editing, setEditing] = useState(false);
  const close = useCallback(() => setEditing(false), []);
  async function act(fn: () => ReturnType<typeof signOutUser>, done: string) {
    setPending(true);
    const r = await fn();
    setPending(false);
    notify(
      r.ok
        ? { message: done }
        : { message: "Couldn't do that", detail: r.error, tone: "error" },
    );
  }
  const access = admin && !person.isMe;
  return (
    <span className={pending ? "opacity-60" : ""}>
      <RowMenu
        label={`Actions for ${person.name}`}
        items={[
          { label: "Edit", onSelect: () => setEditing(true) },
          ...(!access || person.blocked
            ? []
            : [
                {
                  label: "Sign out everywhere",
                  icon: "pi pi-sign-out",
                  onSelect: async () => {
                    const sure = await ask({
                      title: `Sign ${person.name} out?`,
                      message:
                        "They are signed out on every device. They can sign in again straight away.",
                      confirmLabel: "Sign out",
                      tone: "primary",
                    });
                    if (sure)
                      await act(
                        () => signOutUser(person.id),
                        `${person.name} is signed out`,
                      );
                  },
                },
              ]),
          ...(!access
            ? []
            : [
                person.blocked
                  ? {
                      label: "Unblock",
                      icon: "pi pi-lock-open",
                      onSelect: async () => {
                        const sure = await ask({
                          title: `Unblock ${person.name}?`,
                          message: "They can sign in again.",
                          confirmLabel: "Unblock",
                          tone: "primary",
                        });
                        if (sure)
                          await act(
                            () => setUserBlocked(person.id, false),
                            `${person.name} can sign in again`,
                          );
                      },
                    }
                  : {
                      label: "Block access",
                      icon: "pi pi-ban",
                      danger: true,
                      onSelect: async () => {
                        const sure = await ask({
                          title: `Block ${person.name}?`,
                          message:
                            "They are signed out on every device and can't sign in until you unblock them. Their tasks, time off and history stay as they are.",
                          confirmLabel: "Block",
                        });
                        if (sure)
                          await act(
                            () => setUserBlocked(person.id, true),
                            `${person.name} is blocked`,
                          );
                      },
                    },
              ]),
        ]}
      />
      {editing && (
        <EditPersonDialog
          person={person}
          teams={teams}
          full={admin}
          onClose={close}
        />
      )}
      {confirmModal}
    </span>
  );
}

/** Two-step status, with a reset for a lost phone: they set up the app again at their next sign-in. */
function TwoFactorCell({ person }: { person: Person }) {
  const [pending, setPending] = useState(false);
  const [ask, confirmModal] = useConfirm();
  if (!person.twoFactor)
    return <span className="text-xs text-muted">Not set up</span>;
  return (
    <span className="flex items-center gap-2">
      <span className="flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
        <i className="pi pi-shield text-xs" aria-hidden /> On
      </span>
      <Button
        type="button"
        size="small"
        severity="secondary"
        text
        disabled={pending}
        title="For a lost or new phone: signs them out; they set up the app again at their next sign-in"
        onClick={async () => {
          const sure = await ask({
            title: `Reset two-step verification for ${person.name}?`,
            message:
              "They are signed out and set up their authenticator app again at their next sign-in.",
            confirmLabel: "Reset",
          });
          if (!sure) return;
          setPending(true);
          const r = await resetTwoFactor(person.id);
          setPending(false);
          notify(
            r.ok
              ? { message: `Two-step verification reset for ${person.name}` }
              : {
                  message: "Couldn't reset it",
                  detail: r.error,
                  tone: "error",
                },
          );
        }}
      >
        Reset
      </Button>
      {confirmModal}
    </span>
  );
}

type Team = { id: number; name: string };

/** Everyone the viewer manages, with search and filters. The pencil edits a person in a popup: a super admin everything, a team lead the details of their team's people. */
export function PeopleList({
  people,
  teams,
  admin,
}: {
  people: Person[];
  teams: Team[];
  admin: boolean;
}) {
  const [q, setQ] = useState("");
  const [team, setTeam] = useState("all");
  const [missingId, setMissingId] = useState(false);

  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const needle = q.trim().toLowerCase();
  const shown = people.filter(
    (p) =>
      (!needle ||
        p.name.toLowerCase().includes(needle) ||
        p.email.toLowerCase().includes(needle)) &&
      (team === "all" ||
        (team === "none" ? p.teamId === null : String(p.teamId) === team)) &&
      (!missingId || p.hubstaffUserId === null),
  );
  const missingCount = people.filter((p) => p.hubstaffUserId === null).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3">
        <InputText
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name or email"
          aria-label="Search people"
          className="w-64 max-w-full"
        />
        {teams.length > 1 && (
          <Select
            value={team}
            onChange={(e) => setTeam(e.target.value)}
            aria-label="Filter by team"
            className="w-48"
          >
            <option value="all">All teams</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
            <option value="none">No team</option>
          </Select>
        )}
        {admin && (
          <Button
            type="button"
            size="small"
            rounded
            severity="secondary"
            outlined={!missingId}
            aria-pressed={missingId}
            onClick={() => setMissingId((v) => !v)}
          >
            No Hubstaff id ({missingCount})
          </Button>
        )}
        <span className="ml-auto text-xs text-muted" aria-live="polite">
          {shown.length === people.length
            ? `${people.length} people`
            : `${shown.length} of ${people.length}`}
        </span>
      </div>

      <DataGrid
        flush
        headers={[
          "Person",
          "Team",
          "Role",
          ...(admin ? ["Hubstaff user id", "Two-step"] : []),
        ]}
        empty={
          <>
            No one matches.{" "}
            <Button
              link
              size="small"
              className="p-0"
              onClick={() => {
                setQ("");
                setTeam("all");
                setMissingId(false);
              }}
            >
              Clear filters
            </Button>
          </>
        }
        rows={shown.map((p) => ({
          key: p.id,
          cells: [
            <div key="p" className="flex items-center gap-3">
              <Avatar name={p.name} userId={p.id} />
              <div className="min-w-0">
                <Link
                  href={`/hr/people/${p.id}`}
                  className="font-medium hover:underline"
                  title="Time off, balance and absences"
                >
                  {p.name}
                </Link>
                {p.blocked && (
                  <span className="ml-2 inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400">
                    <i className="pi pi-ban text-[10px]" aria-hidden />
                    Blocked
                  </span>
                )}
                <p className="truncate text-xs text-muted">{p.email}</p>
              </div>
            </div>,
            <span key="t" className={p.teamId === null ? "text-muted" : ""}>
              {teamName.get(p.teamId ?? -1) ?? "No team"}
            </span>,
            <span
              key="r"
              className={
                p.role !== "super_admin" && !p.isLeader ? "text-muted" : ""
              }
            >
              {[
                p.role === "super_admin" && "Super admin",
                p.isLeader && "Team lead",
              ]
                .filter(Boolean)
                .join(", ") || "Staff"}
            </span>,
            ...(admin
              ? [
                  p.hubstaffUserId === null ? (
                    <span
                      key="h"
                      className="text-xs font-medium text-amber-700 dark:text-amber-400"
                    >
                      Not set
                    </span>
                  ) : (
                    <span key="h" className="font-mono tabular-nums">
                      {p.hubstaffUserId}
                    </span>
                  ),
                  <TwoFactorCell key="2fa" person={p} />,
                ]
              : []),
          ],
          actions: <PersonMenu person={p} teams={teams} admin={admin} />,
        }))}
      />
    </div>
  );
}
