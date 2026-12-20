import { EQ_FREQUENCIES, EqualizerSettings, VisualizerMode } from "./types";

/**
 * Manages the Web Audio API 10-band equalizer, stereo panner, and
 * power-efficient visualizer canvas (RAF loop runs ONLY while playing & visible).
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private panner: StereoPannerNode | null = null;
  private connected = false;
  private rafId: number | null = null;
  private videoEl: HTMLVideoElement;
  private canvas: HTMLCanvasElement;
  private settings: EqualizerSettings;

  constructor(
    videoEl: HTMLVideoElement,
    canvas: HTMLCanvasElement,
    initial: EqualizerSettings
  ) {
    this.videoEl = videoEl;
    this.canvas = canvas;
    this.settings = { ...initial, bands: [...initial.bands] };
  }

  /** Lazily connect Web Audio graph on user gesture to satisfy autoplay rules. */
  public ensureConnected(): void {
    if (this.connected) {
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const ctx = new AudioContext();
      const source = ctx.createMediaElementSource(this.videoEl);

      this.filters = EQ_FREQUENCIES.map((freq, idx) => {
        const filter = ctx.createBiquadFilter();
        filter.type =
          idx === 0
            ? "lowshelf"
            : idx === EQ_FREQUENCIES.length - 1
            ? "highshelf"
            : "peaking";
        filter.frequency.value = freq;
        filter.Q.value = 1.4;
        filter.gain.value = this.settings.enabled ? this.settings.bands[idx] : 0;
        return filter;
      });

      this.panner = ctx.createStereoPanner();
      this.panner.pan.value = this.settings.balance;

      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 256;

      let node: AudioNode = source;
      for (const f of this.filters) {
        node.connect(f);
        node = f;
      }
      node.connect(this.panner);
      this.panner.connect(this.analyser);
      this.analyser.connect(ctx.destination);

      this.ctx = ctx;
      this.connected = true;
    } catch {
      // Fallback: native HTMLMediaElement output continues unaffected
    }
  }

  public updateSettings(next: EqualizerSettings): void {
    this.settings = { ...next, bands: [...next.bands] };
    if (this.filters.length === 10) {
      this.filters.forEach((f, idx) => {
        f.gain.value = this.settings.enabled ? this.settings.bands[idx] : 0;
      });
    }
    if (this.panner) {
      this.panner.pan.value = this.settings.balance;
    }
    if (this.settings.visualizer === "off") {
      this.stopVisualizer();
    }
  }

  public startVisualizer(modeOverride?: VisualizerMode): void {
    const mode = modeOverride ?? this.settings.visualizer;
    if (mode === "off" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.stopVisualizer();
      return;
    }
    if (this.rafId !== null) return;
    if (!this.analyser) return;

    const ctx2d = this.canvas.getContext("2d");
    if (!ctx2d) return;

    const freqData = new Uint8Array(this.analyser.frequencyBinCount);
    const timeData = new Uint8Array(this.analyser.fftSize);

    const draw = () => {
      if (this.videoEl.paused || this.settings.visualizer === "off") {
        this.rafId = null;
        ctx2d.clearRect(0, 0, this.canvas.width, this.canvas.height);
        return;
      }

      ctx2d.clearRect(0, 0, this.canvas.width, this.canvas.height);
      const w = this.canvas.width;
      const h = this.canvas.height;

      if (this.settings.visualizer === "waveform") {
        this.analyser!.getByteTimeDomainData(timeData);
        ctx2d.lineWidth = 2.5;
        ctx2d.strokeStyle = "rgba(255, 130, 82, 0.92)";
        ctx2d.beginPath();
        const slice = w / timeData.length;
        for (let i = 0; i < timeData.length; i++) {
          const v = timeData[i] / 128.0;
          const y = (v * h) / 2;
          if (i === 0) ctx2d.moveTo(0, y);
          else ctx2d.lineTo(i * slice, y);
        }
        ctx2d.stroke();
      } else {
        this.analyser!.getByteFrequencyData(freqData);
        const barCount = 48;
        const gap = 5;
        const barWidth = (w - gap * (barCount - 1)) / barCount;
        for (let i = 0; i < barCount; i++) {
          const val = freqData[i] / 255;
          const bh = Math.max(4, val * h * 0.9);
          const x = i * (barWidth + gap);
          const y = h - bh;
          const grad = ctx2d.createLinearGradient(0, y, 0, h);
          grad.addColorStop(0, "rgba(255, 130, 82, 0.94)");
          grad.addColorStop(1, "rgba(224, 58, 92, 0.36)");
          ctx2d.fillStyle = grad;
          ctx2d.beginPath();
          ctx2d.roundRect(x, y, barWidth, bh, 4);
          ctx2d.fill();
        }
      }

      this.rafId = requestAnimationFrame(draw);
    };

    this.rafId = requestAnimationFrame(draw);
  }

  public stopVisualizer(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    const ctx2d = this.canvas.getContext("2d");
    if (ctx2d) {
      ctx2d.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }
}
