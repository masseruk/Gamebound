import type { Metadata } from "next";
import Link from "next/link";
import { LibraryBrowser } from "@/components/library-browser";
import { LibraryFilterBar } from "@/components/library-filters";
import { Empty, LinkButton, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { plural } from "@/lib/format";
import { activeFilterCount, libraryFiltersSchema, toQuery } from "@/modules/library/filters";
import { browse, facets, listPresets, reviewQueueCount } from "@/modules/library/service";
import { listSuggestions } from "@/modules/library/duplicates";

export const metadata: Metadata = { title: "Library" };
export default async function Library({ searchParams }: { searchParams: Promise<Record<string, string | string[]>> }) {
  const user = await requireUser(), f = libraryFiltersSchema.parse(await searchParams), a = user.settings.appearance;
  const [result, choices, presets, review, duplicates] = await Promise.all([browse(user.id, f, user.settings), facets(user.id), listPresets(user.id, "library"), reviewQueueCount(user.id), listSuggestions(user.id, 50)]);
  const view = f.view ?? a.libraryView, size = f.size ?? a.coverSize, page = (n: number) => `/library${toQuery({ ...f, page: n })}`, filtered = activeFilterCount(f) > 0 || !!f.q;
  return <>
    <PageHeader title="Library" intro={review + duplicates.length > 0 ? <>{review > 0 && <Link className="link" href="/library/review">{plural(review, "game")} to confirm</Link>}{review > 0 && duplicates.length > 0 && " and "}{duplicates.length > 0 && <Link className="link" href="/library/duplicates">{plural(duplicates.length, "possible duplicate")}{duplicates.length === 50 ? " or more" : ""}</Link>}</> : undefined}>
      <LinkButton href="/library/genres">Genres</LinkButton><LinkButton href="/library/collections">Collections</LinkButton><LinkButton href="/library/add" tone="primary">Add a game</LinkButton></PageHeader>
    <LibraryFilterBar filters={f} facets={choices} presets={presets.map((p) => ({ id: p.id, name: p.name, query: toQuery(libraryFiltersSchema.parse(p.filters)) }))} view={view} size={size} total={result.total} />
    {result.items.length ? <LibraryBrowser items={result.items} view={view} size={size} collections={choices.collections} genres={choices.genres.map((g) => g.value)} />
      : filtered ? <Empty title="No games match" action={<LinkButton href="/library">Clear everything</LinkButton>}>Try fewer filters or a shorter search.</Empty>
      : <Empty title="Your library is empty" action={<><LinkButton href="/settings/integrations" tone="primary">Connect a library</LinkButton><LinkButton href="/library/add">Add a game by hand</LinkButton></>}>Connect Steam or RomM, import a file, or add games yourself.</Empty>}
    {result.pages > 1 && <nav aria-label="Pages" className="mt-10 flex items-center justify-center gap-2">{result.page > 1 ? <LinkButton href={page(result.page - 1)}>Previous</LinkButton> : <span className="w-24" />}<span className="px-3 text-muted tabular-nums">Page {result.page} of {result.pages}</span>{result.page < result.pages ? <LinkButton href={page(result.page + 1)}>Next</LinkButton> : <span className="w-24" />}</nav>}
  </>;
}
