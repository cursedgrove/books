// Matches Open Library's messy subjects to a short genre list
const genreWords = {
  "Action": /\baction\b/i,
  "Adventure": /\badventure/i,
  "Biography": /\b(auto)?biography\b/i,
  "Comedy": /\b(comedy|humor|humorous)\b/i,
  "Fantasy": /\bfantasy\b/i,
  "Horror": /\bhorror\b/i,
  "Mystery": /\b(mystery|detective)\b/i,
  "Romance": /\b(romance|love stories)\b/i,
  "Sci-Fi": /\b(science fiction|sci-fi)\b/i,
  "Thriller": /\b(thriller|suspense)/i,
};

function getGenres(subjects) {
  return Object.keys(genreWords).filter(genre =>
    subjects.some(s => genreWords[genre].test(s))
  );
}

function lookupBook(name) {
  return searchOpenLibrary({ title: name, limit: 5 });
}

function lookupIsbn(isbn) {
  return searchOpenLibrary({ isbn, limit: 1 });
}

async function searchOpenLibrary(search) {
  const params = new URLSearchParams({
    ...search,
    fields: "title,author_name,first_publish_year,cover_i,subject",
  });
  const response = await fetch("https://openlibrary.org/search.json?" + params);
  if (!response.ok) throw new Error("Lookup failed: " + response.status);
  const data = await response.json();

  return data.docs.map(b => ({
    title: b.title,
    author: (b.author_name || ["Unknown"]).join(", "),
    year: b.first_publish_year || "",
    isManga: (b.subject || []).some(s => /\bmanga\b/i.test(s)),
    genres: getGenres(b.subject || []),
    coverUrl: b.cover_i
      ? `https://covers.openlibrary.org/b/id/${b.cover_i}-M.jpg`
      : null,
  }));
}
