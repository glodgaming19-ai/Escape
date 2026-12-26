const production = "https://ljmjxhjummdkqsyvjeaj.supabase.co";

// Never let inherited production variables connect a Vercel preview to live data.
export function permittedDatabase(value?: string, environment?: string) {
  if (!value) return false;
  try {
    const url = new URL(value);
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/"
    )
      return false;
    if (environment === "production") return url.origin === production;
    if (environment === "preview")
      return (
        url.origin !== production &&
        /^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url.origin)
      );
    return !environment || environment === "development";
  } catch {
    return false;
  }
}
