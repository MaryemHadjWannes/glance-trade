// Build-time configuration (Vite env). Never put secrets here: the bundle is public.

export const config = {
  /** Empty in development: Vite proxies /api to the local Worker. */
  apiUrl: (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '',
  /** Shared app token; identifies the app to the API, it is not a user secret. */
  appToken: (import.meta.env.VITE_APP_TOKEN as string | undefined) ?? '',
  pollMs: 3_000,
} as const
