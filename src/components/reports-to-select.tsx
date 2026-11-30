"use client";

import { Select } from "@/components/ui";
import { useState, useTransition } from "react";
import { setParentTeam } from "@/app/actions";

/** The team lead above this team's lead: approves their time off and reviews their own tasks. Saved as that leader's team. */
export function ReportsToSelect({
  teamId,
  value,
  teams,
}: {
  teamId: number;
  value: number | null;
  teams: { id: number; name: string; leaderName: string | null }[];
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <Select
        aria-label="Team lead of the team lead"
        className="w-auto text-sm"
        defaultValue={value ?? ""}
        disabled={pending}
        onChange={(e) =>
          start(async () => {
            const res = await setParentTeam(teamId, e.target.value ? Number(e.target.value) : null);
            setError(res.ok ? null : (res.error ?? "Something went wrong"));
          })
        }
      >
        <option value="">Nobody (a super admin approves their time off)</option>
        {teams
          .filter((t) => t.id !== teamId && t.leaderName)
          .map((t) => (
            <option key={t.id} value={t.id}>
              {t.leaderName} (leader of {t.name})
            </option>
          ))}
      </Select>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
