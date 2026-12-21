// A camera for the test browser that shows a film made by the test (ARCHITECTURE 4.27, 8): Chromium plays a .y4m file
// as its camera, again and again. The film here is square pictures of grey values (the code of an export as the other
// device's screen shows it), so the game's real camera path is tested: getUserMedia, the video, the QR reader.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The command-line switches that make Chromium use `file` as its camera, and grant it without a question. */
export function cameraArgs(file) {
  const args = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
  return file ? args.concat(`--use-file-for-fake-video-capture=${file}`) : args;
}

/**
 * Writes a .y4m film of square pictures. pictures: Buffers of side x side grey values (0 black .. 255 white), one a
 * picture; each is shown for 1 / fps seconds. -> the file's path (in a new temporary folder: remove it with removeFilm).
 */
export function writeFilm(pictures, side, fps) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-camera-'));
  const file = path.join(dir, 'film.y4m');
  // 4:2:0: after the grey plane come two colour planes of a quarter the size, at 128 (no colour)
  const colour = Buffer.alloc((side / 2) * (side / 2) * 2, 128);
  const parts = [Buffer.from(`YUV4MPEG2 W${side} H${side} F${fps}:1 Ip A1:1 C420jpeg\n`)];
  for (const picture of pictures) {
    if (picture.length !== side * side) throw new Error(`a picture of ${picture.length} bytes is not ${side} x ${side}`);
    parts.push(Buffer.from('FRAME\n'), picture, colour);
  }
  fs.writeFileSync(file, Buffer.concat(parts));
  return file;
}

export function removeFilm(file) {
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
}
