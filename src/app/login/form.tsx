"use client";
import { login } from "@/app/actions/auth";
import { Button, Field, Note } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { useRouter } from "next/navigation";

export function LoginForm({ next }: { next: string }) {
  const router = useRouter(), a = useAction(login, { onDone: () => router.replace(next) });
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); a.run({ username: String(d.get("username")), password: String(d.get("password")) }); }}>
      <Field label="User name"><input name="username" className="field" autoComplete="username" autoCapitalize="none" required autoFocus /></Field>
      <Field label="Password"><input name="password" type="password" className="field" autoComplete="current-password" required /></Field>
      {a.error && <Note tone="error">{a.error.text}</Note>}
      <Button type="submit" tone="primary" className="w-full" disabled={a.pending}>{a.pending ? "Signing in" : "Sign in"}</Button>
    </form>
  );
}
