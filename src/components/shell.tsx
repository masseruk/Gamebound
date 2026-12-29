"use client";
import { Bell, BookOpen, CalendarDays, ChartNoAxesColumn, Gamepad2, History, House, Images, LibraryBig, Menu, PanelLeftClose, PanelLeftOpen, PenLine, Settings, Sparkles, Trophy } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Dialog } from "./dialog";
import { cx } from "./ui";

const NAV = [
  { href: "/", label: "Home", icon: House }, { href: "/month", label: "Game of the Month", short: "Month", icon: Sparkles }, { href: "/library", label: "Library", icon: LibraryBig }, { href: "/playing", label: "Now Playing", icon: Gamepad2 },
  { href: "/journal", label: "Journal", icon: BookOpen }, { href: "/screenshots", label: "Screenshots", icon: Images }, { href: "/calendar", label: "Calendar", icon: CalendarDays }, { href: "/memories", label: "On this day", icon: History },
  { href: "/stats", label: "Statistics", icon: ChartNoAxesColumn }, { href: "/awards", label: "Awards", icon: Trophy }, { href: "/settings", label: "Settings", icon: Settings },
];
const MOBILE = ["/", "/library", "/journal", "/month"];
const isAt = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`) || (href === "/library" && path.startsWith("/games")) || (href === "/stats" && path.startsWith("/year")));

export function Shell({ name, unread, inbox, timer, children }: { name: string; unread: number; inbox: number; timer: ReactNode; children: ReactNode }) {
  const path = usePathname();
  const [narrow, setNarrow] = useState(false);
  const [more, setMore] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the saved choice exists only in the browser
  useEffect(() => { setNarrow(localStorage.getItem("gb-sidebar") === "narrow"); if (window.isSecureContext) navigator.serviceWorker?.register("/sw.js").catch(() => undefined); }, []);
  const toggle = () => { setNarrow(!narrow); localStorage.setItem("gb-sidebar", narrow ? "wide" : "narrow"); };
  const badge = (href: string) => (href === "/screenshots" ? inbox : 0);
  const writing = /^\/(journal\/(new|[^/]+\/edit)|games\/[^/]+\/(edit|review)|settings\/|library\/add)/.test(path);
  const item = (n: (typeof NAV)[number], compact = false) => {
    const on = isAt(path, n.href), count = badge(n.href);
    return <Link href={n.href} onClick={() => setMore(false)} aria-current={on ? "page" : undefined} title={compact ? n.label : undefined} aria-label={compact ? n.label : undefined} className={cx("flex min-h-11 items-center gap-3 rounded-md px-3 transition-colors", compact && "justify-center", on ? "bg-raised font-semibold text-accent" : "text-muted hover:bg-raised/60 hover:text-text")}><n.icon size={20} aria-hidden className="shrink-0" />{!compact && <span className="flex-1">{n.label}</span>}{!compact && count > 0 && <span className="text-sm tabular-nums text-accent">{count}<span className="sr-only"> waiting</span></span>}</Link>;
  };
  return (
    <div className="lg:flex">
      <a href="#main" className="btn btn-primary fixed top-2 left-2 z-50 -translate-y-20 focus:translate-y-0">Skip to content</a>
      <aside className={cx("sticky top-0 hidden h-dvh shrink-0 flex-col overflow-y-auto border-r bg-ground px-3 py-5 lg:flex", narrow ? "w-[4.75rem]" : "w-60")}>
        <div className={cx("mb-6 flex items-center px-2", narrow ? "justify-center" : "justify-between")}>
          <Link href="/" className="flex items-center gap-2.5 font-book text-lg font-semibold">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon.svg" alt="" width={30} height={30} />{!narrow && name}{narrow && <span className="sr-only">{name}</span>}</Link>
        </div>
        <Link href="/journal/new" className="btn btn-primary mb-5" aria-label={narrow ? "Write an entry" : undefined}><PenLine size={18} aria-hidden />{!narrow && "Write an entry"}</Link>
        <nav aria-label="Main" className="flex-1"><ul className="space-y-0.5">{NAV.map((n) => <li key={n.href}>{item(n, narrow)}</li>)}</ul></nav>
        <div className="mt-4 space-y-0.5">
          <Link href="/notifications" aria-label={narrow ? `Notifications${unread ? `, ${unread} unread` : ""}` : undefined} className={cx("flex min-h-11 items-center gap-3 rounded-md px-3 text-muted hover:bg-raised/60 hover:text-text", narrow && "justify-center")}><span className="relative"><Bell size={20} aria-hidden />{unread > 0 && <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-accent" />}</span>{!narrow && <span className="flex-1">Notifications</span>}{!narrow && unread > 0 && <span className="text-sm tabular-nums text-accent">{unread}<span className="sr-only"> unread</span></span>}</Link>
          <button type="button" onClick={toggle} aria-label={narrow ? "Widen the sidebar" : "Narrow the sidebar"} className={cx("flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-muted hover:bg-raised/60 hover:text-text", narrow && "justify-center")}>{narrow ? <PanelLeftOpen size={20} aria-hidden /> : <><PanelLeftClose size={20} aria-hidden />Narrow</>}</button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        {timer}
        <main id="main" tabIndex={-1} className={cx("relative mx-auto w-full max-w-[88rem] px-4 pt-6 outline-none sm:px-8 lg:px-12 lg:pt-10", writing ? "pb-24" : "pb-32 lg:pb-20")}>{children}</main>
      </div>
      {!writing && <Link href="/journal/new" aria-label="Write a journal entry" className="fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 grid size-14 place-items-center rounded-full bg-accent text-accent-ink shadow-[0_6px_20px_rgb(0_0_0/.5)] lg:hidden"><PenLine aria-hidden /></Link>}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t bg-ground pb-[env(safe-area-inset-bottom)] lg:hidden">
        <ul className="grid grid-cols-5">{NAV.filter((n) => MOBILE.includes(n.href)).sort((a, b) => MOBILE.indexOf(a.href) - MOBILE.indexOf(b.href)).map((n) => <li key={n.href}><Link href={n.href} aria-label={n.label} aria-current={isAt(path, n.href) ? "page" : undefined} className={cx("flex min-h-16 flex-col items-center justify-center gap-1 text-xs", isAt(path, n.href) ? "font-semibold text-accent" : "text-muted")}><n.icon size={22} aria-hidden />{n.short ?? n.label}</Link></li>)}
          <li><button type="button" onClick={() => setMore(true)} aria-haspopup="dialog" className="flex min-h-16 w-full flex-col items-center justify-center gap-1 text-xs text-muted"><span className="relative"><Menu size={22} aria-hidden />{unread + inbox > 0 && <span className="absolute -top-0.5 -right-1 size-2.5 rounded-full bg-accent" />}</span>More</button></li></ul>
      </nav>
      <Dialog open={more} onClose={() => setMore(false)} title="More"><ul className="space-y-1">{NAV.filter((n) => !MOBILE.includes(n.href)).map((n) => <li key={n.href}>{item(n)}</li>)}<li><Link href="/notifications" onClick={() => setMore(false)} className="flex min-h-11 items-center gap-3 rounded-md px-3 text-muted"><Bell size={20} aria-hidden /><span className="flex-1">Notifications</span>{unread > 0 && <span className="text-accent">{unread}</span>}</Link></li></ul></Dialog>
    </div>
  );
}
