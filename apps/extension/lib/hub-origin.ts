export function hubOrigin(input: unknown): string {
  if (typeof input !== "string" || !/^https:\/\/[^/?#\\\s]+\/?$/i.test(input))
    throw new Error(
      "Enter an HTTPS Hub address with no path, query or fragment.",
    );
  const url = new URL(input);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    input.includes("@")
  )
    throw new Error("Enter an HTTPS Hub address without credentials.");
  return url.origin;
}

export function hubHostPattern(origin: string): string {
  return `https://${new URL(hubOrigin(origin)).hostname}/*`;
}
