"use client";
import { Button, Empty } from "@/components/ui";
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <div className="mx-auto max-w-2xl px-4 py-24"><Empty title="This page could not be loaded" action={<Button tone="primary" onClick={reset}>Try again</Button>}>Your data is unaffected. If it keeps happening, look in the server log{error.digest ? ` for ${error.digest}` : ""}.</Empty></div>;
}
