const loginForm = document.querySelector("#login");
const loginError = document.querySelector("#login-error");
const profileForm = document.querySelector("#profile");
const profileError = document.querySelector("#profile-error");
const app = document.querySelector("#app");
const importBox = document.querySelector("#import-box");
const requestsBox = document.querySelector("#requests");
const libraryBox = document.querySelector("#library");
const librarySearch = document.querySelector(".search-input");
const typeFilter = document.querySelector("#type-filter");
const genreFilter = document.querySelector("#genre-filter");
const moodFilter = document.querySelector("#mood-filter");
const showFilter = document.querySelector("#show-filter");
const sortBy = document.querySelector("#sort-by");

const defaultShelves = [
  { id: "reading", name: "Reading" },
  { id: "want", name: "Want to read" },
  { id: "finished", name: "Finished" },
  { id: "wishlist", name: "Wishlist" },
];

let myProfile = null;
let library = [];
let customShelves = [];
let requests = [];
let cards = new Map(); // remembers which card belongs to which book

// What is open or closed on the page right now
const openStacks = new Set();
const openCards = new Set();
const closedShelves = new Set(JSON.parse(localStorage.getItem("closed-shelves") || "[]"));

// ---------- Saving to the database ----------

let saving = Promise.resolve(); // saves run one at a time, in order

function save(makeQuery) {
  saving = saving.then(async () => {
    const { error } = await makeQuery();
    if (error) {
      alert("That change didn't save: " + error.message);
      await loadEverything(); // go back to what is really saved
    }
  });
  return saving;
}

// Change a book, redraw the page, and save it
function updateBook(book, changes) {
  Object.assign(book, changes);
  showLibrary();
  const { id, ...data } = structuredClone(book);
  return save(() => db.from("books").update({ data }).eq("id", id));
}

function removeBook(book) {
  if (!confirm(`Remove "${book.title}" and its lending history?`)) return;
  library = library.filter(b => b !== book);
  requests = requests.filter(r => r.book_id !== book.id);
  showRequests();
  showLibrary();
  save(() => db.from("books").delete().eq("id", book.id));
}

async function loadEverything() {
  const [books, shelves, asks] = await Promise.all([
    db.from("books").select("id, data").order("created_at"),
    db.from("shelves").select("id, name").order("created_at"),
    db.from("requests").select("*").order("created_at"),
  ]);
  const error = books.error || shelves.error || asks.error;
  if (error) {
    libraryBox.textContent = "Couldn't load your library: " + error.message;
    return;
  }
  library = books.data.map(row => ({ ...row.data, id: row.id }));
  customShelves = shelves.data;
  requests = asks.data;
  showEnglish();
  showRequests();
  showLibrary();
}

// ---------- Books saved in this browser before the database ----------

function getOldBooks() {
  return JSON.parse(localStorage.getItem("library") || "[]");
}

function showImport() {
  const count = getOldBooks().length;
  importBox.hidden = !count;
  document.querySelector("#import-text").textContent =
    `${count} book(s) are saved only in this browser. Upload them to this library?`;
}

async function importOldBooks(event) {
  const importButton = event.currentTarget;
  importButton.disabled = true;

  const oldBooks = getOldBooks();
  const oldShelves = JSON.parse(localStorage.getItem("shelves") || "[]");
  const now = Date.now();

  let error = null;
  if (oldShelves.length) {
    ({ error } = await db.from("shelves").upsert(oldShelves));
  }
  if (!error) {
    ({ error } = await db.from("books").insert(oldBooks.map((book, i) => ({
      data: book,
      created_at: book.addedAt || new Date(now - (oldBooks.length - i) * 1000).toISOString(),
    }))));
  }
  importButton.disabled = false;
  if (error) {
    alert("Upload failed, nothing was lost: " + error.message);
    return;
  }

  // Keep a copy in the browser, just in case
  localStorage.setItem("library-backup", JSON.stringify(oldBooks));
  localStorage.removeItem("library");
  localStorage.removeItem("shelves");
  showImport();
  await loadEverything();
}

// ---------- Switch Japanese titles to English ----------

const englishBox = document.querySelector("#english-box");
const englishText = document.querySelector("#english-text");
const englishButton = document.querySelector("#english-button");

function showEnglish() {
  const count = library.filter(b => hasJapanese(b.title)).length;
  englishBox.hidden = !count;
  englishText.textContent = count === 1
    ? "1 book has a Japanese title."
    : `${count} books have Japanese titles.`;
}

englishButton.addEventListener("click", async () => {
  englishButton.disabled = true;
  englishText.textContent = "Looking up the English titles...";

  const books = library.filter(b => hasJapanese(b.title));
  const series = new Map(); // look up each series only once
  const missed = [];
  for (const book of books) {
    const { name } = splitVolume(book.title);
    if (!series.has(name)) series.set(name, await lookupManga(name).catch(() => []));
    const english = getEnglish(book, series.get(name));
    if (english) await updateBook(book, english);
    else missed.push(book.title);
  }

  englishButton.disabled = false;
  showEnglish();
  if (missed.length) englishText.textContent = "Couldn't find English titles for: " + missed.join(", ");
});

// ---------- Fix a title or cover by hand ----------

function editTitle(book) {
  const title = (prompt("Title:", book.title) || "").trim();
  if (title) updateBook(book, { title });
}

// Swap between the saved cover and the series cover from AniList
async function switchCover(book) {
  if (book.oldCoverUrl !== undefined) {
    const { oldCoverUrl } = book;
    delete book.oldCoverUrl;
    updateBook(book, { coverUrl: oldCoverUrl });
    return;
  }
  const name = getSeries(book).toLowerCase();
  const results = await lookupManga(name).catch(() => []);
  const manga = results.find(m => m.title.toLowerCase().startsWith(name));
  if (!manga?.coverUrl) {
    alert("Couldn't find a series cover for this one.");
    return;
  }
  updateBook(book, { coverUrl: manga.coverUrl, oldCoverUrl: book.coverUrl || null });
}

// ---------- Requests from friends ----------

function showRequests() {
  requestsBox.innerHTML = "";
  if (!requests.length) return;

  const heading = document.createElement("h2");
  heading.textContent = `From friends (${requests.length})`;
  requestsBox.append(heading);

  requests.forEach(request => {
    const row = document.createElement("div");
    row.className = "request";

    const text = document.createElement("p");
    const book = library.find(b => b.id === request.book_id);
    text.textContent = request.kind === "borrow"
      ? `${request.name} wants to borrow ${book ? book.title : "a book"}`
      : `${request.name} suggests ${request.book_title}`;
    row.append(text);

    if (request.message) {
      const message = document.createElement("p");
      message.className = "request-message";
      message.textContent = `"${request.message}"`;
      row.append(message);
    }

    if (request.kind === "borrow" && book) {
      const lend = makeButton(book.lentTo ? "Already lent out" : "Lend it", "", () => {
        lendTo(book, request.name);
        dismissRequest(request);
      });
      lend.disabled = Boolean(book.lentTo) || !book.owned;
      row.append(lend);
    }
    if (request.kind === "suggest") {
      row.append(makeButton("Find it", "", () => {
        location.href = "add.html?q=" + encodeURIComponent(request.book_title);
      }));
    }
    row.append(makeButton("Dismiss", "", () => dismissRequest(request)));
    requestsBox.append(row);
  });
}

function dismissRequest(request) {
  requests = requests.filter(r => r !== request);
  showRequests();
  save(() => db.from("requests").delete().eq("id", request.id));
}

// ---------- Shelves ----------

function getShelves() {
  return [...defaultShelves, ...customShelves];
}

// Books with no shelf, or a deleted shelf, go on "Want to read"
function getStatus(book) {
  return getShelves().some(s => s.id === book.status) ? book.status : "want";
}

function addShelf() {
  const name = (prompt("Name of the new shelf:") || "").trim().slice(0, 60);
  if (!name) return;

  if (getShelves().some(s => s.name.toLowerCase() === name.toLowerCase())) {
    alert("You already have a shelf with that name.");
    return;
  }
  const shelf = { id: "custom-" + Date.now(), name };
  customShelves.push(shelf);
  showLibrary();
  save(() => db.from("shelves").insert(shelf));
}

function deleteShelf(shelf) {
  if (!confirm(`Delete "${shelf.name}"? Its books move to Want to read.`)) return;

  customShelves = customShelves.filter(s => s !== shelf);
  showLibrary();
  save(() => db.from("shelves").delete().eq("id", shelf.id));
}

// ---------- Filter and sort ----------

// List only the genres or moods that are in the library
function updateListFilter(select, key, allText) {
  const selected = select.value;
  const options = [...new Set(library.flatMap(b => b[key] || []))].sort();

  select.innerHTML = "";
  select.append(new Option(allText, "all"));
  options.forEach(o => select.append(new Option(o, o)));
  select.value = options.includes(selected) ? selected : "all";
}

function matchesList(select, list) {
  return select.value === "all" || (list || []).includes(select.value);
}

function matchesShow(book) {
  if (showFilter.value === "favorite") return Boolean(book.favorite);
  if (showFilter.value === "owned") return Boolean(book.owned);
  if (showFilter.value === "not-owned") return !book.owned;
  if (showFilter.value === "lent") return Boolean(book.lentTo);
  return true;
}

function getVisibleBooks() {
  const text = librarySearch.value.trim().toLowerCase();

  const books = library.filter(book =>
    `${book.title} ${book.author}`.toLowerCase().includes(text) &&
    (typeFilter.value === "all" || (book.type || "Book") === typeFilter.value) &&
    matchesList(genreFilter, book.genres) &&
    matchesList(moodFilter, book.moods) &&
    matchesShow(book)
  );

  if (sortBy.value === "newest") return books.reverse();
  return books.sort((a, b) => a[sortBy.value].localeCompare(b[sortBy.value]));
}

// ---------- Random pick ----------

function pickRandom() {
  const choices = getVisibleBooks().filter(b => getStatus(b) === "want");
  if (!choices.length) {
    alert("Nothing on Want to read matches your filters.");
    return;
  }

  const book = choices[Math.floor(Math.random() * choices.length)];
  closedShelves.delete("want"); // make sure the book can be seen
  openStacks.add(stackKey("want", book));
  showLibrary();
  const card = cards.get(book);
  card.scrollIntoView({ behavior: "smooth", block: "center" });
  card.classList.add("picked");
  setTimeout(() => card.classList.remove("picked"), 3000);
}

// ---------- Lending ----------

function lendTo(book, name) {
  const entry = { name, lentOn: new Date().toISOString(), returnedOn: "" };
  updateBook(book, { lentTo: name, history: [...(book.history || []), entry] });
  showRequests();
}

function lendBook(book) {
  const name = (prompt("Who is borrowing it?") || "").trim();
  if (name) lendTo(book, name);
}

function returnBook(book) {
  const history = (book.history || []).map(entry =>
    entry.returnedOn ? entry : { ...entry, returnedOn: new Date().toISOString() }
  );
  updateBook(book, { lentTo: "", history });
  showRequests();
}

function formatDate(date) {
  return date ? new Date(date).toLocaleDateString() : "now";
}

function makeHistory(book) {
  const box = document.createElement("details");
  box.className = "history";

  const summary = document.createElement("summary");
  summary.textContent = `History (${book.history.length})`;

  const list = document.createElement("ul");
  [...book.history].reverse().forEach(entry => {
    const item = document.createElement("li");
    item.textContent =
      `${entry.name}: ${formatDate(entry.lentOn)} to ${formatDate(entry.returnedOn)}`;
    list.append(item);
  });

  box.append(summary, list);
  return box;
}

// ---------- Mood tags ----------

function editMoods(book) {
  const text = prompt(
    'Mood tags, separated by commas (like "cozy, made me cry"):',
    (book.moods || []).join(", ")
  );
  if (text === null) return;

  const moods = text.split(",").map(m => m.trim().toLowerCase()).filter(Boolean);
  updateBook(book, { moods: [...new Set(moods)] });
}

// ---------- Series ----------

// "Attack On Titan, Vol. 1" and "Attack on Titan: No Regrets" -> "Attack on Titan"
function getSeries(book) {
  if (book.series) return book.series;
  const name = book.title
    .replace(/[\s,(\-]*\b(vol(ume)?\.?|book|part)\s*\d+.*$/i, "")
    .split(":")[0]
    .replace(book.volume ? new RegExp(`\\s+${book.volume}$`) : "", "") // "Demon Slayer 3"
    .trim();
  return name || book.title;
}

// The volume number, for a book that is one volume of a series
function getVolume(book) {
  if (book.volume) return book.volume;
  const match = book.title.match(/\b(?:vol(?:ume)?\.?|book|part)\s*(\d+)/i);
  return match ? Number(match[1]) : 0;
}

function stackKey(shelfId, book) {
  return shelfId + "|" + getSeries(book).toLowerCase();
}

function editSeries(book) {
  const name = prompt(
    "Series name. Books with the same name are stacked together. Leave it empty to go back to automatic:",
    getSeries(book)
  );
  if (name !== null) updateBook(book, { series: name.trim() });
}

// Turn a shelf's books into single cards and series stacks
function makeShelfItems(shelfId, books) {
  if (librarySearch.value.trim()) return books.map(makeCard); // searching: show every match

  const groups = new Map();
  books.forEach(book => {
    const key = stackKey(shelfId, book);
    groups.set(key, [...(groups.get(key) || []), book]);
  });

  return [...groups].map(([key, group]) => {
    if (group.length === 1) return makeCard(group[0]);
    // Volumes in order first, then everything else by year
    group.sort((a, b) =>
      (getVolume(a) || Infinity) - (getVolume(b) || Infinity) || a.year - b.year);
    return openStacks.has(key) ? makeOpenStack(key, group) : makeStack(key, group);
  });
}

function makeStack(key, group) {
  const name = getSeries(group[0]);
  const stack = makeButton("", "stack", () => {
    openStacks.add(key);
    showLibrary();
  });
  const lent = group.filter(b => b.lentTo).length;
  stack.append(
    makeCover(group.find(b => b.coverUrl) || group[0]),
    makeText("strong", "", name),
    makeText("span", "stack-count", `${group.length} books${lent ? `, ${lent} lent out` : ""}`)
  );
  return stack;
}

function makeOpenStack(key, group) {
  const box = document.createElement("div");
  box.className = "open-stack";

  const heading = makeText("h3", "", `${getSeries(group[0])} (${group.length})`);
  const volumes = [...new Set(group.map(getVolume).filter(Boolean))];
  const missing = volumes.length > 1 ? getMissing(volumes) : [];
  if (missing.length) {
    heading.append(makeText("span", "missing", "Missing vol. " + formatVolumes(missing)));
  }
  heading.append(makeButton("Close", "delete-shelf", () => {
    openStacks.delete(key);
    showLibrary();
  }));

  const grid = document.createElement("div");
  grid.className = "shelf";
  grid.append(...group.map(makeCard));
  box.append(heading, grid);
  return box;
}

// ---------- Manga volumes ----------

const MAX_VOLUMES = 300;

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

// Volumes not owned yet, up to the total (or the highest one owned)
function getMissing(volumes, total) {
  const end = Math.max(total || 0, ...volumes);
  return Array.from({ length: end }, (_, i) => i + 1).filter(v => !volumes.includes(v));
}

function setVolume(book) {
  const text = prompt("Which volume is this? Leave it empty for none:", getVolume(book) || "");
  if (text === null) return;
  const volume = Number(text.trim() || 0);
  if (!Number.isInteger(volume) || volume < 0) {
    alert("Type a whole number, like 3.");
    return;
  }
  updateBook(book, { volume });
}

// The pop-up where you tap the volumes you own
function openVolumes(book) {
  let owned = [...(book.volumes || [])];
  let total = book.volumeTotal || Math.max(10, ...owned);

  const dialog = document.createElement("dialog");
  dialog.className = "volume-dialog";
  dialog.setAttribute("aria-label", "Volumes of " + book.title);

  const summary = makeText("p", "volume-summary", "");
  const grid = document.createElement("div");
  grid.className = "volume-grid";

  const label = makeText("label", "", "How many volumes are there? ");
  const totalInput = document.createElement("input");
  totalInput.type = "number";
  totalInput.min = 1;
  totalInput.max = MAX_VOLUMES;
  totalInput.value = total;
  label.append(totalInput);

  function drawSummary() {
    const missing = getMissing(owned, total);
    summary.textContent = `You own ${owned.length} of ${total}` +
      (owned.length && missing.length ? `. Missing: ${formatVolumes(missing)}` : "");
  }

  function drawGrid() {
    grid.innerHTML = "";
    for (let v = 1; v <= total; v++) {
      const volumeButton = makeButton(v, "", () => {
        owned = owned.includes(v) ? owned.filter(o => o !== v) : [...owned, v];
        volumeButton.setAttribute("aria-pressed", owned.includes(v));
        drawSummary();
      });
      volumeButton.setAttribute("aria-label", "Volume " + v);
      volumeButton.setAttribute("aria-pressed", owned.includes(v));
      grid.append(volumeButton);
    }
    drawSummary();
  }

  totalInput.addEventListener("change", () => {
    const highest = Math.max(1, ...owned); // never hide a volume you own
    const typed = Math.floor(Number(totalInput.value)) || highest;
    total = Math.min(MAX_VOLUMES, Math.max(highest, typed));
    totalInput.value = total;
    drawGrid();
  });

  const actions = document.createElement("div");
  actions.className = "volume-actions";
  actions.append(
    makeButton("Select all", "", () => {
      owned = Array.from({ length: total }, (_, i) => i + 1);
      drawGrid();
    }),
    makeButton("Clear", "", () => {
      owned = [];
      drawGrid();
    }),
    makeButton("Cancel", "", () => dialog.close()),
    makeButton("Save", "volume-save", () => {
      const changes = { volumes: owned.sort((a, b) => a - b), volumeTotal: total };
      if (owned.length && !book.owned) {
        changes.owned = true;
        if (getStatus(book) === "wishlist") changes.status = "want";
      }
      dialog.close();
      updateBook(book, changes);
    })
  );

  dialog.append(makeText("h2", "", book.title), summary, grid, label, actions);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  drawGrid();
  dialog.showModal();
}

// ---------- Draw the page ----------

function showLibrary() {
  updateListFilter(genreFilter, "genres", "All genres");
  updateListFilter(moodFilter, "moods", "All moods");
  const books = getVisibleBooks();
  libraryBox.innerHTML = "";
  cards = new Map();

  if (!books.length) {
    const message = document.createElement("p");
    message.className = "empty";
    message.textContent = library.length
      ? "No matches"
      : "No books yet. Go to Add books to get started.";
    libraryBox.append(message);
    return;
  }

  getShelves().forEach(shelf => {
    const shelfBooks = books.filter(b => getStatus(b) === shelf.id);
    const isCustom = customShelves.includes(shelf);
    if (!shelfBooks.length && !isCustom) return; // hide empty default shelves

    const isClosed = closedShelves.has(shelf.id) && !librarySearch.value.trim();
    const heading = document.createElement("h2");
    const toggle = makeButton(
      `${isClosed ? "▸" : "▾"} ${shelf.name} (${shelfBooks.length})`, "shelf-toggle",
      () => {
        if (!closedShelves.delete(shelf.id)) closedShelves.add(shelf.id);
        localStorage.setItem("closed-shelves", JSON.stringify([...closedShelves]));
        showLibrary();
      }
    );
    toggle.setAttribute("aria-expanded", !isClosed);
    heading.append(toggle);
    if (isCustom) {
      heading.append(makeButton("Delete shelf", "delete-shelf", () => deleteShelf(shelf)));
    }

    libraryBox.append(heading);
    if (isClosed) return;

    const grid = document.createElement("div");
    grid.className = "shelf";
    grid.append(...makeShelfItems(shelf.id, shelfBooks));
    libraryBox.append(grid);
  });
}

// Small helpers for the parts of a card
function makeButton(text, className, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  button.className = className;
  button.addEventListener("click", onClick);
  return button;
}

function makeText(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

// Cover, or a gray box with the title if there isn't one
function makeCover(book) {
  const cover = book.coverUrl
    ? document.createElement("img")
    : makeText("div", "", book.title);
  if (book.coverUrl) {
    cover.src = book.coverUrl;
    cover.alt = "";
  }
  cover.className = "cover";
  return cover;
}

function makeCard(book) {
  const card = document.createElement("div");
  card.className = "book";
  cards.set(book, card);

  // Favorite heart
  const heart = makeButton(book.favorite ? "♥" : "♡", "heart", () => {
    updateBook(book, { favorite: !book.favorite });
  });
  heart.setAttribute("aria-label", "Favorite " + book.title);
  heart.setAttribute("aria-pressed", Boolean(book.favorite));

  const title = makeText("h3", "", book.title);
  title.title = book.title; // full title on hover

  const type = book.type || "Book";
  const parts = [
    makeCover(book),
    heart,
    title,
    makeText("p", "", [book.author, book.year].filter(Boolean).join(" · ")),
    makeText("p", "genres", (book.genres || []).join(", ")),
    makeText("span", "badge type-" + type.toLowerCase(),
      getVolume(book) ? `${type} · Vol. ${getVolume(book)}` : type),
  ];

  if (book.moods?.length) {
    parts.push(makeText("p", "moods", book.moods.map(m => "#" + m).join("  ")));
  }
  if (book.volumes?.length) {
    const missing = getMissing(book.volumes, book.volumeTotal);
    parts.push(makeText("p", "volumes", "Vol. " + formatVolumes(book.volumes)));
    parts.push(makeText("p", missing.length ? "missing" : "complete",
      missing.length ? "Missing " + formatVolumes(missing) : "Complete ✓"));
  }
  if (book.favorite && book.note) parts.push(makeText("p", "note", book.note));
  if (book.lentTo) parts.push(makeText("p", "lent-to", "Lent to " + book.lentTo));

  // Everything you can change goes inside "Manage"
  const manage = document.createElement("details");
  manage.className = "manage";
  manage.open = openCards.has(book.id);
  manage.addEventListener("toggle", () => {
    if (manage.open) openCards.add(book.id);
    else openCards.delete(book.id);
  });
  const controls = [makeText("summary", "", "Manage")];

  // Shelf picker. Owned books can't go on the wishlist
  const statusSelect = document.createElement("select");
  statusSelect.setAttribute("aria-label", "Shelf for " + book.title);
  getShelves().forEach(shelf => {
    const option = new Option(shelf.name, shelf.id);
    option.disabled = shelf.id === "wishlist" && Boolean(book.owned);
    statusSelect.append(option);
  });
  statusSelect.value = getStatus(book);
  statusSelect.addEventListener("change", () => {
    updateBook(book, { status: statusSelect.value });
  });

  // Owned or not. Getting a wishlist book moves it to Want to read
  const ownedButton = makeButton(
    book.owned ? "✓ Owned" : "Not owned",
    book.owned ? "owned is-owned" : "owned",
    () => {
      const status = getStatus(book) === "wishlist" ? "want" : getStatus(book);
      updateBook(book, { owned: !book.owned, status });
      showRequests();
    }
  );
  ownedButton.disabled = Boolean(book.lentTo); // get it back first
  controls.push(statusSelect, ownedButton);

  // Lending, only for owned books
  if (book.lentTo) {
    controls.push(makeButton("Mark returned", "", () => returnBook(book)));
  } else if (book.owned) {
    controls.push(makeButton("Lend", "", () => lendBook(book)));
  }

  controls.push(makeButton(book.moods?.length ? "Edit moods" : "Add moods", "", () => {
    editMoods(book);
  }));

  // Why you like it, only for favorites
  if (book.favorite) {
    controls.push(makeButton(book.note ? "Edit note" : "Add note", "", () => {
      const text = prompt("Why do you like this one? Friends can see this.", book.note || "");
      if (text !== null) updateBook(book, { note: text.trim() });
    }));
  }

  controls.push(
    ...(type === "Manga" && !getVolume(book)
      ? [makeButton("Volumes I own", "", () => openVolumes(book))] : []),
    ...(!book.volumes?.length
      ? [makeButton(getVolume(book) ? "Change volume" : "Set volume", "", () => setVolume(book))] : []),
    makeButton("Edit title", "", () => editTitle(book)),
    ...(type === "Manga"
      ? [makeButton(book.oldCoverUrl === undefined ? "Use series cover" : "Use old cover", "",
          () => switchCover(book))]
      : [makeButton("Mark as manga", "", () => updateBook(book, { type: "Manga" }))]),
    makeButton("Change series", "", () => editSeries(book)),
    makeButton("Remove", "", () => removeBook(book))
  );
  if (book.history?.length) controls.push(makeHistory(book));

  manage.append(...controls);
  card.append(...parts, manage);
  return card;
}

// ---------- Signing in ----------

// The first time someone signs in, they pick a name and a link
async function openLibrary() {
  loginForm.hidden = true;
  const { data: { session } } = await db.auth.getSession();
  const { data: profile, error } = await db.from("profiles")
    .select("username, display_name").eq("user_id", session.user.id).maybeSingle();

  if (error) {
    loginForm.hidden = false;
    loginError.textContent = "Couldn't open your library: " + error.message;
    return;
  }
  if (!profile) {
    profileForm.hidden = false;
    return;
  }

  profileForm.hidden = true;
  app.hidden = false;
  myProfile = profile;
  document.querySelector("#library-title").textContent = `${profile.display_name}'s library`;
  const link = new URL("friends.html?u=" + profile.username, location.href).href;
  const shareLink = document.querySelector("#share-link");
  shareLink.href = link;
  shareLink.textContent = link;
  showImport();
  await loadEverything();
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginError.textContent = "";
  const { error } = await db.auth.signInWithPassword({
    email: document.querySelector("#login-email").value,
    password: document.querySelector("#login-password").value,
  });
  if (error) {
    loginError.textContent = error.message;
    return;
  }
  loginForm.reset();
  openLibrary();
});

profileForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  profileError.textContent = "";
  const { error } = await db.from("profiles").insert({
    display_name: document.querySelector("#profile-name").value.trim(),
    username: document.querySelector("#profile-username").value.trim(),
  });
  if (error) {
    profileError.textContent = error.code === "23505"
      ? "That link name is taken. Try another one."
      : "Couldn't save that: " + error.message;
    return;
  }
  openLibrary();
});

document.querySelector("#copy-link").addEventListener("click", async (event) => {
  const copyButton = event.currentTarget;
  try {
    await navigator.clipboard.writeText(document.querySelector("#share-link").href);
    copyButton.textContent = "Copied ✓";
  } catch {
    copyButton.textContent = "Couldn't copy";
  }
  setTimeout(() => { copyButton.textContent = "Copy link"; }, 2000);
});

// ---------- Start ----------

librarySearch.addEventListener("input", showLibrary);
[typeFilter, genreFilter, moodFilter, showFilter, sortBy].forEach(menu => {
  menu.addEventListener("change", showLibrary);
});
document.querySelector("#random-pick").addEventListener("click", pickRandom);
document.querySelector("#new-shelf").addEventListener("click", addShelf);
document.querySelector("#import-button").addEventListener("click", importOldBooks);
document.querySelector("#sign-out").addEventListener("click", async () => {
  await saving;
  await db.auth.signOut();
  location.reload();
});

db.auth.getSession().then(({ data: { session } }) => {
  if (session) openLibrary();
  else loginForm.hidden = false;
});
