async function lookupManga(name) {
  const response = await fetch("https://graphql.anilist.co", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      query: `query ($name: String) {
        Page(perPage: 5) {
          media(search: $name, type: MANGA, isAdult: false) {
            title { romaji english }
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
    author: m.staff.nodes[0]?.name.full || "Unknown",
    year: m.startDate.year || "",
    genres: m.genres || [],
    volumeTotal: m.volumes || 0, // 0 when it is still releasing
    coverUrl: m.coverImage.large,
  }));
}
