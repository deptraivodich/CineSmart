import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, copyFile, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { extname, resolve } from 'node:path';

const [input, output, ...extra] = process.argv.slice(2);

async function upscale() {
  if (!input || !output || extra.length || extname(output).toLowerCase() !== '.mp4') {
    throw new Error('Cách dùng: npm run video:1080p -- <video nguồn> <bản 1080p.mp4>');
  }

  const destination = resolve(output);
  const intermediate = `${destination}.${randomUUID()}.mp4`;
  const ffmpeg = process.env.CINESMART_FFMPEG || 'ffmpeg';
  const scale = "scale=w='trunc(min(1920,1080*dar)/2)*2':h='trunc(min(1080,1920/dar)/2)*2':flags=lanczos";

  try {
    await access(destination);
    throw new Error(`File đã tồn tại: ${destination}`);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  try {
    await new Promise((complete, fail) => {
      const encoder = spawn(ffmpeg, [
        '-hide_banner', '-nostdin', '-xerror', '-n',
        '-i', input,
        '-map', '0:v:0', '-map', '0:a?',
        '-vf', `${scale},pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1`,
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '160k',
        '-movflags', '+faststart', intermediate,
      ], { stdio: 'inherit' });
      encoder.once('error', fail);
      encoder.once('close', (code, signal) => {
        if (code === 0) complete();
        else fail(new Error(`FFmpeg dừng với mã ${signal || code}.`));
      });
    });
    await copyFile(intermediate, destination, constants.COPYFILE_EXCL);
  } finally {
    await rm(intermediate, { force: true });
  }
}

upscale().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
