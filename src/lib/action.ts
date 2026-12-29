import "server-only";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { UserError } from "./errors";
import { log } from "./log";
import { requireUser, type SessionUser } from "./session";

export type Result<T = unknown> = { ok: true; data: T } | { ok: false; error: string; code?: string };

/** Every server action goes through here: it authenticates, validates, and turns expected problems into messages. */
export async function run<S extends z.ZodType, T>(
  schema: S, input: unknown, fn: (user: SessionUser, data: z.output<S>) => Promise<T>, options: { refresh?: boolean } = {},
): Promise<Result<T>> {
  try {
    const user = await requireUser();
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return { ok: false, error: `${issue.path.length ? `${issue.path.join(" ")}: ` : ""}${issue.message}`, code: "validation" };
    }
    const data = await fn(user, parsed.data);
    if (options.refresh !== false) revalidatePath("/", "layout");
    return { ok: true, data };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof UserError) return { ok: false, error: error.message, code: error.code };
    log.error("Action failed", error);
    return { ok: false, error: "Something went wrong on the server. Nothing was changed; the details are in the server log." };
  }
}

export const uuid = z.uuid();
export const none = z.unknown();
