const libraryBox = document.querySelector("#library");
const searchInput = document.querySelector(".search-input");
const showFilter = document.querySelector("#show-filter");
const genreFilter = document.querySelector("#genre-filter");
const moodFilter = document.querySelector("#mood-filter");
const askDialog = document.querySelector("#ask-dialog");
const askForm = document.querySelector("#ask-form");
const askStatus = document.querySelector("#ask-status");
const suggestForm = document.querySelector("#suggest-form");
const suggestStatus = document.querySelector("#suggest-status");

const NEW_DAYS = 30; // how long a book counts as a new arrival

let person = null; // whose library this is
let books = [];
let askingFor = null;
const asked = new Set(); // books already asked for on this visit

// ---------- Filters ----------

function fillFilter(select, key, allText) {
  const options = [...new Set(books.flatMap(b => b[key]))].sort();
  select.append(new Option(allText, "all"));
  options.forEach(o => select.append(new Option(o, o)));
}

function matchesFilters(book) {
  const text = searchInput.value.trim().toLowerCase();
  return `${book.title} ${book.author}`.toLowerCase().includes(text) &&
    (showFilter.value === "all" || book.available) &&
    (genreFilter.value === "all" || book.genres.includes(genreFilter.value)) &&
    (moodFilter.value === "all" || book.moods.includes(moodFilter.value));
}

// [1, 2, 3, 5] -> "1-3, 5"
function formatVolumes(volumes) {
  const ranges = [];
  [...volumes].sort((a, b) => a - b).forEach(v => {
    const last = ranges.at(-1);
    if (last && v === last[1] + 1) last[1] = v;
    else ranges.push([v, v]);
  });
  return ranges.map(([from, to]) => from === to ? from : `${from}-${to}`).join(", ");
}

// ---------- Draw the page ----------

function showBooks() {
  const visible = books.filter(matchesFilters);
  const owned = visible.filter(b => b.owned);
  const isFiltering = searchInput.value.trim() ||
    [showFilter, genreFilter, moodFilter].some(menu => menu.value !== "all");

  libraryBox.innerHTML = "";

  // These two repeat books from below, so hide them while filtering
  if (!isFiltering) {
    const cutoff = Date.now() - NEW_DAYS * 24 * 60 * 60 * 1000;
    addShelf("New arrivals", owned.filter(b => new Date(b.added_at) > cutoff).slice(0, 5));
    addShelf("Picks", visible.filter(b => b.favorite), true);
  }
  addShelf("Books you can borrow", owned);
  addShelf("Wishlist", visible.filter(b => b.wishlist));

  if (!libraryBox.children.length) {
    libraryBox.append(makeText("p", "empty", books.length ? "No matches" : "No books here yet."));
  }
}

function addShelf(name, shelfBooks, showNotes = false) {
  if (!shelfBooks.length) return;
  const grid = document.createElement("div");
  grid.className = "shelf";
  grid.append(...shelfBooks.map(book => makeCard(book, showNotes)));
  libraryBox.append(makeText("h2", "", `${name} (${shelfBooks.length})`), grid);
}

function makeText(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function makeCard(book, showNotes) {
  const card = document.createElement("div");
  card.className = "book";

  let cover;
  if (book.cover_url) {
    cover = document.createElement("img");
    cover.src = book.cover_url;
    cover.alt = "";
    cover.loading = "lazy";
  } else {
    cover = makeText("div", "", book.title);
  }
  cover.className = "cover";

  card.append(
    cover,
    makeText("h3", "", book.title),
    makeText("p", "", [book.author, book.year].filter(Boolean).join(" · ")),
    makeText("p", "genres", book.genres.join(", "))
  );
  if (book.volumes.length) {
    card.append(makeText("p", "volumes", "Vol. " + formatVolumes(book.volumes)));
  }
  if (book.moods.length) {
    card.append(makeText("p", "moods", book.moods.map(m => "#" + m).join("  ")));
  }
  if (showNotes && book.note) card.append(makeText("p", "note", book.note));

  if (book.owned) {
    const askButton = document.createElement("button");
    askButton.type = "button";
    askButton.className = "ask";
    askButton.disabled = !book.available || asked.has(book.id);
    askButton.textContent = !book.available ? "Borrowed"
      : asked.has(book.id) ? "Asked ✓" : "Ask to borrow";
    askButton.addEventListener("click", () => openAsk(book));
    card.append(askButton);
  }
  return card;
}

// ---------- Ask to borrow ----------

function openAsk(book) {
  askingFor = book;
  askStatus.textContent = "";
  document.querySelector("#ask-title").textContent = "Borrow " + book.title;
  document.querySelector("#ask-message").placeholder =
    book.volumes.length ? "Which volumes? They have " + formatVolumes(book.volumes) : "";
  askDialog.showModal();
}

document.querySelector("#ask-cancel").addEventListener("click", () => askDialog.close());

askForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const sendButton = askForm.querySelector('[type="submit"]');
  const book = askingFor;
  sendButton.disabled = true;

  const { error } = await db.from("requests").insert({
    kind: "borrow",
    book_id: book.id,
    owner_id: person.user_id,
    book_title: book.title.slice(0, 200),
    name: document.querySelector("#ask-name").value.trim(),
    message: document.querySelector("#ask-message").value.trim(),
  });
  sendButton.disabled = false;

  if (error) {
    askStatus.textContent = "That didn't send. Refresh the page and try again.";
    return;
  }
  asked.add(book.id);
  document.querySelector("#ask-message").value = ""; // keep the name for next time
  askDialog.close();
  showBooks();
});

// ---------- Suggest a book ----------

suggestForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const sendButton = suggestForm.querySelector('[type="submit"]');
  sendButton.disabled = true;

  const { error } = await db.from("requests").insert({
    kind: "suggest",
    owner_id: person.user_id,
    book_title: document.querySelector("#suggest-title").value.trim(),
    name: document.querySelector("#suggest-name").value.trim(),
    message: document.querySelector("#suggest-message").value.trim(),
  });
  sendButton.disabled = false;

  suggestStatus.textContent = error
    ? "That didn't send. Try again in a bit."
    : "Sent, thank you!";
  if (!error) suggestForm.reset();
});

// ---------- Start ----------

function setHeader(title, text) {
  document.title = title;
  document.querySelector("#page-title").textContent = title;
  document.querySelector("#page-text").textContent = text;
}

// friends.html shows everyone, friends.html?u=maya shows Maya's library
async function start() {
  const username = new URLSearchParams(location.search).get("u");
  if (!username) return showPeople();

  const { data: profile, error } = await db.from("profiles")
    .select("user_id, display_name").eq("username", username.toLowerCase()).maybeSingle();
  if (error) return setHeader("Something went wrong", "Try again in a bit.");
  if (!profile) return setHeader("Library not found", "Check the link and try again.");

  person = profile;
  const result = await db.from("public_books").select("*")
    .eq("user_id", person.user_id).order("added_at", { ascending: false });
  if (result.error) return setHeader("Something went wrong", "Try again in a bit.");

  setHeader(`${person.display_name}'s bookshelf`, "See something you like? Ask to borrow it.");
  document.querySelector("#suggest-heading").textContent =
    `Suggest a book for ${person.display_name}`;
  document.querySelector("#bookshelf").hidden = false;
  books = result.data;
  fillFilter(genreFilter, "genres", "All genres");
  fillFilter(moodFilter, "moods", "All moods");
  showBooks();
}

async function showPeople() {
  const { data, error } = await db.from("profiles")
    .select("username, display_name").order("display_name");
  if (error) return setHeader("Something went wrong", "Try again in a bit.");

  setHeader("Friends' libraries", data.length ? "Pick someone to see their books." : "No libraries yet.");
  const people = document.querySelector("#people");
  people.hidden = false;
  data.forEach(profile => {
    const link = makeText("a", "person", profile.display_name);
    link.href = "friends.html?u=" + encodeURIComponent(profile.username);
    people.append(link);
  });
}

searchInput.addEventListener("input", showBooks);
[showFilter, genreFilter, moodFilter].forEach(menu => {
  menu.addEventListener("change", showBooks);
});
start();
