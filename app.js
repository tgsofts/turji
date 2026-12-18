const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const toggleBtn = document.getElementById("toggleBtn");
const autoRestartEl = document.getElementById("autoRestart");
const statusEl = document.getElementById("status");
const enEl = document.getElementById("enText");
const heEl = document.getElementById("heText");
const shareBtn = document.getElementById("shareBtn");
const installBtn = document.getElementById("installBtn");
const installHint = document.getElementById("installHint");

let active = false;
let busy = false;
let restartTimer = null;
let wakeLock = null;
let translator = null;
let cachedVoices = [];
let deferredInstallPrompt = null;

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

if (window.matchMedia("(display-mode: standalone)").matches) {
  installBtn.hidden = true;
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  installBtn.hidden = false;
  installHint.textContent = "";
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  installBtn.hidden = true;
  installHint.textContent = "האפליקציה נוספה למסך הבית.";
});

installBtn.addEventListener("click", async () => {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
  } else {
    installHint.textContent = "ב-Chrome באנדרואיד לחץ על תפריט ⋮ למעלה ובחר 'הוסף למסך הבית'.";
  }
});

function refreshVoices() {
  cachedVoices = window.speechSynthesis ? (window.speechSynthesis.getVoices() || []) : [];
}
refreshVoices();
if (window.speechSynthesis && "onvoiceschanged" in window.speechSynthesis) {
  window.speechSynthesis.addEventListener("voiceschanged", refreshVoices);
}

async function requestWakeLock() {
  try {
    if ("wakeLock" in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => {
        wakeLock = null;
      });
    }
  } catch (_) {}
}

async function releaseWakeLock() {
  try {
    if (wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch (_) {}
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && active) {
    requestWakeLock();
  }
});

if (!SpeechRecognition) {
  statusEl.textContent = "יש לפתוח את הדף בדפדפן Chrome באנדרואיד.";
  toggleBtn.disabled = true;
}

const recognition = SpeechRecognition ? new SpeechRecognition() : null;
if (recognition) {
  recognition.lang = "en-US";
  recognition.continuous = false;
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
}

function setListeningUI(isOn, labelText) {
  active = isOn;
  toggleBtn.classList.toggle("listening", isOn);
  toggleBtn.textContent = isOn ? "עצור האזנה" : "התחל האזנה";
  if (labelText) {
    statusEl.textContent = labelText;
  }
}

function scheduleRestart(delayMs = 350) {
  clearTimeout(restartTimer);
  if (!active || busy || !recognition) return;
  restartTimer = setTimeout(() => {
    if (!active || busy) return;
    try {
      recognition.start();
      statusEl.textContent = "מקשיב לאנגלית...";
    } catch (_) {}
  }, delayMs);
}

async function translateEnToHe(text) {
  const clipped = text.slice(0, 450);

  if ("Translator" in window) {
    try {
      if (!translator) {
        translator = await Translator.create({
          sourceLanguage: "en",
          targetLanguage: "he"
        });
      }
      return await translator.translate(clipped);
    } catch (_) {}
  }

  const url =
    "https://" +
    "api.mymemory.translated.net" +
    "/get?q=" +
    encodeURIComponent(clipped) +
    "&langpair=en|he";

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    const translated = data?.responseData?.translatedText;
    if (typeof translated === "string" && translated.trim()) {
      return translated.trim();
    }
    return clipped;
  } finally {
    clearTimeout(timeoutId);
  }
}

function speakHebrew(text) {
  return new Promise((resolve) => {
    if (!window.speechSynthesis) {
      resolve();
      return;
    }

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(safetyTimer);
      resolve();
    };

    const safetyTimer = setTimeout(finish, Math.max(4000, text.length * 140));

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "he-IL";
      utterance.rate = 1.0;

      const heVoice = cachedVoices.find((v) => v.lang.toLowerCase().startsWith("he"));
      if (heVoice) {
        utterance.voice = heVoice;
      }

      utterance.onend = finish;
      utterance.onerror = finish;
      window.speechSynthesis.speak(utterance);
    } catch (_) {
      finish();
    }
  });
}

if (recognition) {
  recognition.onresult = async (event) => {
    const result = event.results[event.results.length - 1];
    const transcript = result?.[0]?.transcript?.trim();
    if (!transcript) return;

    busy = true;
    clearTimeout(restartTimer);
    enEl.textContent = transcript;
    statusEl.textContent = "מתרגם...";

    try {
      const translated = await translateEnToHe(transcript);
      heEl.textContent = translated;
      statusEl.textContent = "מקריא בעברית...";
      await speakHebrew(translated);
    } catch (err) {
      const reason = err?.name === "AbortError" ? "פג זמן ההמתנה" : (err?.message || "בדוק חיבור אינטרנט");
      statusEl.textContent = `שגיאה בתרגום (${reason}).`;
    } finally {
      busy = false;
      if (active && autoRestartEl.checked) {
        scheduleRestart(400);
      } else {
        setListeningUI(false, "מוכן למשפט הבא");
        releaseWakeLock();
      }
    }
  };

  recognition.onend = () => {
    if (active && !busy) {
      if (autoRestartEl.checked) {
        scheduleRestart(500);
      } else {
        setListeningUI(false, "לא זוהה דיבור");
        releaseWakeLock();
      }
    }
  };

  recognition.onerror = (event) => {
    if (event.error === "not-allowed" || event.error === "service-not-allowed") {
      clearTimeout(restartTimer);
      setListeningUI(false, "אין הרשאת מיקרופון ל-Chrome.");
      releaseWakeLock();
    } else if (event.error !== "no-speech" && event.error !== "aborted") {
      statusEl.textContent = `שגיאת זיהוי דיבור: ${event.error}`;
    }
  };
}

toggleBtn.addEventListener("click", async () => {
  if (!recognition) return;
  clearTimeout(restartTimer);

  if (!active) {
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setListeningUI(true, "מקשיב לאנגלית...");
    await requestWakeLock();
    try {
      recognition.start();
    } catch (_) {}
  } else {
    busy = false;
    setListeningUI(false, "נעצר");
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    try {
      recognition.abort();
    } catch (_) {}
    await releaseWakeLock();
  }
});

shareBtn.addEventListener("click", async () => {
  const shareData = {
    title: "מתרגם קולי: אנגלית לעברית",
    text: "אפליקציית ווב פשוטה שמקשיבה לאנגלית ומקריאה תרגום בעברית:",
    url: window.location.href
  };

  if (navigator.share) {
    try {
      await navigator.share(shareData);
    } catch (_) {}
  } else if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(window.location.href);
      const original = shareBtn.textContent;
      shareBtn.textContent = "הקישור הועתק";
      setTimeout(() => {
        shareBtn.textContent = original;
      }, 2000);
    } catch (_) {}
  }
});
