/** 伺服器端依使用者選擇（cookie 或 ?icon=）輸出淺奶油底／深霧黑底 iPhone 主畫面圖示。 */
export type IconTheme = "light" | "dark";

export const ICON_COOKIE_NAME = "jujian_icon";
export const TOUCH_ICON_LIGHT = "/hg-apple-touch-icon.png";
export const TOUCH_ICON_DARK = "/hg-apple-touch-icon-dark.png";

function parseCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      return part.slice(eq + 1).trim();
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
  const cookie = parseCookie(request.headers.get("cookie"), ICON_COOKIE_NAME);
  if (cookie === "dark" || cookie === "light") {
    return { theme: cookie, fromQuery: false };
  }
  return { theme: "light", fromQuery: false };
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

export async function withTouchIconHtml(request: Request, response: Response): Promise<Response> {
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("text/html")) {
    return response;
  }

  const headers = new Headers(response.headers);
  const { theme, fromQuery } = resolveIconTheme(request);
  appendVary(headers, "Cookie");
  headers.set("Cache-Control", "private, no-cache");

  if (fromQuery) {
    const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
    headers.append(
      "Set-Cookie",
      `${ICON_COOKIE_NAME}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`,
    );
  }

  if (theme !== "dark") {
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  const html = (await response.text()).replaceAll(TOUCH_ICON_LIGHT, TOUCH_ICON_DARK);
  headers.delete("content-length");
  headers.delete("etag");
  return new Response(html, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
