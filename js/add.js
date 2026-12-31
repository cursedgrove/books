const addForm = document.querySelector("#add-form");
const addInput = document.querySelector("#add-input");
const addStatus = document.querySelector("#add-status");
const resultsBox = document.querySelector("#results");

let savedBooks = [];

// ---------- Saved library ----------

function isSaved(book) {
  return savedBooks.some(b =>
    b.title === book.title &&
    b.author === book.author &&
    b.year === book.year &&
    b.type === book.type
  );
}

// ---------- Search ----------

// Open Library has manga too, so compare it with the AniList results
function matchesManga(book, mangaList) {
  const title = book.title.toLowerCase();
  const japaneseAuthor = /[\u3040-\u30ff\u4e00-\u9fff]/.test(book.author);

  return mangaList.some(m =>
    title.startsWith(m.title.toLowerCase()) &&
    (japaneseAuthor || book.author.includes(m.author))
  );
}

addForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = addInput.value.trim();
  if (!name) return;
  if (readIsbn(name)) return showIsbn(readIsbn(name));

  resultsBox.innerHTML = "";
  addStatus.textContent = "Searching...";

  // Run both searches at the same time
  const [books, manga] = await Promise.allSettled([
    lookupBook(name),
    lookupManga(name),
  ]);

  const mangaList = manga.value || [];
  const all = [
    ...mangaList.map(b => ({ ...b, type: "Manga" })),
    ...(books.value || []).map(b => ({
      ...b,
      type: b.isManga || matchesManga(b, mangaList) ? "Manga" : "Book",
      ...(hasJapanese(b.title) ? getEnglish(b, mangaList) : {}),
    })),
  ];

  const failed = [books, manga].some(r => r.status === "rejected");
  addStatus.textContent =
    (all.length ? `${all.length} results` : "Nothing found") +
    (failed ? " (one or more searches failed)" : "");

  resultsBox.innerHTML = "";
  all.forEach(showResult);
});

// ---------- Result cards ----------

function showResult(book) {
  const card = document.createElement("div");
  card.className = "result";

  if (book.coverUrl) {
    const img = document.createElement("img");
    img.src = book.coverUrl;
    img.alt = "";
    card.append(img);
  }

  const info = document.createElement("div");
  info.className = "result-info";

  const title = document.createElement("h3");
  title.textContent = book.title;

  const details = document.createElement("p");
  details.textContent = [book.author, book.year].filter(Boolean).join(" · ");

  const badge = document.createElement("span");
  badge.className = "badge " + book.type.toLowerCase();
  badge.textContent = book.type;

  info.append(title, details, badge);

  const addButton = document.createElement("button");
  addButton.textContent = isSaved(book) ? "Added" : "Add";
  addButton.disabled = isSaved(book);

  addButton.addEventListener("click", async () => {
    addButton.disabled = true;
    addButton.textContent = "Saving...";

    const { error } = await db.from("books").insert({ data: book });
    if (error) {
      addButton.disabled = false;
      addButton.textContent = "Add";
      alert("Couldn't save that book: " + error.message);
      return;
    }
    savedBooks.push(book);
    addButton.textContent = "Added";
  });

  card.append(info, addButton);
  resultsBox.append(card);
}

// ---------- Start ----------

async function start() {
  const { data: { session } } = await db.auth.getSession();
  if (!session) {
    location.href = "index.html"; // sign in there first
    return;
  }

  const { data, error } = await db.from("books").select("data");
  if (error) {
    addStatus.textContent = "Couldn't load your library: " + error.message;
    return;
  }
  savedBooks = data.map(row => row.data);

  // Opened from a friend's suggestion: search for it right away
  const suggested = new URLSearchParams(location.search).get("q");
  if (suggested) {
    addInput.value = suggested;
    addForm.requestSubmit();
  }
}

start();
