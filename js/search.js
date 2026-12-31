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

const LANGUAGE = "eng"; // the language to search for

// Optional: a free Google Books key finds more barcodes. Leave it empty to skip Google.
const GOOGLE_BOOKS_KEY = "";

const languageNames = {
  eng: "English", spa: "Spanish", fre: "French", ger: "German",
  ita: "Italian", por: "Portuguese", jpn: "Japanese",
};

function checkResponse(response) {
  if (response.status === 429) throw new Error("the book site is busy. Wait a minute and try again.");
  if (!response.ok) throw new Error("the book site had a problem (" + response.status + ").");
}

async function searchOpenLibrary(q, limit) {
  const params = new URLSearchParams({
    q,
    limit,
    lang: "en",
    fields: "title,author_name,first_publish_year,cover_i,subject,language," +
      "editions,editions.title,editions.language,editions.isbn,editions.cover_i",
  });
  const response = await fetch("https://openlibrary.org/search.json?" + params);
  checkResponse(response);
  return (await response.json()).docs;
}

function makeBook(work, edition) {
  const cover = edition?.cover_i || work.cover_i;
  return {
    title: edition?.title || work.title,
    author: (work.author_name || ["Unknown"]).join(", "),
    year: work.first_publish_year || "",
    isManga: (work.subject || []).some(s => /\bmanga\b/i.test(s)),
    genres: getGenres(work.subject || []),
    coverUrl: cover ? `https://covers.openlibrary.org/b/id/${cover}-M.jpg` : null,
  };
}

// ---------- Search by title, English editions only ----------

async function lookupBook(name) {
  const words = name.replace(/[^\p{L}\p{N}\s']/gu, " ").trim(); // symbols break the search
  if (!words) return [];
  const works = await searchOpenLibrary(`title:(${words}) language:${LANGUAGE}`, 5);

  // Use the English edition's title and cover, not the general record's
  return works.map(work => makeBook(
    work,
    work.editions?.docs?.find(e => e.language?.includes(LANGUAGE))
  ));
}

// ---------- Look up one exact book by its barcode number ----------

// Returns a clean ISBN, or "" if the text isn't a valid one
function readIsbn(text) {
  const code = text.replace(/[\s-]/g, "").toUpperCase();
  if (/^97[89]\d{10}$/.test(code)) {
    const sum = [...code].reduce((total, d, i) => total + d * (i % 2 ? 3 : 1), 0);
    return sum % 10 === 0 ? code : "";
  }
  if (/^\d{9}[\dX]$/.test(code)) {
    const sum = [...code].reduce((total, d, i) => total + (d === "X" ? 10 : d) * (10 - i), 0);
    return sum % 11 === 0 ? code : "";
  }
  return "";
}

// Older books use a 10-digit ISBN, so compare everything as 13 digits
function toIsbn13(isbn) {
  if (isbn.length === 13) return isbn;
  const start = "978" + isbn.slice(0, 9);
  const sum = [...start].reduce((total, d, i) => total + d * (i % 2 ? 3 : 1), 0);
  return start + (10 - sum % 10) % 10;
}

async function lookupIsbn(isbn) {
  const isSame = other => toIsbn13(other) === toIsbn13(isbn);
  let work = null;
  let firstError = null;

  // Try each place in order, and move on if one fails
  const places = [
    async () => {
      [work = null] = await searchOpenLibrary("isbn:" + isbn, 1);
      const edition = work?.editions?.docs?.find(e => (e.isbn || []).some(isSame));
      return edition && { ...makeBook(work, edition), language: edition.language?.[0] || "" };
    },
    () => lookupEdition(isbn, work),
  ];
  if (GOOGLE_BOOKS_KEY) places.push(() => lookupGoogle(isbn, isSame));

  for (const place of places) {
    try {
      const book = await place();
      if (book) return book;
    } catch (error) {
      firstError ||= error;
    }
  }
  if (firstError) throw firstError;
  return null;
}

// Open Library's page for this exact edition
async function lookupEdition(isbn, work) {
  const response = await fetch(
    `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=details`);
  checkResponse(response);
  const edition = (await response.json())["ISBN:" + isbn]?.details;
  if (!edition?.title) return null;

  const book = makeBook(work || {
    author_name: edition.authors?.map(a => a.name),
    first_publish_year: Number((edition.publish_date || "").match(/\d{4}/)?.[0]) || "",
    subject: edition.subjects,
  }, { title: edition.title, cover_i: edition.covers?.find(id => id > 0) });
  return { ...book, language: (edition.languages?.[0]?.key || "").replace("/languages/", "") };
}

async function lookupGoogle(isbn, isSame) {
  const response = await fetch(
    `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}&key=${GOOGLE_BOOKS_KEY}`);
  checkResponse(response);
  const { items = [] } = await response.json();
  const info = items.map(item => item.volumeInfo).find(v =>
    (v.industryIdentifiers || []).some(id => /^ISBN/.test(id.type) && isSame(id.identifier)));
  if (!info) return null;

  const subjects = info.categories || [];
  const languages = { en: "eng", es: "spa", fr: "fre", de: "ger", it: "ita", pt: "por", ja: "jpn" };
  return {
    title: info.title,
    author: (info.authors || ["Unknown"]).join(", "),
    year: Number((info.publishedDate || "").slice(0, 4)) || "",
    isManga: subjects.some(s => /\bmanga\b/i.test(s)),
    genres: getGenres(subjects),
    coverUrl: info.imageLinks?.thumbnail?.replace("http:", "https:") || null,
    language: languages[info.language] || info.language || "",
  };
}
