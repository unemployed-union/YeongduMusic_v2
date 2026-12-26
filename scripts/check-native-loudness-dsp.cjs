/* global __dirname, WebAssembly */
// Compiles the real production Meter.c to WebAssembly via Android NDK clang/wasm-ld
// (or LLVM_BIN on PATH) and verifies DSP accuracy, container formats (PCM, VBR MP3,
// M4A/AAC, embedded cover art MP3), NULL pointer guards, and abnormal inputs.
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function findLlvmBin() {
  if (process.env.LLVM_BIN && fs.existsSync(path.join(process.env.LLVM_BIN, process.platform === 'win32' ? 'clang.exe' : 'clang'))) {
    return process.env.LLVM_BIN;
  }
  const sdk = process.env.ANDROID_HOME || path.join(os.homedir(), 'AppData/Local/Android/Sdk');
  const ndkRoot = path.join(sdk, 'ndk');
  if (fs.existsSync(ndkRoot)) {
    for (const version of fs.readdirSync(ndkRoot).sort().reverse()) {
      const host = process.platform === 'win32' ? 'windows-x86_64' : process.platform === 'darwin' ? 'darwin-x86_64' : 'linux-x86_64';
      const candidate = path.join(ndkRoot, version, 'toolchains/llvm/prebuilt', host, 'bin');
      if (fs.existsSync(path.join(candidate, process.platform === 'win32' ? 'wasm-ld.exe' : 'wasm-ld'))) {
        return candidate;
      }
    }
  }
  return '';
}

function findFfmpeg() {
  const probe = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
  if (probe.status === 0) {
    return 'ffmpeg';
  }
  if (process.platform === 'win32') {
    const pkgRoot = path.join(os.homedir(), 'AppData/Local/Microsoft/WinGet/Packages');
    if (fs.existsSync(pkgRoot)) {
      const stack = [pkgRoot];
      while (stack.length) {
        const current = stack.pop();
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
          const full = path.join(current, entry.name);
          if (entry.isDirectory()) {
            stack.push(full);
          } else if (entry.name.toLowerCase() === 'ffmpeg.exe') {
            return full;
          }
        }
      }
    }
  }
  throw new Error('ffmpeg not found on PATH or WinGet packages.');
}

const llvmBin = findLlvmBin();
const llvm = (name) => (llvmBin ? path.join(llvmBin, name) : name);
const ffmpeg = findFfmpeg();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yd-loudness-dsp-'));
const source = path.join(__dirname, '../modules/yeongdu-loudness/ios/Meter.c');

try {
  fs.writeFileSync(
    path.join(dir, 'math.h'),
    `
#define INFINITY __builtin_inf()
#define isfinite __builtin_isfinite
double tan(double), pow(double, double), log10(double), fmax(double, double);
float fabsf(float), fmaxf(float, float);
`,
  );
  fs.writeFileSync(
    path.join(dir, 'stdlib.h'),
    `
#define NULL ((void*)0)
typedef __SIZE_TYPE__ size_t;
void *calloc(size_t, size_t);
void free(void *);
`,
  );
  execFileSync(llvm('clang'), ['--target=wasm32', '-O3', '-Wall', '-Wextra', '-nostdinc', '-I.', '-c', source, '-o', 'meter.o'], { cwd: dir });
  execFileSync(llvm('wasm-ld'), ['--no-entry', '--allow-undefined', '--export-all', '--initial-memory=2097152', 'meter.o', '-o', 'meter.wasm'], { cwd: dir });
  const compiled = new WebAssembly.Module(fs.readFileSync(path.join(dir, 'meter.wasm')));

  function createRuntime() {
    let heap = 65536;
    const { exports: dsp } = new WebAssembly.Instance(compiled, {
      env: {
        calloc: (n, sz) => {
          const total = Math.ceil((n * sz) / 16) * 16;
          const ptr = heap;
          heap += total;
          if (heap + 262144 > dsp.memory.buffer.byteLength) {
            return 0;
          }
          new Uint8Array(dsp.memory.buffer, ptr, total).fill(0);
          return ptr;
        },
        free() {},
        tan: Math.tan,
        pow: Math.pow,
        log10: Math.log10,
        fmax: Math.max,
        fmaxf: Math.max,
        memset(addr, value, size) {
          new Uint8Array(dsp.memory.buffer, addr, size).fill(value);
          return addr;
        },
      },
    });
    return { dsp, allocPcm: () => heap };
  }

  function measure(pcm, rate, channels, interleaved = true) {
    const { dsp, allocPcm } = createRuntime();
    const meter = dsp.yd_create(rate, channels);
    assert(meter !== 0, 'yd_create should succeed for valid format');
    const ptr = allocPcm();
    const chunkSamples = channels * 4096;
    for (let offset = 0; offset < pcm.length; offset += chunkSamples) {
      const slice = pcm.subarray(offset, offset + chunkSamples);
      const frames = slice.length / channels;
      if (interleaved) {
        new Float32Array(dsp.memory.buffer, ptr, slice.length).set(slice);
        const right = channels === 2 ? ptr + 4 : 0;
        assert.equal(dsp.yd_push(meter, ptr, right, frames, channels), 1);
      } else {
        const left = ptr;
        const right = channels === 2 ? ptr + frames * 4 : 0;
        const view = new Float32Array(dsp.memory.buffer, ptr, slice.length);
        for (let f = 0; f < frames; f++) {
          view[f] = slice[f * channels];
          if (channels === 2) {
            view[frames + f] = slice[f * channels + 1];
          }
        }
        assert.equal(dsp.yd_push(meter, left, right, frames, 1), 1);
      }
    }
    const lufs = dsp.yd_integrated(meter);
    const peak = dsp.yd_true_peak(meter);
    dsp.yd_destroy(meter);
    return { lufs, peak };
  }

  function ffmpegReference(fileOrArgs, rate, channels, inputBuf) {
    const args = ['-hide_banner', '-nostats', ...fileOrArgs, '-af', 'ebur128=peak=true', '-f', 'null', '-'];
    const run = spawnSync(ffmpeg, args, { input: inputBuf, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const summary = run.stderr.split('Summary:').at(-1);
    return {
      lufs: Number(/I:\s+([-\d.]+) LUFS/.exec(summary)[1]),
      peak: Number(/Peak:\s+([-\d.]+) dBFS/.exec(summary)[1]),
    };
  }

  function decodeFileToF32(filePath, rate, channels) {
    const run = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', filePath, '-map', '0:a:0', '-ar', String(rate), '-ac', String(channels), '-f', 'f32le', 'pipe:1'], { maxBuffer: 64 * 1024 * 1024 });
    assert.equal(run.status, 0, run.stderr.toString());
    const copy = new Uint8Array(run.stdout.length);
    copy.set(run.stdout);
    return new Float32Array(copy.buffer);
  }

  // 1. NULL pointer and boundary guards
  {
    const { dsp, allocPcm } = createRuntime();
    assert.equal(dsp.yd_integrated(0), -Infinity, 'yd_integrated(NULL) returns -Infinity');
    assert.equal(dsp.yd_true_peak(0), -Infinity, 'yd_true_peak(NULL) returns -Infinity');
    assert.equal(dsp.yd_push(0, 0, 0, 10, 1), 0, 'yd_push(NULL) returns 0');
    dsp.yd_destroy(0); // Must not trap.

    assert.equal(dsp.yd_create(16000, 2), 0, 'reject rate < 32000');
    assert.equal(dsp.yd_create(200000, 2), 0, 'reject rate > 192000');
    assert.equal(dsp.yd_create(44101, 2), 0, 'reject rate not divisible by 10');
    assert.equal(dsp.yd_create(48000, 0), 0, 'reject channels < 1');
    assert.equal(dsp.yd_create(48000, 3), 0, 'reject channels > 2');

    const meter = dsp.yd_create(48000, 2);
    const ptr = allocPcm();
    assert.equal(dsp.yd_push(meter, ptr, ptr + 4, 0, 1), 1, 'frames == 0 is a safe no-op');
    assert.equal(dsp.yd_push(meter, ptr, ptr + 4, -1, 1), 0, 'frames < 0 rejected');
    assert.equal(dsp.yd_push(meter, 0, ptr, 4, 1), 0, 'NULL left rejected when frames > 0');
    assert.equal(dsp.yd_push(meter, ptr, 0, 4, 1), 0, 'NULL right rejected for stereo when frames > 0');
    assert.equal(dsp.yd_push(meter, ptr, ptr + 4, 4, 0), 0, 'stride < 1 rejected');
    assert.equal(dsp.yd_push(meter, ptr, ptr + 4, 4, 3), 0, 'stride > 2 rejected');

    for (const bad of [NaN, Infinity, -Infinity, 9.0, -9.0]) {
      new Float32Array(dsp.memory.buffer, ptr, 2).set([bad, 0]);
      assert.equal(dsp.yd_push(meter, ptr, ptr + 4, 1, 2), 0, `abnormal sample ${bad} rejected`);
    }
    dsp.yd_destroy(meter);
    console.log('PASS: Meter.c NULL pointer, format, and abnormal-sample guards.');
  }

  // 2. Mono & stereo PCM + silence + short (< 400ms) audio
  {
    const makeTone = (rate, channels, seconds, amp, freq = 997) => {
      const pcm = new Float32Array(Math.floor(rate * seconds) * channels);
      for (let f = 0; f < Math.floor(rate * seconds); f++) {
        const s = amp * Math.sin((2 * Math.PI * freq * f) / rate);
        for (let c = 0; c < channels; c++) {
          pcm[f * channels + c] = s;
        }
      }
      return pcm;
    };

    const stereo = makeTone(48000, 2, 2, 0.3);
    const mono = makeTone(44100, 1, 2, 0.25);
    for (const [label, pcm, rate, channels, interleaved] of [
      ['stereo-interleaved', stereo, 48000, 2, true],
      ['stereo-planar', stereo, 48000, 2, false],
      ['mono-44k', mono, 44100, 1, true],
    ]) {
      const got = measure(pcm, rate, channels, interleaved);
      const ref = ffmpegReference(['-f', 'f32le', '-ar', String(rate), '-ac', String(channels), '-i', 'pipe:0'], rate, channels, Buffer.from(pcm.buffer));
      assert(Math.abs(got.lufs - ref.lufs) < 0.15, `${label} LUFS ${got.lufs} vs ${ref.lufs}`);
      assert(Math.abs(got.peak - ref.peak) < 0.35, `${label} Peak ${got.peak} vs ${ref.peak}`);
    }

    const silence = measure(new Float32Array(48000 * 2), 48000, 2);
    assert.equal(silence.lufs, -Infinity);
    assert.equal(silence.peak, -Infinity);

    const shortAudio = measure(makeTone(48000, 1, 0.25, 0.4), 48000, 1);
    assert.equal(shortAudio.lufs, -Infinity, 'Audio shorter than 400ms gating window yields -Infinity');
    console.log('PASS: Meter.c mono/stereo (interleaved & planar), silence, and short-audio accuracy.');
  }

  // 3. Compressed container tests: VBR MP3, M4A/AAC, MP3 with embedded MJPEG cover art
  {
    const baseWav = path.join(dir, 'base.wav');
    const coverPng = path.join(dir, 'cover.png');
    const vbrMp3 = path.join(dir, 'vbr.mp3');
    const artMp3 = path.join(dir, 'art.mp3');
    const aacM4a = path.join(dir, 'tone.m4a');

    assert.equal(spawnSync(ffmpeg, ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2.5', '-ar', '44100', '-ac', '2', baseWav]).status, 0);
    assert.equal(spawnSync(ffmpeg, ['-y', '-f', 'lavfi', '-i', 'color=c=blue:s=64x64:d=1', '-frames:v', '1', coverPng]).status, 0);
    assert.equal(spawnSync(ffmpeg, ['-y', '-i', baseWav, '-c:a', 'libmp3lame', '-q:a', '4', vbrMp3]).status, 0);
    assert.equal(spawnSync(ffmpeg, ['-y', '-i', baseWav, '-i', coverPng, '-map', '0:a', '-map', '1:v', '-c:a', 'libmp3lame', '-b:a', '128k', '-id3v2_version', '3', '-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)', artMp3]).status, 0);
    assert.equal(spawnSync(ffmpeg, ['-y', '-i', baseWav, '-c:a', 'aac', '-b:a', '128k', aacM4a]).status, 0);

    for (const [label, file] of [['vbr-mp3', vbrMp3], ['cover-art-mp3', artMp3], ['m4a-aac', aacM4a]]) {
      const pcm = decodeFileToF32(file, 44100, 2);
      const got = measure(pcm, 44100, 2, true);
      const ref = ffmpegReference(['-i', file], 44100, 2);
      assert(Math.abs(got.lufs - ref.lufs) < 0.2, `${label} LUFS ${got.lufs} vs ${ref.lufs}`);
      assert(Math.abs(got.peak - ref.peak) < 0.4, `${label} Peak ${got.peak} vs ${ref.peak}`);
    }
    console.log('PASS: VBR MP3, embedded cover-art MP3, and M4A/AAC loudness accuracy vs ffmpeg.');
  }

  console.log('PASS: all native Meter.c DSP tests verified (WASM + real ffmpeg).');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
