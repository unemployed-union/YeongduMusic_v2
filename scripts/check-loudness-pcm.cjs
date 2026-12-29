/* global __dirname, WebAssembly */
// Run with an LLVM clang/wasm-ld toolchain on PATH (or LLVM_BIN) and ffmpeg.
// Compile the production C meter, supplying only allocator and math imports.
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadSource } = require('./test-source-loader.cjs');
const { defaults, gainFor } = loadSource('src/services/loudness/gain.ts');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'music-meter-'));
const llvm = (name) => path.join(process.env.LLVM_BIN || '', name);
const source = path.join(__dirname, '../modules/yeongdu-loudness/ios/Meter.c');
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
execFileSync(
  llvm('clang'),
  ['--target=wasm32', '-O3', '-nostdinc', '-I.', '-c', source, '-o', 'meter.o'],
  { cwd: dir },
);
execFileSync(
  llvm('wasm-ld'),
  [
    '--no-entry',
    '--allow-undefined',
    '--export-all',
    '--initial-memory=2097152',
    'meter.o',
    '-o',
    'meter.wasm',
  ],
  { cwd: dir },
);
const moduleBytes = fs.readFileSync(path.join(dir, 'meter.wasm'));
const compiled = new WebAssembly.Module(moduleBytes);

function measure(pcm, rate, channels) {
  const { exports: dsp } = new WebAssembly.Instance(compiled, {
    env: {
      calloc: () => 131072,
      free() {},
      tan: Math.tan,
      pow: Math.pow,
      log10: Math.log10,
      fmax: Math.max,
      fmaxf: Math.max,
      memset(address, value, size) {
        new Uint8Array(dsp.memory.buffer, address, size).fill(value);
        return address;
      },
    },
  });
  const meter = dsp.yd_create(rate, channels);
  assert(meter);
  const pointer = 524288;
  const input = new Float32Array(dsp.memory.buffer, pointer, channels * 4093);
  for (let offset = 0; offset < pcm.length; offset += input.length) {
    const block = pcm.subarray(offset, offset + input.length);
    input.set(block);
    assert.equal(dsp.yd_push(meter, pointer, pointer + 4, block.length / channels, channels), 1);
  }
  return { track: dsp.yd_integrated(meter), trackPeak: dsp.yd_true_peak(meter) };
}

function reference(pcm, rate, channels, volume) {
  const run = spawnSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-nostats',
      '-f',
      'f32le',
      '-ar',
      String(rate),
      '-ac',
      String(channels),
      '-i',
      'pipe:0',
      '-af',
      'volume=' + volume + ',ebur128=peak=true',
      '-f',
      'null',
      '-',
    ],
    { input: Buffer.from(pcm.buffer), encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr);
  const summary = run.stderr.split('Summary:').at(-1);
  return {
    lufs: Number(/I:\s+([-\d.]+) LUFS/.exec(summary)[1]),
    peak: Number(/Peak:\s+([-\d.]+) dBFS/.exec(summary)[1]),
  };
}

for (const [label, rate, channels, amplitude] of [
  ['loud', 48000, 2, 0.8],
  ['medium', 44100, 2, 0.35],
  ['quiet', 48000, 1, 0.05],
  ['gated', 96000, 2, 0.5],
  ['intersample', 48000, 1, 1.15],
]) {
  const pcm = new Float32Array(rate * channels * 4);
  for (let i = 0; i < pcm.length; i++) {
    const frame = Math.floor(i / channels);
    const level = label === 'gated' && frame > rate * 2 ? 0.0005 : amplitude;
    const phase =
      label === 'intersample' ? Math.PI * (frame / 2 + 0.25) : (2 * Math.PI * 997 * frame) / rate;
    // Avoid measuring the filter's transient from switching a 12 kHz tone on mid-cycle.
    const fade = Math.min(1, frame / 480, (rate * 4 - frame - 1) / 480);
    pcm[i] = level * Math.sin(phase) * fade;
  }
  const measured = measure(pcm, rate, channels);
  const before = reference(pcm, rate, channels, 1);
  const gain = gainFor({ ...defaults, enabled: true }, measured, false);
  const after = reference(pcm, rate, channels, gain.volume);
  console.log(label, measured, before, after);
  assert(Math.abs(before.lufs - measured.track) < 0.15);
  assert(Math.abs(before.peak - measured.trackPeak) < 0.35);
  assert(Math.abs(after.lufs - Math.min(before.lufs, -18)) < 0.15);
  assert(after.peak <= -0.9);
  if (label === 'intersample') {
    assert(measured.trackPeak > 0);
    assert(Math.abs(measured.trackPeak - 20 * Math.log10(amplitude)) < 0.2);
    assert(pcm.every((value) => Math.abs(value) < 1));
  }
}
assert.equal(measure(new Float32Array(48000), 48000, 1).track, -Infinity);
console.log('Production BS.1770 meter and gain verified against FFmpeg PCM.');
