import type { VerifiedVideo } from "../ir/types.js";

const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

/**
 * Verifies a YouTube video ID against YouTube's official oEmbed endpoint.
 * Returns null if the video is unavailable, private, or the request times out.
 */
export async function verifyYouTubeVideo(
  videoId: string,
  timeoutMs = 4500,
  fetchImpl: typeof fetch = fetch
): Promise<VerifiedVideo | null> {
  if (!VIDEO_ID_RE.test(videoId)) return null;
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(oembedUrl, { signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as { title?: unknown; author_name?: unknown };
    const title = typeof data.title === "string" ? data.title.trim() : "";
    const author = typeof data.author_name === "string" ? data.author_name.trim() : "YouTube";
    if (!title) return null;
    return {
      videoId,
      title,
      author,
      url: watchUrl,
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Searches YouTube for educational videos matching a query (no API key required)
 * and verifies every candidate via YouTube's official oEmbed endpoint.
 * Gracefully returns [] on timeout or network failure so generation is never blocked.
 */
export async function findVerifiedYouTubeVideos(
  query: string,
  maxResults = 2,
  timeoutMs = 5000,
  fetchImpl: typeof fetch = fetch
): Promise<VerifiedVideo[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery || maxResults <= 0) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let candidateIds: string[] = [];

  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
      `${cleanQuery} explained`
    )}`;
    const res = await fetchImpl(searchUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
      },
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const html = await res.text();
    const seen = new Set<string>();
    for (const match of html.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g)) {
      const id = match[1];
      if (!seen.has(id)) {
        seen.add(id);
        candidateIds.push(id);
        if (candidateIds.length >= maxResults + 3) break;
      }
    }
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }

  if (candidateIds.length === 0) return [];

  const verified = await Promise.all(
    candidateIds.map((id) => verifyYouTubeVideo(id, Math.min(timeoutMs, 3500), fetchImpl))
  );
  return verified.filter((v): v is VerifiedVideo => v !== null).slice(0, maxResults);
}
