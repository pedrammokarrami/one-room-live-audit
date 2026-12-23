/* Canvas + MediaRecorder test-video recorder.
   Records the live WebGL canvas (video only — browser speechSynthesis output
   is not routable into Web Audio, so the voice-over is not embedded). */

const MIMES = [
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm'
];

export class TestRecorder {
  constructor() {
    this.recorder = null;
    this.stream = null;
    this.chunks = [];
    this.mime = null;
    this.active = false;
    this.last = null;
    this.startedAt = 0;
    this.error = null;
  }

  static supported() {
    return typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' &&
      typeof HTMLCanvasElement !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';
  }

  pickMime() {
    if (typeof MediaRecorder === 'undefined') return null;
    for (const m of MIMES) {
      try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (e) { /* continue */ }
    }
    return '';
  }

  describe() {
    return {
      supported: TestRecorder.supported(),
      mediaRecorder: typeof MediaRecorder !== 'undefined',
      captureStream: typeof HTMLCanvasElement !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function',
      mime: this.pickMime(),
      active: this.active,
      last: this.last ? { mime: this.last.mime, bytes: this.last.blob.size, seconds: this.last.seconds, url: this.last.url } : null
    };
  }

  start(canvas, opts = {}) {
    if (this.active) throw new Error('A recording is already running');
    if (!TestRecorder.supported()) throw new Error('Canvas recording is not available in this browser');
    const fps = opts.fps || 30;
    const stream = canvas.captureStream(fps);
    const mime = this.pickMime();
    const options = { videoBitsPerSecond: opts.bitsPerSecond || 2600000 };
    if (mime) options.mimeType = mime;
    let rec;
    try { rec = new MediaRecorder(stream, options); }
    catch (e) {
      if (mime) { delete options.mimeType; rec = new MediaRecorder(stream, options); this.mime = rec.mimeType || 'video/webm'; }
      else { stream.getTracks().forEach((t) => t.stop()); throw e; }
    }
    this.rec = rec;
    this.stream = stream;
    this.mime = rec.mimeType || mime || 'video/webm';
    this.chunks = [];
    this.active = true;
    this.error = null;
    this.startedAt = performance.now();
    rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) this.chunks.push(ev.data); };
    rec.onerror = (ev) => { this.error = (ev && ev.error && ev.error.name) || 'recorder-error'; };
    rec.onstop = () => {
      const blob = new Blob(this.chunks, { type: this.mime.split(';')[0] || 'video/webm' });
      const seconds = (performance.now() - this.startedAt) / 1000;
      let url = null;
      try { url = URL.createObjectURL(blob); } catch (e) { /* noop */ }
      this.last = { blob, url, mime: this.mime, seconds: +seconds.toFixed(1), bytes: blob.size, filename: 'metahuman-npc-test-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + (this.mime.includes('mp4') ? '.mp4' : '.webm') };
      this.active = false;
      this.recorder = null;
      this.chunks = [];
      if (this.stream) { try { this.stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* noop */ } this.stream = null; }
      if (this.onFinish) this.onFinish(this.last);
    };
    rec.start(500);
    this.recorder = rec;
    return { mime: this.mime, active: true };
  }

  stop() {
    if (!this.recorder || !this.active) return Promise.resolve(this.last);
    return new Promise((resolve) => {
      const prev = this.onFinish;
      this.onFinish = (last) => { this.onFinish = prev; if (prev) prev(last); resolve(last); };
      try { this.recorder.stop(); } catch (e) { this.error = String(e && e.message ? e.message : e); this.active = false; resolve(this.last); }
    });
  }

  download(blobOrLast) {
    const last = blobOrLast && blobOrLast.blob ? blobOrLast : this.last;
    if (!last || !last.url) return false;
    try {
      const a = document.createElement('a');
      a.href = last.url; a.download = last.filename; a.rel = 'noopener';
      document.body.appendChild(a); a.click(); a.remove();
      return true;
    } catch (e) { return false; }
  }
}
