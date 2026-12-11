import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

export function Logo({ size = "md" }: { size?: "md" | "lg" }) {
  const box = size === "lg" ? "h-11 w-11" : "h-9 w-9";
  const text = size === "lg" ? "text-3xl" : "text-2xl";
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className={cx(box, "grid place-items-center rounded-xl bg-gradient-to-br from-sky to-accent text-white")} aria-hidden>
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4">
          <circle cx="12" cy="12" r="7.5" />
          <path d="M12 4.5v15" />
        </svg>
      </span>
      <span className={cx(text, "font-serif font-bold")}>Glowlog</span>
    </span>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx("rounded-2xl border border-line bg-card p-5 shadow-[0_6px_24px_-14px_rgba(31,58,71,0.18)]", className)}>
      {children}
    </div>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  busy?: boolean;
};

export function Button({ variant = "primary", busy, className, children, disabled, ...rest }: ButtonProps) {
  const styles = {
    primary: "bg-accent text-white hover:bg-accent-dark",
    secondary: "border border-line bg-card text-ink hover:bg-accent-soft",
    ghost: "text-accent underline underline-offset-4 hover:text-accent-dark",
    danger: "bg-danger text-white hover:opacity-90",
  }[variant];
  return (
    <button
      {...rest}
      disabled={disabled || busy}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 font-medium transition disabled:cursor-not-allowed disabled:opacity-60",
        variant === "ghost" && "px-0 py-0",
        styles,
        className,
      )}
    >
      {busy ? "Please wait…" : children}
    </button>
  );
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode; aside?: ReactNode };

export function Field({ label, hint, aside, id, className, ...rest }: FieldProps) {
  const inputId = id ?? rest.name;
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between">
        <label htmlFor={inputId} className="font-medium">
          {label}
        </label>
        {aside}
      </div>
      <input
        id={inputId}
        {...rest}
        className={cx(
          "w-full rounded-xl border border-line bg-white px-4 py-3 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20",
          className,
        )}
      />
      {hint && <p className="text-sm text-muted">{hint}</p>}
    </div>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "error" | "success"; children: ReactNode }) {
  const styles = {
    info: "bg-accent-soft text-ink",
    error: "bg-red-50 text-danger",
    success: "bg-emerald-50 text-emerald-800",
  }[tone];
  return (
    <p role={tone === "error" ? "alert" : "status"} className={cx("rounded-xl px-4 py-3 text-sm", styles)}>
      {children}
    </p>
  );
}

export function CenteredPage({ children }: { children: ReactNode }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-4 py-12">
      <div className="mb-8">
        <Logo size="lg" />
      </div>
      <div className="w-full max-w-md">{children}</div>
    </main>
  );
}

export function Spinner({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex flex-1 items-center justify-center py-24 text-muted" role="status">
      {label}
    </div>
  );
}

export function errorMessage(err: unknown): string {
  if (err && typeof err === "object" && "code" in err && err.code === "user_banned") {
    return "This account has been disabled. Contact support if you think this is a mistake.";
  }
  if (err && typeof err === "object" && "message" in err && typeof err.message === "string") {
    return err.message;
  }
  return "Something went wrong. Please try again.";
}
