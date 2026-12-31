const scanButton = document.querySelector("#scan-button");
const SCANNER_URL = "https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js";

let scanner = null; // set while the camera is on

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
      verbose: false,
    });
    await camera.start(
      { facingMode: "environment" }, // the back camera on a phone
      { fps: 10, qrbox: (width) => ({ width: width * 0.9, height: Math.max(100, width * 0.4) }) },
      foundCode,
      () => {} // runs whenever a frame has no barcode, so ignore it
    );
    scanner = camera;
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
  if (!/^97[89]/.test(code)) {
    addStatus.textContent = "That's not a book barcode. Look for the one that starts with 978.";
    return;
  }
  await stopScanning();
  addStatus.textContent = "Looking up " + code + "...";
  resultsBox.innerHTML = "";

  try {
    const [book] = await lookupIsbn(code);
    if (!book) {
      addStatus.textContent = `No match for ${code}. Try searching the title instead.`;
      return;
    }
    // Check AniList too, so manga gets the right label
    const series = book.title.split(/[,:(]|\bvol/i)[0].trim();
    const mangaList = await lookupManga(series).catch(() => []);
    const isManga = book.isManga || matchesManga(book, mangaList);

    addStatus.textContent = "Found it. Scanned books are added as Owned.";
    showResult({ ...book, type: isManga ? "Manga" : "Book", owned: true });
  } catch (error) {
    addStatus.textContent = "Couldn't look that up: " + error.message;
  }
}

scanButton.addEventListener("click", () => scanner ? stopScanning() : startScanning());
