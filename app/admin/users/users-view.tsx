"use client";

import { Fragment, useCallback, useEffect, useState, useTransition, type FormEvent } from "react";
import { Button, Card, Notice, Spinner } from "@/components/ui";
import { adminErrorMessage, confirmationMatches, filterUsers, type ActionResult, type AdminUser } from "@/lib/admin";
import { getSupabase } from "@/lib/supabase/client";
import { useAdmin } from "../admin-shell";
import { deleteAccount, setAccountDisabled } from "../actions";

const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "–";

export function UsersView({ actionsEnabled }: { actionsEnabled: boolean }) {
  const { userId } = useAdmin();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await getSupabase().rpc("admin_list_users");
    if (error) setLoadError(adminErrorMessage(error));
    else setUsers((data ?? []) as AdminUser[]);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading from an external system
    load();
  }, [load]);

  async function afterAction(r: ActionResult) {
    setResult(r);
    if (r.ok) {
      setDeleting(null);
      await load();
    }
  }

  if (loadError) return <Notice tone="error">{loadError}</Notice>;
  if (!users) return <Spinner />;

  const shown = filterUsers(users, query);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">Users</h1>
          <p className="text-muted">{users.length} accounts. Account details and counts only.</p>
        </div>
        <input
          type="search"
          placeholder="Search name or email"
          aria-label="Search users"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full rounded-xl border border-line bg-white px-4 py-2.5 outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 sm:w-72"
        />
      </div>

      {!actionsEnabled && (
        <Notice>
          Disabling and deleting accounts needs <code>SUPABASE_SECRET_KEY</code> on the server. Add it
          to <code>.env.local</code> and to Vercel&apos;s environment variables (see the README).
        </Notice>
      )}
      {result && <Notice tone={result.ok ? "success" : "error"}>{result.ok ? result.message : result.error}</Notice>}

      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="border-b border-line text-muted">
            <tr>
              <th className="px-4 py-3 font-medium">Person</th>
              <th className="px-4 py-3 font-medium">Joined</th>
              <th className="px-4 py-3 font-medium">Last photo</th>
              <th className="px-4 py-3 font-medium">Journey</th>
              <th className="px-4 py-3 font-medium">Photos</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((u) => (
              <Fragment key={u.id}>
                <tr className={u.status === "disabled" ? "bg-line/30" : undefined}>
                  <td className="px-4 py-3">
                    <p className="font-medium">
                      {u.display_name || <span className="text-muted">No name</span>}
                      {u.is_admin && <span className="ml-2 rounded-full bg-sun/40 px-2 py-0.5 text-xs font-semibold">Admin</span>}
                      {u.id === userId && <span className="ml-2 text-xs text-muted">(you)</span>}
                    </p>
                    <p className="text-muted">{u.email}</p>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">{day(u.created_at)}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{day(u.last_photo_at)}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {!u.onboarded ? (
                      <span className="text-muted">Not set up</span>
                    ) : u.journey_days ? (
                      <>Day {u.journey_days} <span className="text-muted">/ {u.unlock_day}</span></>
                    ) : (
                      <span className="text-muted">No photos yet</span>
                    )}
                  </td>
                  <td className="px-4 py-3">{u.photo_count}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${u.status === "disabled" ? "bg-coral/20 text-danger" : "bg-emerald-50 text-emerald-800"}`}>
                      {u.status === "disabled" ? "Disabled" : "Active"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    {!u.is_admin && u.id !== userId && (
                      <RowActions
                        user={u}
                        enabled={actionsEnabled}
                        onDelete={() => { setResult(null); setDeleting(deleting === u.id ? null : u.id); }}
                        onDone={afterAction}
                      />
                    )}
                  </td>
                </tr>
                {deleting === u.id && (
                  <tr>
                    <td colSpan={7} className="bg-red-50/60 px-4 py-4">
                      <DeleteConfirm user={u} onCancel={() => setDeleting(null)} onDone={afterAction} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
            {shown.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-6 text-center text-muted">No one matches “{query}”.</td></tr>
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function RowActions({
  user,
  enabled,
  onDelete,
  onDone,
}: {
  user: AdminUser;
  enabled: boolean;
  onDelete: () => void;
  onDone: (r: ActionResult) => Promise<void>;
}) {
  const [pending, start] = useTransition();
  const disabled = user.status === "disabled";
  return (
    <span className="inline-flex gap-2">
      <button
        disabled={!enabled || pending}
        onClick={() => start(async () => onDone(await setAccountDisabled(user.id, !disabled)))}
        className="rounded-lg border border-line px-3 py-1.5 hover:bg-accent-soft disabled:opacity-50"
      >
        {pending ? "…" : disabled ? "Enable" : "Disable"}
      </button>
      <button
        disabled={!enabled || pending}
        onClick={onDelete}
        className="rounded-lg border border-danger/40 px-3 py-1.5 text-danger hover:bg-red-50 disabled:opacity-50"
      >
        Delete
      </button>
    </span>
  );
}

function DeleteConfirm({
  user,
  onCancel,
  onDone,
}: {
  user: AdminUser;
  onCancel: () => void;
  onDone: (r: ActionResult) => Promise<void>;
}) {
  const [typed, setTyped] = useState("");
  const [pending, start] = useTransition();
  const matches = confirmationMatches(typed, user.email);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!matches) return;
    start(async () => onDone(await deleteAccount(user.id, typed)));
  }

  return (
    <form onSubmit={submit} className="max-w-xl space-y-3">
      <p className="font-medium text-danger">Delete {user.email} for good?</p>
      <p className="text-muted">
        This removes their account, all {user.photo_count} encrypted photos, their notes and routine.
        It can&apos;t be undone. Type their email to confirm.
      </p>
      <input
        aria-label="Type the account's email to confirm"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        autoComplete="off"
        className="w-full rounded-xl border border-line bg-white px-4 py-2.5 outline-none focus:border-danger"
      />
      <div className="flex gap-2">
        <Button type="submit" variant="danger" disabled={!matches} busy={pending} className="px-4 py-2">
          Delete forever
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel} className="px-4 py-2">Cancel</Button>
      </div>
    </form>
  );
}
