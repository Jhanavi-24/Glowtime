"use client";

import { MIN_PASSCODE_LENGTH, passcodeProblem } from "@/lib/crypto/keys";
import { Field } from "./ui";

/** New passcode + confirmation. Returns the passcode or a problem via `validateNewPasscode`. */
export function NewPasscodeFields({ label = "Photo passcode" }: { label?: string }) {
  return (
    <>
      <Field
        label={label}
        name="passcode"
        type="password"
        autoComplete="new-password"
        minLength={MIN_PASSCODE_LENGTH}
        required
        hint={`At least ${MIN_PASSCODE_LENGTH} characters. Use something different from your login password.`}
      />
      <Field label="Repeat passcode" name="passcodeConfirm" type="password" autoComplete="new-password" required />
    </>
  );
}

export function validateNewPasscode(form: FormData): { passcode: string } | { problem: string } {
  const passcode = String(form.get("passcode") ?? "");
  if (passcode !== String(form.get("passcodeConfirm") ?? "")) return { problem: "The passcodes don't match." };
  const problem = passcodeProblem(passcode);
  return problem ? { problem } : { passcode };
}
