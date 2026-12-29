"use client";
import { useEffect, useState } from "react";
import { cx } from "./ui";

/** Marks beside the story: where you are, and a way to jump. Left and right arrow keys move between chapters. */
export function Chapters({ items }: { items: { id: string; title: string }[] }) {
  const [at, setAt] = useState(items[0]?.id);
  useEffect(() => {
    const seen = new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) setAt(e.target.id); }, { rootMargin: "-45% 0px -45% 0px" });
    items.forEach((i) => { const n = document.getElementById(i.id); if (n) seen.observe(n); });
    return () => seen.disconnect();
  }, [items]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.key !== "ArrowRight" && e.key !== "ArrowLeft") || e.altKey || e.metaKey || e.ctrlKey || (e.target as HTMLElement).closest("input,textarea,select,[contenteditable]")) return;
      const n = items.findIndex((i) => i.id === at) + (e.key === "ArrowRight" ? 1 : -1);
      if (items[n]) { document.getElementById(items[n].id)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [items, at]);
  return <nav aria-label="Chapters" className="fixed top-1/2 right-3 z-20 hidden -translate-y-1/2 md:block"><ol>{items.map((i) => <li key={i.id}><a href={`#${i.id}`} aria-current={at === i.id ? "true" : undefined} className="group flex h-7 items-center justify-end gap-3"><span className={cx("rounded bg-ground/85 px-2 text-sm opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100", at === i.id && "text-accent")}>{i.title}</span><span className={cx("h-0.5 rounded-full transition-all", at === i.id ? "w-7 bg-accent" : "w-3.5 bg-edge group-hover:w-5")} /></a></li>)}</ol></nav>;
}
