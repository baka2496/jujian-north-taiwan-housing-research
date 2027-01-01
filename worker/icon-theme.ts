/** 依 cookie 或 ?icon= 決定 iPhone 主畫面圖示（淺奶油底／深霧黑底），全程串流不緩衝 SSR HTML。 */
export type IconTheme = "light" | "dark";

export const ICON_COOKIE_NAME = "jujian_icon";
export const ICON_HEADER_NAME = "x-jujian-icon";
export const TOUCH_ICON_LIGHT = "/hg-apple-touch-icon.png";
export const TOUCH_ICON_DARK = "/hg-apple-touch-icon-dark.png";

export function parseIconCookie(header: string | null): IconTheme | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === ICON_COOKIE_NAME) {
      const value = part.slice(eq + 1).trim();
      return value === "dark" || value === "light" ? value : null;
    }
  }
  return null;
}

export function resolveIconTheme(request: Request): { theme: IconTheme; fromQuery: boolean } {
  const url = new URL(request.url);
  const query = url.searchParams.get("icon");
  if (query === "dark" || query === "light") {
    return { theme: query, fromQuery: true };
  }
  const cookie = parseIconCookie(request.headers.get("cookie"));
  if (cookie) {
    return { theme: cookie, fromQuery: false };
  }
  return { theme: "light", fromQuery: false };
}

export function resolveIconThemeFromHeaders(headers: { get(name: string): string | null }): IconTheme {
  const explicit = headers.get(ICON_HEADER_NAME);
  if (explicit === "dark" || explicit === "light") return explicit;
  return parseIconCookie(headers.get("cookie")) ?? "light";
}

/** 僅在網址帶 ?icon= 時將選擇寫入內部標頭給 RootLayout，並清掉外部偽造的同名標頭。 */
export function withIconRequestHeader(request: Request): { request: Request; theme: IconTheme; fromQuery: boolean } {
  const { theme, fromQuery } = resolveIconTheme(request);
  if (!fromQuery && !request.headers.has(ICON_HEADER_NAME)) {
    return { request, theme, fromQuery };
  }
  const headers = new Headers(request.headers);
  if (fromQuery) headers.set(ICON_HEADER_NAME, theme);
  else headers.delete(ICON_HEADER_NAME);
  return { request: new Request(request, { headers }), theme, fromQuery };
}

function appendVary(headers: Headers, value: string) {
  const existing = headers.get("vary");
  if (!existing) {
    headers.set("Vary", value);
    return;
  }
  const parts = existing.split(",").map((part) => part.trim().toLowerCase());
  if (!parts.includes(value.toLowerCase())) {
    headers.set("Vary", `${existing}, ${value}`);
  }
}

/** 直接串流透傳 SSR HTML 回應（不可呼叫 response.text() 緩衝整份 4MB HTML，以免觸發 Cloudflare Error 1102）。 */
export function withIconResponseHeaders(
  request: Request,
  response: Response,
  resolved: { theme: IconTheme; fromQuery: boolean },
): Response {
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("text/html")) {
    return response;
  }

  const headers = new Headers(response.headers);
  appendVary(headers, "Cookie");
  headers.set("Cache-Control", "private, no-cache");

  if (resolved.fromQuery) {
    const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
    headers.append(
      "Set-Cookie",
      `${ICON_COOKIE_NAME}=${resolved.theme}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`,
    );
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
