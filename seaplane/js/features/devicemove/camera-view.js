// The camera of the import, and the reading of QR codes from its picture (ARCHITECTURE 4.27).
import { SCAN } from './config.js';

const ERROR_KINDS = {
  NotAllowedError: 'denied', SecurityError: 'denied', PermissionDeniedError: 'denied',
  NotFoundError: 'missing', DevicesNotFoundError: 'missing', OverconstrainedError: 'missing',
  NotReadableError: 'busy', TrackStartError: 'busy', AbortError: 'busy',
};

function wanted(deviceId) {
  const size = { width: { ideal: SCAN.IDEAL_WIDTH }, height: { ideal: SCAN.IDEAL_HEIGHT } };
  // the camera on the back of a phone; a laptop has one camera and gives that
  const which = deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } };
  return { audio: false, video: Object.assign(which, size) };
}

function facingOf(stream) {
  const track = stream.getVideoTracks()[0];
  const settings = track && track.getSettings ? track.getSettings() : {};
  return settings.facingMode || '';
}

/**
 * The camera shown in `video`. -> { start(), switchCamera(), stop(), count() }.
 * start() and switchCamera() -> Promise of { ok: true, cameras (how many the device has), mirrored (a camera that
 * looks at the user: its picture is shown as a mirror) } or { ok: false, error }: 'denied', 'missing', 'busy',
 * 'unsupported'.
 */
export function createCamera(video) {
  let stream = null;
  let cameras = [];
  let index = -1;

  function stop() {
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = null;
    video.srcObject = null;
  }

  async function listCameras() {
    const devices = await navigator.mediaDevices.enumerateDevices();
    cameras = devices.filter(device => device.kind === 'videoinput' && device.deviceId);
    const track = stream.getVideoTracks()[0];
    const current = track && track.getSettings ? track.getSettings().deviceId : null;
    index = cameras.findIndex(device => device.deviceId === current);
  }

  async function open(deviceId) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return { ok: false, error: 'unsupported' };
    stop();
    try {
      stream = await navigator.mediaDevices.getUserMedia(wanted(deviceId));
      video.srcObject = stream;
      await video.play();
      await listCameras();
    } catch (err) {
      stop();
      return { ok: false, error: ERROR_KINDS[err && err.name] || 'busy' };
    }
    const facing = facingOf(stream);
    return { ok: true, cameras: cameras.length, mirrored: facing !== 'environment' };
  }

  function switchCamera() {
    if (cameras.length < 2) return open(null);
    return open(cameras[(index + 1) % cameras.length].deviceId);
  }

  return { start: () => open(null), switchCamera, stop };
}

/* ---------- reading ---------- */

/** The browser's own QR reader (fast, where there is one), or null. */
async function nativeReader() {
  if (typeof BarcodeDetector !== 'function') return null;
  try {
    const formats = await BarcodeDetector.getSupportedFormats();
    return formats.indexOf('qr_code') >= 0 ? new BarcodeDetector({ formats: ['qr_code'] }) : null;
  } catch (err) {
    return null;
  }
}

/** The middle square of the video, no larger than SCAN.MAX_SIDE_PX, as RGBA: { data, side }, or null before a picture is there. */
function middleSquare(video, canvas) {
  const side = Math.min(video.videoWidth, video.videoHeight);
  if (!side) return null;
  const out = Math.min(side, SCAN.MAX_SIDE_PX);
  if (canvas.width !== out) {
    canvas.width = out;
    canvas.height = out;
  }
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, out, out);
  return { data: g.getImageData(0, 0, out, out).data, side: out };
}

/**
 * Reads QR codes from `video` again and again and hands every text read to onText(text). loadReader() gives the
 * promise of the jsQR library. The browser's own reader is used where there is one, jsQR otherwise or once that one
 * fails. A slow device reads less often: the next read waits at least as long as the last one took.
 * -> { start(), stop(), reader() -> 'native' | 'jsqr' | '' (which one reads) }.
 */
export function createScanner(video, loadReader, onText) {
  const canvas = document.createElement('canvas');
  let running = false;
  let timer = 0;
  let native = null;
  let jsQR = null;

  async function readNative() {
    try {
      const found = await native.detect(video);
      return found.map(code => code.rawValue).filter(text => typeof text === 'string' && text);
    } catch (err) {
      native = null; // this picture, or this browser, is not for it: jsQR from now on
      return [];
    }
  }

  function readJsQr() {
    const picture = jsQR ? middleSquare(video, canvas) : null;
    if (!picture) return [];
    const found = jsQR(picture.data, picture.side, picture.side, { inversionAttempts: 'dontInvert' });
    return found && found.data ? [found.data] : [];
  }

  async function readOnce() {
    if (video.readyState < 2 || !video.videoWidth) return;
    const texts = native ? await readNative() : readJsQr();
    for (const text of texts) {
      if (running) onText(text);
    }
  }

  async function loop() {
    if (!running) return;
    const began = performance.now();
    await readOnce();
    const took = performance.now() - began;
    if (running) timer = setTimeout(loop, Math.max(SCAN.MIN_GAP_MS, took));
  }

  async function start() {
    if (running) return;
    running = true;
    native = await nativeReader();
    // jsQR is fetched also where the browser reads by itself: it takes over at once if that reader fails
    loadReader().then(lib => { jsQR = lib; }, () => {});
    if (!native) {
      try {
        jsQR = await loadReader();
      } catch (err) {
        running = false;
        throw err;
      }
    }
    loop();
  }

  function stop() {
    running = false;
    clearTimeout(timer);
  }

  return { start, stop, reader: () => (!running ? '' : native ? 'native' : 'jsqr') };
}
