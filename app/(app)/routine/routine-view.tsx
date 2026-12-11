"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button, Card, Notice, Spinner, errorMessage } from "@/components/ui";
import {
  MAX_ITEM_NAME,
  PERIODS,
  addRoutineItem,
  listRoutine,
  removeRoutineItem,
  renameRoutineItem,
  reorderRoutine,
  validItemName,
  type Period,
  type RoutineItem,
} from "@/lib/journal";
import { getSupabase } from "@/lib/supabase/client";
import { useApp } from "../app-shell";

const TITLES: Record<Period, string> = { morning: "Morning", evening: "Evening" };
const SUGGESTIONS: Record<Period, string[]> = {
  morning: ["Cleanser", "Vitamin C serum", "Moisturiser", "Sunscreen"],
  evening: ["Makeup remover", "Cleanser", "Treatment serum", "Night cream"],
};

export function RoutineView() {
  const { user } = useApp();
  const [items, setItems] = useState<RoutineItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listRoutine(getSupabase(), user.id).then(
      (list) => !cancelled && setItems(list),
      (err) => !cancelled && setError(errorMessage(err)),
    );
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  /** Runs a change, showing errors and reloading from the database if it fails. */
  async function run(change: () => Promise<void>) {
    setError(null);
    try {
      await change();
    } catch (err) {
      setError(errorMessage(err));
      setItems(await listRoutine(getSupabase(), user.id).catch(() => items));
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-3xl font-bold">My routine</h1>
        <p className="mt-1 text-sm text-muted">
          List the products you use, in the order you apply them. You&apos;ll tick them off each day on the Today page.
        </p>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {items === null ? (
        !error && <Spinner />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          {PERIODS.map((period) => (
            <PeriodCard
              key={period}
              period={period}
              items={items.filter((i) => i.period === period)}
              onAdd={(name) =>
                run(async () => {
                  const position = items.filter((i) => i.period === period).length;
                  const item = await addRoutineItem(getSupabase(), { userId: user.id, period, name, position });
                  setItems((prev) => [...(prev ?? []), item]);
                })
              }
              onRename={(id, name) =>
                run(async () => {
                  await renameRoutineItem(getSupabase(), id, name);
                  setItems((prev) => prev?.map((i) => (i.id === id ? { ...i, name: validItemName(name) } : i)) ?? null);
                })
              }
              onRemove={(id) =>
                run(async () => {
                  await removeRoutineItem(getSupabase(), id);
                  setItems((prev) => prev?.filter((i) => i.id !== id) ?? null);
                })
              }
              onReorder={(ordered) =>
                run(async () => {
                  const positioned = ordered.map((i, position) => ({ ...i, position }));
                  setItems((prev) => [...(prev ?? []).filter((i) => i.period !== period), ...positioned]);
                  await reorderRoutine(getSupabase(), positioned);
                })
              }
            />
          ))}
        </div>
      )}
      <p className="text-sm text-muted">
        Removing a step doesn&apos;t change past days: anything you ticked before stays in your history.
      </p>
    </div>
  );
}

type PeriodCardProps = {
  period: Period;
  items: RoutineItem[];
  onAdd: (name: string) => Promise<void>;
  onRename: (id: string, name: string) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  onReorder: (ordered: RoutineItem[]) => Promise<void>;
};

function PeriodCard({ period, items, onAdd, onRename, onRemove, onReorder }: PeriodCardProps) {
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const sorted = [...items].sort((a, b) => a.position - b.position);
  const unused = SUGGESTIONS[period].filter((s) => !items.some((i) => i.name.toLowerCase() === s.toLowerCase()));

  async function add(value: string) {
    if (!value.trim()) return;
    setAdding(true);
    await onAdd(value);
    setAdding(false);
    setName("");
  }

  function move(index: number, by: -1 | 1) {
    const next = [...sorted];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    void onReorder(next);
  }

  return (
    <Card>
      <h2 className="text-xl font-bold">{TITLES[period]}</h2>

      {sorted.length === 0 ? (
        <p className="mt-3 text-sm text-muted">No steps yet.</p>
      ) : (
        <ol className="mt-3 divide-y divide-line">
          {sorted.map((item, index) => (
            <ItemRow
              key={item.id}
              item={item}
              index={index}
              isFirst={index === 0}
              isLast={index === sorted.length - 1}
              onMove={(by) => move(index, by)}
              onRename={(value) => onRename(item.id, value)}
              onRemove={() => onRemove(item.id)}
            />
          ))}
        </ol>
      )}

      <form
        className="mt-4 flex gap-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void add(name);
        }}
      >
        <label htmlFor={`add-${period}`} className="sr-only">
          Add a {period} step
        </label>
        <input
          id={`add-${period}`}
          value={name}
          maxLength={MAX_ITEM_NAME}
          onChange={(e) => setName(e.target.value)}
          placeholder={`Add a ${period} step`}
          className="min-w-0 flex-1 rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/20"
        />
        <Button type="submit" className="px-4 py-2 text-sm" busy={adding} disabled={!name.trim()}>
          Add
        </Button>
      </form>

      {unused.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {unused.map((s) => (
            <button
              key={s}
              type="button"
              disabled={adding}
              onClick={() => void add(s)}
              className="rounded-full border border-line px-2.5 py-1 text-xs text-muted hover:border-accent hover:text-ink"
            >
              + {s}
            </button>
          ))}
        </div>
      )}
    </Card>
  );
}

type ItemRowProps = {
  item: RoutineItem;
  index: number;
  isFirst: boolean;
  isLast: boolean;
  onMove: (by: -1 | 1) => void;
  onRename: (name: string) => Promise<void>;
  onRemove: () => Promise<void>;
};

function ItemRow({ item, index, isFirst, isLast, onMove, onRename, onRemove }: ItemRowProps) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(item.name);

  async function save() {
    if (value.trim() && value.trim() !== item.name) await onRename(value);
    setEditing(false);
  }

  const iconButton = "grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-accent-soft hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent";

  return (
    <li className="flex items-center gap-3 py-2 text-sm">
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-medium">
        {index + 1}
      </span>
      {editing ? (
        <form
          className="flex min-w-0 flex-1 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <input
            autoFocus
            aria-label="Step name"
            value={value}
            maxLength={MAX_ITEM_NAME}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setValue(item.name);
                setEditing(false);
              }
            }}
            className="min-w-0 flex-1 rounded-lg border border-line bg-white px-3 py-1.5 outline-none focus:border-accent"
          />
          <Button type="submit" className="px-3 py-1.5">Save</Button>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => {
            setValue(item.name);
            setEditing(true);
          }}
          className="min-w-0 flex-1 truncate text-left hover:text-accent"
          title="Rename"
        >
          {item.name}
        </button>
      )}
      {!editing && (
        <div className="flex shrink-0 items-center">
          <button type="button" className={iconButton} disabled={isFirst} onClick={() => onMove(-1)} aria-label={`Move ${item.name} up`}>
            ↑
          </button>
          <button type="button" className={iconButton} disabled={isLast} onClick={() => onMove(1)} aria-label={`Move ${item.name} down`}>
            ↓
          </button>
          <button type="button" className={iconButton} onClick={() => void onRemove()} aria-label={`Remove ${item.name}`}>
            ✕
          </button>
        </div>
      )}
    </li>
  );
}
