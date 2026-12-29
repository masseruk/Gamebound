import { APP_NAME } from "@/lib/brand";
import { companion } from "@/lib/companion";
import { env } from "@/lib/env";

export const GET = async (request: Request) => companion(request, async (d) => ({ app: APP_NAME, device: d.name, maxUploadBytes: env.maxUploadBytes }));
