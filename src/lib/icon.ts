/** Achievement icons are fetched and cached by the server, so the browser never contacts Steam. */
export const remoteIcon = (url: string) => `/api/icon?u=${encodeURIComponent(url)}`;
