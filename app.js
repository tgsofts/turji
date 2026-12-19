import { transcribeWithWhisper, translateEnToHe, speakHebrew } from "./services.js";
import { RawAudioListener } from "./recorder.js";

const toggleBtn = document.getElementById("toggleBtn");
const autoRestartEl = document.getElementById("autoRestart");
const statusEl = document.getElementById("status");
const enEl = document.getElementById("enText");
const heEl = document.getElementById("heText");
const apiKeyInput = document.getElementById("apiKeyInput");
const volumeBar = document.getElementById("volumeBar");
const shareBtn = document.getElementById("shareBtn");
const installBtn = document.getElementById("installBtn");
const installHint = document.getElementById("installHint");

let wakeLock = null;
let deferredInstallPrompt = null;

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

apiKeyInput.value = localStorage.getItem("groq_api_key") || "";
apiKeyInput.addEventListener("input", () => {
  localStorage.setItem("groq_api_key", apiKeyInput.value.trim());
});

const listener = new RawAudioListener({
  onVolume: (pct) => { volumeBar.style.width = pct + "%"; },
  onSpeechStart: () => { statusEl.textContent = "קולט דיבור..."; },
  onError: (msg) => { stopAll("שגיאת מיקרופון: " + msg); },
  onAudioReady: async (blob) => {
    listener.paused = true;
    volumeBar.style.width = "0%";
    statusEl.textContent = "מתמלל (Whisper)...";

    try {
      const text = await transcribeWithWhisper(blob, apiKeyInput.value.trim());
      if (text && text !== "." && text.toLowerCase() !== "you") {
        enEl.textContent = text;
        statusEl.textContent = "מתרגם...";
        const he = await translateEnToHe(text);
        heEl.textContent = he;
        statusEl.textContent = "מקריא...";
        await speakHebrew(he);
      }
    } catch (err) {
      statusEl.textContent = "שגיאה: " + err.message;
    } finally {
      listener.paused = false;
      if (listener.active && autoRestartEl.checked) {
        statusEl.textContent = "מקשיב לטלוויזיה/מחשב...";
      } else if (listener.active) {
        stopAll("מוכן למשפט הבא");
      }
    }
  }
});

async function stopAll(msg) {
  listener.stop();
  toggleBtn.classList.remove("listening");
  toggleBtn.textContent = "התחל האזנה";
  statusEl.textContent = msg;
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  if (wakeLock) { try { await wakeLock.release(); } catch (_) {} wakeLock = null; }
}

toggleBtn.addEventListener("click", async () => {
  if (!listener.active) {
    if (!apiKeyInput.value.trim()) {
      statusEl.textContent = "הזן קודם מפתח Groq API למעלה.";
      return;
    }
    toggleBtn.classList.add("listening");
    toggleBtn.textContent = "עצור האזנה";
    statusEl.textContent = "מקשיב לטלוויזיה/מחשב...";
    if ("wakeLock" in navigator) {
      try { wakeLock = await navigator.wakeLock.request("screen"); } catch (_) {}
    }
    await listener.start();
  } else {
    await stopAll("נעצר");
  }
});

shareBtn.addEventListener("click", async () => {
  const shareData = { title: "מתרגם קולי: אנגלית לעברית", url: window.location.href };
  if (navigator.share) {
    try { await navigator.share(shareData); } catch (_) {}
  } else if (navigator.clipboard) {
    await navigator.clipboard.writeText(window.location.href).catch(() => {});
  }
});
