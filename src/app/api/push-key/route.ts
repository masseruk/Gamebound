import { api, json } from "@/lib/api";
import { vapidKeys } from "@/modules/notifications/service";

export const GET = async (request: Request) => api(request, async () => json({ key: vapidKeys().publicKey }));
