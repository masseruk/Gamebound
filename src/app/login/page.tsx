import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { APP_NAME } from "@/lib/brand";
import { currentUser } from "@/lib/session";
import { hasAnyUser } from "@/modules/auth/service";
import { LoginForm } from "./form";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";
export default async function LoginPage() {
  if (!(await hasAnyUser())) redirect("/setup");
  if (await currentUser()) redirect("/");
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 py-12">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon.svg" alt="" width={52} height={52} className="mb-6" />
      <h1 className="title mb-8">{APP_NAME}</h1>
      <LoginForm next="/" />
      <p className="hint mt-8">Forgotten your password? It can be reset from the server. See the deployment guide.</p>
    </main>
  );
}
