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

export async function transcribeWithWhisper(audioBlob) {
  const formData = new FormData();
  formData.append("file", audioBlob, "speech.webm");
  formData.append("model", "whisper-large-v3-turbo");
  formData.append("language", "en");
  formData.append("response_format", "json");

  const res = await fetch(WORKER_URL, {
    method: "POST",
    body: formData
  });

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

export function speakHebrew(text) {
  return new Promise((resolve) => {
    if (!window.speechSynthesis) return resolve();

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve();
    };

    const timer = setTimeout(finish, Math.max(4000, text.length * 140));
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "he-IL";
      utterance.rate = 1.05;
      const heVoice = cachedVoices.find((v) => v.lang.toLowerCase().startsWith("he"));
      if (heVoice) utterance.voice = heVoice;
      utterance.onend = finish;
      utterance.onerror = finish;
      window.speechSynthesis.speak(utterance);
    } catch (_) {
      finish();
    }
  });
}
