// Descarga ffmpeg y yt-dlp para incluirlos dentro del instalador.
//   node scripts/prepare-bin.js win   -> bin/win/ffmpeg.exe, bin/win/yt-dlp.exe
//   node scripts/prepare-bin.js mac   -> bin/mac/ffmpeg (universal: Intel + Apple Silicon), bin/mac/yt-dlp
// Si los archivos ya existen no se vuelven a descargar (borra la carpeta para forzarlo).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const target = process.argv[2] || (process.platform === 'darwin' ? 'mac' : 'win');
const DIR = path.join(__dirname, '..', 'bin', target);
const FF = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.0/';
const YT = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/';

async function download(url, file, gunzip = false) {
  console.log('Descargando', url);
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok) throw new Error(`No se pudo descargar ${url} (${r.status})`);
  let buf = Buffer.from(await r.arrayBuffer());
  if (gunzip) buf = zlib.gunzipSync(buf);
  fs.writeFileSync(file, buf);
  fs.chmodSync(file, 0o755);
  console.log('  ->', file, (buf.length / 1048576).toFixed(1), 'MB');
}

(async () => {
  fs.mkdirSync(DIR, { recursive: true });
  if (target === 'win') {
    if (!fs.existsSync(path.join(DIR, 'ffmpeg.exe'))) await download(FF + 'ffmpeg-win32-x64.gz', path.join(DIR, 'ffmpeg.exe'), true);
    if (!fs.existsSync(path.join(DIR, 'yt-dlp.exe'))) await download(YT + 'yt-dlp.exe', path.join(DIR, 'yt-dlp.exe'));
  } else {
    const ff = path.join(DIR, 'ffmpeg');
    if (!fs.existsSync(ff)) {
      const arm = path.join(DIR, 'ffmpeg-arm64');
      const x64 = path.join(DIR, 'ffmpeg-x64');
      await download(FF + 'ffmpeg-darwin-arm64.gz', arm, true);
      await download(FF + 'ffmpeg-darwin-x64.gz', x64, true);
      if (process.platform === 'darwin') {
        // Un solo ffmpeg que funciona en Mac Intel y en Mac con chip Apple
        execFileSync('lipo', ['-create', arm, x64, '-output', ff]);
        fs.chmodSync(ff, 0o755);
        fs.unlinkSync(arm);
        fs.unlinkSync(x64);
        console.log('  -> ffmpeg universal creado');
      } else {
        fs.renameSync(arm, ff);
        fs.unlinkSync(x64);
        console.log('  (fuera de un Mac no se puede crear el ffmpeg universal: se deja el de chip Apple)');
      }
    }
    if (!fs.existsSync(path.join(DIR, 'yt-dlp'))) await download(YT + 'yt-dlp_macos', path.join(DIR, 'yt-dlp'));
  }
  console.log('Listo:', fs.readdirSync(DIR).join(', '));
})().catch((e) => { console.error(e.message); process.exit(1); });
