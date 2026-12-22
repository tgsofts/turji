let translator = null;
let cachedVoices = [];

const WORKER_HOST = ["soft-scene-522f", "tziongvili", "workers", "dev"].join(".");
const WORKER_URL = `https://${WORKER_HOST}/`;

function refreshVoices() {
  cachedVoices = window.speechSynthesis ? (window.speechSynthesis.getVoices() || []) : [];
}
refreshVoices();
if (window.speechSynthesis && "onvoiceschanged" in window.speechSynthesis) {
  window.speechSynthesis.addEventListener("voiceschanged", refreshVoices);
}

// עיבוד מקדים לטקסט לפני הקראה כדי לתקן מילים דו-משמעיות בעברית
function prepareTextForSpeech(text) {
  return text.replace(/(^|[\s"'(.,!?-])([ובכלמש]?)(אדוני)(?=$|[\s"').,!?-])/g, "$1$2אֲדוֹנִי");
}

export async function transcribeWithWhisper(audioBlob, retryCount = 0) {
  const formData = new FormData();
  formData.append("file", audioBlob, "speech.webm");
  formData.append("model", "whisper-large-v3-turbo");
  formData.append("language", "en");
  formData.append("response_format", "json");

  const res = await fetch(WORKER_URL, {
    method: "POST",
    body: formData
  });

  // טיפול אוטומטי בעומס בקשות (429): המתנה וניסיון חוזר אחד
  if (res.status === 429) {
    if (retryCount < 1) {
      const retryHeader = parseInt(res.headers.get("Retry-After"), 10);
      const waitMs = !isNaN(retryHeader) && retryHeader > 0
        ? Math.min(retryHeader * 1000, 12000)
        : 5000;

      const statusEl = document.getElementById("status");
      if (statusEl) {
        statusEl.textContent = `עומס בקשות, ממתין ${Math.round(waitMs / 1000)} שניות...`;
      }

      await new Promise((r) => setTimeout(r, waitMs));
      return transcribeWithWhisper(audioBlob, retryCount + 1);
    }
    throw new Error("עומס בקשות זמני, ממשיך להאזין...");
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `שגיאת שרת ${res.status}`);
  }

  const data = await res.json();
  return (data.text || "").trim();
}

export async function translateEnToHe(text) {
  const clipped = text.slice(0, 450);

  if ("Translator" in window) {
    try {
      if (!translator) {
        translator = await Translator.create({ sourceLanguage: "en", targetLanguage: "he" });
      }
      return await translator.translate(clipped);
    } catch (_) {}
  }

  const translateHost = ["api", "mymemory", "translated", "net"].join(".");
  const url = `https://${translateHost}/get?q=${encodeURIComponent(clipped)}&langpair=en|he`;

  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return data?.responseData?.translatedText?.trim() || clipped;
}

export function speakHebrew(text, rate = 1.15) {
  return new Promise((resolve) => {
    if (!window.speechSynthesis) return resolve();

    let done = false;
    let resumeInterval = null;

    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (resumeInterval) clearInterval(resumeInterval);
      resolve();
    };

    const speechText = prepareTextForSpeech(text);

    const timer = setTimeout(() => {
      try { window.speechSynthesis.cancel(); } catch (_) {}
      finish();
    }, Math.max(4000, speechText.length * 140));

    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }

      const utterance = new SpeechSynthesisUtterance(speechText);
      utterance.lang = "he-IL";
      utterance.rate = rate;

      const heVoice = cachedVoices.find((v) => v.lang.toLowerCase().startsWith("he"));
      if (heVoice) utterance.voice = heVoice;

      utterance.onend = finish;
      utterance.onerror = finish;

      window.speechSynthesis.speak(utterance);

      resumeInterval = setInterval(() => {
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
      }, 2500);

    } catch (_) {
      finish();
    }
  });
}

export function resetServices() {
  translator = null;
  refreshVoices();
  if (window.speechSynthesis) {
    try {
      window.speechSynthesis.cancel();
      window.speechSynthesis.resume();
    } catch (_) {}
  }
}
