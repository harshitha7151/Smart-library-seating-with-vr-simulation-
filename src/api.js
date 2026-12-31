// The recommended deployment uses the same origin for React, Unity and the API.
// Set at build time only when a separate API origin is deliberately configured.
const apiOrigin = (import.meta.env?.VITE_API_ORIGIN || "").replace(/\/$/, "");

export async function apiRequest(path, options = {}) {
  const response = await fetch(`${apiOrigin}${path}`, {
    ...options,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  if (response.status === 204) return null;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(payload.error || "The request could not be completed."), { status: response.status, code: payload.code });
  return payload;
}
