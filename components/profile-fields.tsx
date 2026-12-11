"use client";

import { useMemo } from "react";
import { UNLOCK_DAYS, type UnlockDay } from "@/lib/journey";
import { Field } from "./ui";

export type ProfileDefaults = {
  display_name: string;
  timezone: string;
  unlock_day: UnlockDay;
  reminder_time: string | null;
};

/** Name, journey length, timezone and reminder: shared by onboarding and settings. */
export function ProfileFields({ defaults }: { defaults: ProfileDefaults }) {
  const zones = useMemo(() => {
    const all = Intl.supportedValuesOf("timeZone");
    return all.includes(defaults.timezone) ? all : [defaults.timezone, ...all];
  }, [defaults.timezone]);

  return (
    <>
      <Field label="Your name" name="display_name" defaultValue={defaults.display_name} required maxLength={60} />

      <fieldset className="space-y-2">
        <legend className="font-medium">How long until your before &amp; after?</legend>
        <div className="grid grid-cols-3 gap-3">
          {UNLOCK_DAYS.map((d) => (
            <label
              key={d}
              className="cursor-pointer rounded-xl border border-line bg-white px-3 py-3 text-center has-[:checked]:border-accent has-[:checked]:bg-accent-soft"
            >
              <input type="radio" name="unlock_day" value={d} defaultChecked={defaults.unlock_day === d} className="sr-only" />
              <span className="block font-serif text-2xl font-bold">{d}</span>
              <span className="text-sm text-muted">days</span>
            </label>
          ))}
        </div>
        <p className="text-sm text-muted">You can change this later. Your photos aren&apos;t affected.</p>
      </fieldset>

      <div className="space-y-2">
        <label htmlFor="timezone" className="font-medium">Timezone</label>
        <select
          id="timezone"
          name="timezone"
          defaultValue={defaults.timezone}
          className="w-full rounded-xl border border-line bg-white px-4 py-3"
        >
          {zones.map((z) => (
            <option key={z} value={z}>{z.replaceAll("_", " ")}</option>
          ))}
        </select>
        <p className="text-sm text-muted">Decides when your day starts and ends.</p>
      </div>

      <Field
        label="Daily reminder email (optional)"
        name="reminder_time"
        type="time"
        defaultValue={defaults.reminder_time?.slice(0, 5) ?? ""}
        hint="We'll email you at this time if you haven't taken today's photo. Leave empty for no reminders."
      />
    </>
  );
}

export function readProfileFields(form: FormData) {
  const unlock = Number(form.get("unlock_day"));
  return {
    display_name: String(form.get("display_name") ?? "").trim(),
    timezone: String(form.get("timezone") ?? "UTC"),
    unlock_day: (UNLOCK_DAYS.includes(unlock as UnlockDay) ? unlock : 15) as UnlockDay,
    reminder_time: String(form.get("reminder_time") ?? "") || null,
  };
}
