import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
type Tone = "primary" | "plain" | "quiet" | "danger";
type Look = { tone?: Tone; small?: boolean };
const look = ({ tone = "plain", small }: Look, extra?: string) => cx("btn", `btn-${tone}`, small && "btn-sm", extra);

export const Button = ({ tone, small, className, type = "button", ...p }: ComponentProps<"button"> & Look) => <button type={type} className={look({ tone, small }, className)} {...p} />;
export const LinkButton = ({ tone, small, className, ...p }: ComponentProps<typeof Link> & Look) => <Link className={look({ tone, small }, className)} {...p} />;

export function PageHeader({ title, intro, children }: { title: ReactNode; intro?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        <h1 className="title">{title}</h1>
        {intro && <p className="mt-2 max-w-[62ch] text-muted">{intro}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}
export function Section({ title, action, children, className, id }: { title: ReactNode; action?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section className={cx("mt-12 first:mt-0", className)} id={id}>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><h2 className="heading">{title}</h2>{action}</div>
      {children}
    </section>
  );
}
export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return <label className={cx("block", className)}><span className="mb-1.5 block text-sm font-semibold">{label}</span>{children}{hint && <span className="hint mt-1.5 block">{hint}</span>}</label>;
}
export function Check({ label, hint, className, ...p }: ComponentProps<"input"> & { label: ReactNode; hint?: ReactNode }) {
  return <label className={cx("flex min-h-11 items-start gap-3 py-2", className)}><input type="checkbox" className="check mt-0.5" {...p} /><span><span className="block">{label}</span>{hint && <span className="hint block">{hint}</span>}</span></label>;
}
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-line px-6 py-12 text-center"><p className="heading">{title}</p>{children && <p className="mx-auto mt-2 max-w-[48ch] text-muted">{children}</p>}{action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}</div>;
}
/** Errors interrupt a screen reader; confirmations wait their turn. */
export function Note({ tone = "info", children, className }: { tone?: "info" | "error" | "good" | "warn"; children: ReactNode; className?: string }) {
  if (!children) return null;
  const colour = { info: "border-edge", error: "border-danger text-danger", good: "border-good text-good", warn: "border-warn" }[tone];
  return <p role={tone === "error" ? "alert" : "status"} className={cx("border-l-2 pl-3 text-[0.95rem]", colour, className)}>{children}</p>;
}
/** Label and value pairs set as text rather than boxed up as cards. */
export function Facts({ items, className }: { items: [string, ReactNode][]; className?: string }) {
  return <dl className={cx("flex flex-wrap gap-x-10 gap-y-5", className)}>{items.map(([k, v]) => <div key={k}><dt className="hint">{k}</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{v}</dd></div>)}</dl>;
}
export function Tabs({ items, current, label }: { items: { href: string; label: string; key: string; count?: number }[]; current: string; label: string }) {
  return (
    <nav aria-label={label} className="mb-8 border-b">
      <ul className="-mb-px flex gap-1 overflow-x-auto">{items.map((i) => (
        <li key={i.key}><Link href={i.href} scroll={false} aria-current={i.key === current ? "page" : undefined} className={cx("flex min-h-11 items-center gap-2 border-b-2 px-3 whitespace-nowrap", i.key === current ? "border-accent font-semibold" : "border-transparent text-muted hover:text-text")}>{i.label}{i.count ? <span className="hint tabular-nums">{i.count.toLocaleString("en-GB")}</span> : null}</Link></li>
      ))}</ul>
    </nav>
  );
}
export function Meter({ value, label, className }: { value: number; label: string; className?: string }) {
  const p = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return <div role="progressbar" aria-label={label} aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} className={cx("h-1.5 overflow-hidden rounded-full bg-line", className)}><div className="h-full rounded-full bg-accent" style={{ width: `${p}%` }} /></div>;
}
