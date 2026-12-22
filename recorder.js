const VOLUME_THRESHOLD = 14;     // מסנן רעשי רקע חלשים של הטלוויזיה
const MAX_SPEECH_DURATION = 15000;

export class RawAudioListener {
  constructor({ onVolume, onSpeechStart, onAudioReady, onError, silenceDuration = 1100 }) {
    this.onVolume = onVolume;
    this.onSpeechStart = onSpeechStart;
    this.onAudioReady = onAudioReady;
    this.onError = onError;
    this.silenceDuration = silenceDuration;

    this.active = false;
    this.paused = false;
    this.isSpeaking = false;
    this.silenceStart = 0;
    this.speechStart = 0;
    this.chunks = [];
  }

  setSilenceDuration(ms) {
    this.silenceDuration = Math.max(400, Math.min(4000, ms));
  }

  async start() {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        }
      });

      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      src.connect(this.analyser);

      const mime = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
      this.recorder = mime
        ? new MediaRecorder(this.stream, { mimeType: mime })
        : new MediaRecorder(this.stream);

      this.recorder.ondataavailable = (e) => {
        if (e.data.size > 0) this.chunks.push(e.data);
      };
      this.recorder.onstop = () => {
        const blob = new Blob(this.chunks, { type: this.recorder.mimeType || "audio/webm" });
        this.chunks = [];
        if (this.active && blob.size >= 6000) this.onAudioReady(blob);
      };

      this.active = true;
      this.loop();
    } catch (err) {
      this.onError(err.message);
    }
  }

  stop() {
    this.active = false;
    this.isSpeaking = false;
    cancelAnimationFrame(this.rafId);
    if (this.recorder && this.recorder.state !== "inactive") {
      try { this.recorder.stop(); } catch (_) {}
    }
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    if (this.ctx) { try { this.ctx.close(); } catch (_) {} }
    this.onVolume(0);
  }

  loop() {
    if (!this.active) return;

    // מוודא שערוץ השמע של המיקרופון לא הוקפא אחרי ההקראה הראשונה
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }

    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(data);
    const avg = data.reduce((a, b) => a + b, 0) / data.length;

    if (!this.paused) {
      this.onVolume(Math.min(100, avg * 2.5));
      const now = Date.now();

      if (avg > VOLUME_THRESHOLD) {
        this.silenceStart = now;
        if (!this.isSpeaking) {
          this.isSpeaking = true;
          this.speechStart = now;
          this.chunks = [];
          if (this.recorder.state === "inactive") {
            this.recorder.start();
            this.onSpeechStart();
          }
        } else if (now - this.speechStart > MAX_SPEECH_DURATION) {
          this.isSpeaking = false;
          if (this.recorder.state === "recording") this.recorder.stop();
        }
      } else if (this.isSpeaking && now - this.silenceStart > this.silenceDuration) {
        this.isSpeaking = false;
        if (this.recorder.state === "recording") this.recorder.stop();
      }
    }

    this.rafId = requestAnimationFrame(() => this.loop());
  }
}
