import { transcribeWithWhisper, translateEnToHe, speakHebrew, resetServices } from "./services.js";
import { RawAudioListener } from "./recorder.js";

const resetBtn = document.getElementById("resetBtn");
const toggleBtn = document.getElementById("toggleBtn");
const autoRestartEl = document.getElementById("autoRestart");
const statusEl = document.getElementById("status");
const enEl = document.getElementById("enText");
const heEl = document.getElementById("heText");
const volumeBar = document.getElementById("volumeBar");
const shareBtn = document.getElementById("shareBtn");
const installBtn = document.getElementById("installBtn");
const installHint = document.getElementById("installHint");

const decSilenceBtn = document.getElementById("decSilenceBtn");
const incSilenceBtn = document.getElementById("incSilenceBtn");
const silenceValEl = document.getElementById("silenceVal");

const decRateBtn = document.getElementById("decRateBtn");
const incRateBtn = document.getElementById("incRateBtn");
const rateValEl = document.getElementById("rateVal");

let wakeLock = null;
let deferredInstallPrompt = null;
let autoResetTimer = null;
const AUTO_RESET_INTERVAL_MS = 10 * 60 * 1000; // איפוס שקט כל 10 דקות

// ברירת מחדל מותאמת לסרטים: 1.1 שניות (1100 מ"ש)
const SAVED_SILENCE = parseInt(localStorage.getItem("turji_silence_ms"), 10);
let currentSilenceMs = (!isNaN(SAVED_SILENCE) && SAVED_SILENCE >= 400 && SAVED_SILENCE <= 4000)
  ? SAVED_SILENCE
  : 1100;

// ברירת מחדל למהירות הקראה בסרטים: 1.15
const SAVED_RATE = parseFloat(localStorage.getItem("turji_speech_rate"));
let currentSpeechRate = (!isNaN(SAVED_RATE) && SAVED_RATE >= 0.8 && SAVED_RATE <= 1.6)
  ? SAVED_RATE
  : 1.15;

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

if (window.matchMedia("(display-mode: standalone)").matches) {
  installBtn.hidden = true;
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  installBtn.hidden = false;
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

const listener = new RawAudioListener({
  silenceDuration: currentSilenceMs,
  onVolume: (pct) => { volumeBar.style.width = pct + "%"; },
  onSpeechStart: () => { statusEl.textContent = "קולט דיבור..."; },
  onError: (msg) => { stopAll("שגיאת מיקרופון: " + msg); },
  onAudioReady: async (blob) => {
    listener.paused = true;
    volumeBar.style.width = "0%";
    statusEl.textContent = "מתמלל...";

    try {
      const text = await transcribeWithWhisper(blob);
      if (text && text !== "." && text.toLowerCase() !== "you") {
        enEl.textContent = text;
        statusEl.textContent = "מתרגם...";
        const he = await translateEnToHe(text);
        heEl.textContent = he;
        statusEl.textContent = "מקריא...";
        await speakHebrew(he, currentSpeechRate);
      }
    } catch (err) {
      statusEl.textContent = "שגיאה: " + err.message;
    } finally {
      listener.paused = false;
      if (listener.active && autoRestartEl.checked) {
        statusEl.textContent = "מקשיב לאנגלית...";
      } else if (listener.active) {
        stopAll("מוכן למשפט הבא");
      }
    }
  }
});

function updateSilenceUI(announce = false) {
  const sec = (currentSilenceMs / 1000).toFixed(1);
  silenceValEl.textContent = `${sec} שניות`;
  listener.setSilenceDuration(currentSilenceMs);
  localStorage.setItem("turji_silence_ms", String(currentSilenceMs));

  if (announce && window.speechSynthesis && !listener.paused) {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(`${sec} שניות`);
    u.lang = "he-IL";
    u.rate = currentSpeechRate;
    window.speechSynthesis.speak(u);
  }
}

function updateRateUI(announce = false) {
  const formatted = currentSpeechRate.toFixed(2);
  rateValEl.textContent = `${formatted}x`;
  localStorage.setItem("turji_speech_rate", String(currentSpeechRate));

  if (announce && window.speechSynthesis && !listener.paused) {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(`מהירות ${formatted}`);
    u.lang = "he-IL";
    u.rate = currentSpeechRate;
    window.speechSynthesis.speak(u);
  }
}

updateSilenceUI(false);
updateRateUI(false);

decSilenceBtn.addEventListener("click", () => {
  currentSilenceMs = Math.max(400, currentSilenceMs - 200);
  updateSilenceUI(true);
});

incSilenceBtn.addEventListener("click", () => {
  currentSilenceMs = Math.min(4000, currentSilenceMs + 200);
  updateSilenceUI(true);
});

decRateBtn.addEventListener("click", () => {
  currentSpeechRate = Math.max(0.8, Math.round((currentSpeechRate - 0.05) * 100) / 100);
  updateRateUI(true);
});

incRateBtn.addEventListener("click", () => {
  currentSpeechRate = Math.min(1.6, Math.round((currentSpeechRate + 0.05) * 100) / 100);
  updateRateUI(true);
});

function startAutoResetTimer() {
  stopAutoResetTimer();
  autoResetTimer = setTimeout(async function checkAndReset() {
    if (!listener.active) return;

    // אם המערכת באמצע תמלול/הקראה או באמצע קליטת משפט - דוחה ב-2 שניות
    if (listener.paused || listener.isSpeaking) {
      autoResetTimer = setTimeout(checkAndReset, 2000);
      return;
    }

    await performSystemReset(true);
  }, AUTO_RESET_INTERVAL_MS);
}

function stopAutoResetTimer() {
  if (autoResetTimer) {
    clearTimeout(autoResetTimer);
    autoResetTimer = null;
  }
}

async function stopAll(msg) {
  stopAutoResetTimer();
  listener.stop();
  toggleBtn.classList.remove("listening");
  toggleBtn.textContent = "התחל האזנה";
  statusEl.textContent = msg;
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  if (wakeLock) { try { await wakeLock.release(); } catch (_) {} wakeLock = null; }
}

async function performSystemReset(isAuto = false) {
  const wasActive = listener.active;

  // 1. עצירה מוחלטת של המיקרופון, ההקלטה וההקראה
  await stopAll(isAuto ? "מבצע רענון תחזוקה..." : "מאפס מערכות...");

  // 2. איפוס מנוע התרגום ורשימת הקולות
  resetServices();

  // 3. ניקוי משתנים פנימיים של המאזין
  listener.paused = false;
  listener.isSpeaking = false;
  listener.chunks = [];

  // 4. ניקוי המסך (באיפוס ידני מוחקים הכל; באוטומטי משאירים את המשפט האחרון)
  if (!isAuto) {
    enEl.textContent = "—";
    heEl.textContent = "—";
  }
  volumeBar.style.width = "0%";

  // 5. אם המתורגמן היה פעיל לפני האיפוס - מפעיל אותו מחדש נקי
  if (wasActive) {
    toggleBtn.classList.add("listening");
    toggleBtn.textContent = "עצור האזנה";
    statusEl.textContent = isAuto ? "רוענן אוטומטית • מקשיב לאנגלית..." : "אופס בהצלחה! מקשיב מחדש...";
    if ("wakeLock" in navigator) {
      try { wakeLock = await navigator.wakeLock.request("screen"); } catch (_) {}
    }
    await listener.start();
    startAutoResetTimer();
  } else {
    statusEl.textContent = "המערכת נוקתה ומוכנה";
  }
}

toggleBtn.addEventListener("click", async () => {
  if (!listener.active) {
    toggleBtn.classList.add("listening");
    toggleBtn.textContent = "עצור האזנה";
    statusEl.textContent = "מקשיב לאנגלית...";
    if ("wakeLock" in navigator) {
      try { wakeLock = await navigator.wakeLock.request("screen"); } catch (_) {}
    }
    await listener.start();
    startAutoResetTimer();
  } else {
    await stopAll("נעצר");
  }
});

resetBtn.addEventListener("click", () => performSystemReset(false));

shareBtn.addEventListener("click", async () => {
  const shareData = { title: "מתרגם קולי: אנגלית לעברית", url: window.location.href };
  if (navigator.share) {
    try { await navigator.share(shareData); } catch (_) {}
  } else if (navigator.clipboard) {
    await navigator.clipboard.writeText(window.location.href).catch(() => {});
  }
});
