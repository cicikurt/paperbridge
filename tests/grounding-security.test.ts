import { describe, expect, it } from "vitest";
import {
  suggestionDocument,
  MEASUREMENT_SANDBOX,
  SUGGESTIONS_SANDBOX,
} from "../apps/extension/lib/public-suggestions";
import { normalizePublicResult } from "../apps/extension/lib/public-result";

const link =
  '<a href="https://www.google.com/search?q=public" target="_blank" rel="noopener noreferrer">Public search</a>';
const redirect =
  "https://vertexaisearch.cloud.google.com/grounding-api-redirect/test_token-123=";
describe("grounding untrusted markup boundary", () => {
  it("preserves accepted markup verbatim under a denying CSP", () => {
    const html = `<style>.chip{color:blue}</style><div class="chip">${link}</div>`;
    const result = suggestionDocument(html)!;
    expect(result.endsWith(html)).toBe(true);
    expect(result).toContain("script-src 'none'");
    expect(result).toContain("connect-src 'none'");
    expect(result).toContain("img-src 'none'");
    expect(MEASUREMENT_SANDBOX).toBe("allow-same-origin");
    expect(SUGGESTIONS_SANDBOX.split(" ")).not.toContain("allow-same-origin");
    expect(SUGGESTIONS_SANDBOX.split(" ")).not.toContain("allow-scripts");
  });
  it("preserves SVG circle geometry and a Google Grounding suggestion redirect", () => {
    const html = `<div><svg><circle cx="-0.5" cy="0" r="2.5"/></svg><a href="${redirect}" target="_blank">Public search</a></div>`;
    expect(suggestionDocument(html)?.endsWith(html)).toBe(true);
  });
  it.each([
    '<style>@import url("https://evil.test/style.css");</style>',
    '<div style="background-image:url(https://evil.test/image)">Remote</div>',
    '<script>parent.secret="stolen"</script>',
    '<div onclick="alert(1)">event</div>',
    "<svg><foreignObject><div>nested</div></foreignObject></svg>",
    '<svg><animate attributeName="href" values="javascript:alert(1)"></animate></svg>',
    '<circle cx="1" cy="1" r="1"></circle>',
    '<svg><path cx="1"></path></svg>',
    '<svg><circle cx="1e999" cy="1" r="1"/></svg>',
    '<svg><circle cx="1" cy="1" r="-1"/></svg>',
    '<svg><circle cx="1" cy="1" r="50%"/></svg>',
    '<svg><circle cx="1" cy="1" r="1" onload="alert(1)"/></svg>',
    '<meta http-equiv="refresh" content="0;url=https://evil.test">',
    '<base href="https://evil.test">',
    '<link rel="stylesheet" href="https://evil.test/style.css">',
    '<iframe srcdoc="secret"></iframe>',
    '<form action="https://evil.test"><input name="secret"></form>',
    '<a href="https://www.google.com" ping="https://evil.test">ping</a>',
  ])("rejects active or navigational markup: %s", (markup) => {
    expect(suggestionDocument(link + markup)).toBeUndefined();
  });
  it.each([
    "javascript:alert(1)",
    "data:text/html,hello",
    "https://user:pass@google.com/",
    "https://google.com.evil.test/",
    "//google.com/search",
    "https://www.google.com/url?q=https://evil.test",
    "https://www.google.com:8443/search?q=public",
    "https://vertexaisearch.cloud.google.com/search?q=public",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/nested/token",
    "https://vertexaisearch.cloud.google.com.evil.test/grounding-api-redirect/token",
    redirect.replace("https:", "http:"),
    redirect.replace("https://", "https://user@"),
    redirect.replace("cloud.google.com/", "cloud.google.com:8443/"),
    `${redirect}?url=https://evil.test`,
    `${redirect}#fragment`,
  ])("rejects suggestion URL %s", (url) => {
    expect(
      suggestionDocument(`<a href="${url}" target="_blank">Search</a>`),
    ).toBeUndefined();
  });
  it("rejects explicit opener retention and keeps missing targets in new tabs", () => {
    expect(
      suggestionDocument(
        '<a href="https://www.google.com/search?q=public" target="_blank" rel="opener">Search</a>',
      ),
    ).toBeUndefined();
    const result = suggestionDocument(
      '<a href="https://www.google.com/search?q=public">Search</a>',
    );
    expect(result).toContain('<base target="_blank">');
  });
  it.each([
    "<style>@keyframes grow { to {height:99999px} } div {animation:grow 10s}</style>",
    '<div style="transition:height 10s">Changing</div>',
  ])("rejects style that can invalidate the measured layout: %s", (style) => {
    expect(suggestionDocument(style + link)).toBeUndefined();
  });
  it.each([undefined, null, {}, [], 17, "", "x".repeat(100001)])(
    "rejects invalid markup input %#",
    (html) => {
      expect(suggestionDocument(html)).toBeUndefined();
    },
  );
});

describe("grounding metadata does not become active content", () => {
  const metadata = (uri: unknown) => ({
    groundingChunks: [{ web: { uri, title: "<script>alert(1)</script>" } }],
    groundingSupports: [
      {
        segment: { startIndex: 0, endIndex: 4, text: "Safe" },
        groundingChunkIndices: [0],
      },
    ],
  });
  it.each([
    "javascript:alert(1)",
    "data:text/html,secret",
    "https://user:password@example.test",
    {},
    null,
    5,
  ])("withholds malformed or unsafe source %#", (uri) => {
    expect(normalizePublicResult("Safe", metadata(uri)).kind).toBe("withheld");
  });
  it.each([
    { groundingChunks: {} },
    { groundingChunks: [null], groundingSupports: [{}] },
    { groundingChunks: [], groundingSupports: {} },
  ])("does not throw for malformed metadata %#", (value) => {
    expect(normalizePublicResult("Safe", value).kind).toBe("withheld");
  });
});
