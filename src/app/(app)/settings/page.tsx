import type { Metadata } from "next";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { APP_NAME } from "@/lib/brand";
import { requireUser } from "@/lib/session";
import { SECTIONS } from "@/lib/settings-sections";
import pkg from "../../../../package.json";

export const metadata: Metadata = { title: "Settings" };
export default async function Settings() {
  await requireUser();
  return <><PageHeader title="Settings" /><ul className="max-w-3xl divide-y border-y">{Object.entries(SECTIONS).map(([k, [title, about]]) => <li key={k}><Link href={`/settings/${k}`} className="group flex items-center gap-4 py-4"><span className="flex-1"><span className="font-semibold group-hover:text-accent">{title}</span><span className="block text-muted">{about}</span></span><ChevronRight size={20} aria-hidden className="text-muted" /></Link></li>)}</ul><p className="hint mt-6">{APP_NAME} {pkg.version}</p></>;
}
