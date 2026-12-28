import { useContext, createContext } from "react";
export type User = { id: string; name: string; email: string; role: string };
export const AuthContext = createContext<{
  user: User | null;
  logout: () => Promise<void>;
}>({ user: null, logout: async () => {} });
export const useAuth = () => useContext(AuthContext);
type Options = { params?: Record<string, string | number> };
async function request<T>(
  method: string,
  url: string,
  body?: unknown,
  options?: Options,
): Promise<{ data: T }> {
  const path = new URL(url, window.location.origin);
  for (const [key, value] of Object.entries(options?.params || {}))
    path.searchParams.set(key, String(value));
  const form = body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: form ? {} : { "Content-Type": "application/json" },
      body:
        body === undefined
          ? undefined
          : form
            ? (body as FormData)
            : JSON.stringify(body),
    });
  } catch {
    throw new Error(
      "We couldn’t connect to Nordway. Your changes are still here. Try again.",
    );
  }
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && !url.startsWith("/api/auth/"))
      window.dispatchEvent(new Event("nordway:session-expired"));
    throw Object.assign(
      new Error(data.error?.message || "Something went wrong."),
      { response: { status: response.status, data } },
    );
  }
  return { data };
}
const client = {
  get: <T>(url: string, options?: Options) =>
    request<T>("GET", url, undefined, options),
  post: <T>(url: string, body?: unknown) => request<T>("POST", url, body),
  put: <T>(url: string, body?: unknown) => request<T>("PUT", url, body),
  del: <T>(url: string, options?: Options) =>
    request<T>("DELETE", url, undefined, options),
};
export function useFetchClient() {
  return client;
}
export default client;
