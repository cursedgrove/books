const scanButton = document.querySelector("#scan-button");
const SCANNER_URL = "https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js";

let scanner = null; // set while the camera is on
let lastCode = ""; // a code has to be read twice in a row to count

// The scanner is a big file, so only load it when it's needed
function loadScanner() {
  if (window.Html5Qrcode) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCANNER_URL;
    script.onload = resolve;
    script.onerror = () => reject(new Error("The scanner didn't load."));
    document.head.append(script);
  });
}

async function startScanning() {
  scanButton.disabled = true;
  addStatus.textContent = "Starting the camera...";
  try {
    if (!navigator.mediaDevices) {
      throw new Error("The camera only works on an https site.");
    }
    await loadScanner();
    const camera = new Html5Qrcode("scanner", {
      formatsToSupport: [Html5QrcodeSupportedFormats.EAN_13],
      experimentalFeatures: { useBarCodeDetectorIfSupported: true }, // the phone's own reader
      verbose: false,
    });
    await camera.start(
      { facingMode: "environment" }, // the back camera on a phone
      {
        fps: 10,
        qrbox: (width, height) => ({
          width: Math.floor(width * 0.9),
          height: Math.floor(Math.min(height * 0.9, Math.max(100, width * 0.4))),
        }),
        videoConstraints: { // a sharper picture makes small barcodes readable
          facingMode: "environment",
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      },
      foundCode,
      () => {} // runs whenever a frame has no barcode, so ignore it
    );
    scanner = camera;
    lastCode = "";
    scanButton.textContent = "Stop scanning";
    addStatus.textContent = "Point the camera at the barcode on the back of the book.";
  } catch (error) {
    addStatus.textContent = "Couldn't start the camera: " + (error.message || error);
  }
  scanButton.disabled = false;
}

async function stopScanning() {
  const camera = scanner;
  if (!camera) return;
  scanner = null;
  await camera.stop();
  camera.clear();
  scanButton.textContent = "Scan a barcode";
}

async function foundCode(code) {
  if (!scanner) return; // already handled
  if (code !== lastCode) {
    lastCode = code;
    return;
  }
  if (!readIsbn(code)) {
    addStatus.textContent = "That's not a book barcode. Look for the one that starts with 978.";
    return;
  }
  await stopScanning();
  showIsbn(code);
}

// Used by the scanner, and when someone types an ISBN in the search box
async function showIsbn(isbn) {
  addStatus.textContent = "Looking up " + isbn + "...";
  resultsBox.innerHTML = "";

  try {
    const found = await lookupIsbn(isbn);
    if (!found) {
      addStatus.textContent = `No site has a match for ${isbn}.`;
      offerTitle(isbn);
      return;
    }
    const { language, ...book } = found;

    // Check AniList too, so manga gets the right label
    const mangaList = await lookupManga(getSeriesName(book.title)).catch(() => []);
    const isManga = book.isManga || matchesManga(book, mangaList);

    // "Attack on Titan 3" is volume 3
    if (isManga) Object.assign(book, readVolume(book.title));
    const english = hasJapanese(book.title) &&
      getEnglish(book, await lookupManga(splitVolume(book.title).name).catch(() => []));
    if (english) Object.assign(book, english);

    addStatus.textContent = `ISBN ${isbn}. ` +
      (language && language !== LANGUAGE
        ? `This barcode is for the ${languageNames[language] || language} edition. `
        : "") +
      "Check that it matches your book. It will be added as Owned.";
    showResult({ ...book, isbn, type: isManga || english ? "Manga" : "Book", owned: true });
  } catch (error) {
    addStatus.textContent = "Couldn't look that up: " + error.message;
    offerTitle(isbn);
  }
}

function getSeriesName(title) {
  return title.split(/[,:(]|\bvol/i)[0].replace(/\s+\d+$/, "").trim();
}

function readVolume(title) {
  const match = title.match(/\D\s(\d{1,3})$/);
  return match ? { volume: Number(match[1]) } : {};
}

// When no site knows the barcode, use the title from the cover instead
function offerTitle(isbn) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "type-title";
  button.textContent = "Type the title myself";
  button.addEventListener("click", async () => {
    const title = (prompt('Title and volume, like "Demon Slayer 3":') || "").trim();
    if (!title) return;
    button.disabled = true;

    // AniList fills in the author, genres and cover if it's a manga
    const series = getSeriesName(title);
    const mangaList = await lookupManga(series).catch(() => []);
    const manga = mangaList.find(m => m.title.toLowerCase().startsWith(series.toLowerCase()));

    resultsBox.innerHTML = "";
    addStatus.textContent = manga
      ? "The cover is for the whole series. It will be added as Owned."
      : "It will be added as Owned.";
    const { volumeTotal, ...details } = manga || { author: "Unknown", year: "", genres: [], coverUrl: null };
    showResult({
      ...details, title, isbn, owned: true,
      type: manga ? "Manga" : "Book",
      ...(manga ? readVolume(title) : {}),
    });
  });
  resultsBox.append(button);
}

scanButton.addEventListener("click", () => scanner ? stopScanning() : startScanning());
