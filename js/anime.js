async function lookupManga(name) {
  const response = await fetch("https://graphql.anilist.co", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      query: `query ($name: String) {
        Page(perPage: 5) {
          media(search: $name, type: MANGA, isAdult: false) {
            title { romaji english native }
            startDate { year }
            genres
            volumes
            coverImage { large }
            staff(perPage: 1, sort: RELEVANCE) {
              nodes { name { full } }
            }
          }
        }
      }`,
      variables: { name }
    })
  });
  if (!response.ok) throw new Error("Manga lookup failed: " + response.status);
  const result = await response.json();

  return result.data.Page.media.map(m => ({
    title: m.title.english || m.title.romaji,
    nativeTitle: m.title.native || "",
    author: m.staff.nodes[0]?.name.full || "Unknown",
    year: m.startDate.year || "",
    genres: m.genres || [],
    volumeTotal: m.volumes || 0, // 0 when it is still releasing
    coverUrl: m.coverImage.large,
  }));
}

// ---------- Japanese titles to English ----------

function hasJapanese(text) {
  return /[\u3040-\u30ff\u4e00-\u9fff]/.test(text);
}

// "鬼滅の刃 8" -> { name: "鬼滅の刃", volume: 8 }
function splitVolume(title) {
  const match = title.trim().match(/^(.*?)[\s,(]*(?:vol\.?|第)?\s*(\d{1,3})\s*[巻)]*$/i);
  return match?.[1] ? { name: match[1].trim(), volume: Number(match[2]) } : { name: title.trim(), volume: 0 };
}

// Find the series in a list from AniList. Spin-offs have longer names, so take the shortest
function matchNative(name, mangaList) {
  return mangaList
    .filter(m => m.nativeTitle?.startsWith(name))
    .sort((a, b) => a.nativeTitle.length - b.nativeTitle.length)[0];
}

// The changes that turn a Japanese record into an English one, or null
function getEnglish(book, mangaList) {
  const { name, volume } = splitVolume(book.title);
  const manga = matchNative(name, mangaList);
  if (!manga || hasJapanese(manga.title)) return null;

  const oneVolume = volume && !book.volumes?.length; // not a card with a volume picker
  return {
    title: oneVolume ? `${manga.title}, Vol. ${volume}` : manga.title,
    author: manga.author,
    genres: manga.genres.length ? manga.genres : book.genres || [],
    type: "Manga",
    ...(oneVolume ? { volume } : {}),
  };
}
