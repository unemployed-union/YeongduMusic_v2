'use strict';

const { Worker } = require('node:worker_threads');

const WORKER_BOOTSTRAP = `
'use strict';
const vm = require('node:vm');
const { parentPort, workerData } = require('node:worker_threads');

let nextRpcId = 1;
const pendingRpc = new Map();

parentPort.on('message', (message) => {
  if (message && message.type === 'rpc-result') {
    const entry = pendingRpc.get(message.id);
    if (!entry) {
      return;
    }
    pendingRpc.delete(message.id);
    if (message.error) {
      entry.reject(new Error(message.error));
    } else {
      entry.resolve(message.value);
    }
  }
});

function callHost(op, payload) {
  return new Promise((resolve, reject) => {
    const id = nextRpcId++;
    pendingRpc.set(id, { resolve, reject });
    parentPort.postMessage({ type: 'rpc', id, op, payload });
  });
}

function createSandboxContext(meta) {
  const sdkShim = Object.freeze({
    defineMusicProvider: (definition) => Object.freeze({ ...definition }),
  });

  const moduleBox = { exports: {} };
  const safeRequire = (specifier) => {
    if (specifier === '@yeongdumusic/provider-sdk') {
      return sdkShim;
    }
    throw new Error('샌드박스에서 허용되지 않는 모듈 import입니다: ' + String(specifier));
  };

  const sandbox = {
    module: moduleBox,
    exports: moduleBox.exports,
    require: safeRequire,
    URL,
    URLSearchParams,
    encodeURIComponent,
    decodeURIComponent,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Date,
    Promise,
    Error,
    TypeError,
    console: Object.freeze({
      log: () => {},
      warn: () => {},
      error: () => {},
    }),
    __yd_meta: Object.freeze({ ...meta }),
    __yd_context: Object.freeze({
      moduleId: meta.moduleId,
      instanceId: meta.instanceId,
      sdkVersion: meta.sdkVersion,
      http: Object.freeze({
        request: (options) => callHost('http.request', options),
      }),
      settings: Object.freeze({
        get: (key) => meta.settings[key],
        all: () => ({ ...meta.settings }),
        hasSecret: (key) => meta.secretKeys.includes(key),
      }),
      auth: Object.freeze({
        getSession: () => ({ ...meta.authSession }),
        isConfigured: () => meta.secretKeys.length > 0,
      }),
      storage: Object.freeze({
        get: (key) => callHost('storage.get', { key }),
        set: (key, value) => callHost('storage.set', { key, value }),
        remove: (key) => callHost('storage.remove', { key }),
        keys: () => callHost('storage.keys', {}),
      }),
      logger: Object.freeze({
        debug: (msg) => callHost('logger.debug', { msg: String(msg) }),
        info: (msg) => callHost('logger.info', { msg: String(msg) }),
        warn: (msg) => callHost('logger.warn', { msg: String(msg) }),
        error: (msg) => callHost('logger.error', { msg: String(msg) }),
      }),
      validate: Object.freeze({
        song: (value) => value,
        album: (value) => value,
        artist: (value) => value,
        playlist: (value) => value,
        playbackSource: (value) => value,
      }),
    }),
  };

  return { context: vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false } }), moduleBox };
}

(async () => {
  try {
    const { context, moduleBox } = createSandboxContext(workerData.meta);
    const script = new vm.Script(workerData.entryCode, { filename: workerData.moduleId + '/entry.js' });
    script.runInContext(context, { timeout: workerData.timeoutMs });

    const exported = moduleBox.exports && moduleBox.exports.default
      ? moduleBox.exports.default
      : moduleBox.exports;

    if (!exported || typeof exported[workerData.method] !== 'function') {
      throw new Error('모듈이 요청된 메서드를 제공하지 않습니다: ' + workerData.method);
    }

    const result = await exported[workerData.method](context.__yd_context, ...workerData.args);
    parentPort.postMessage({ type: 'done', value: result });
  } catch (error) {
    parentPort.postMessage({
      type: 'error',
      error: error && error.message ? error.message : String(error),
    });
  }
})();
`;

function createNodeIsolatedJsRuntime(options = {}) {
  const defaultMemoryLimitMb = options.memoryLimitMb ?? 32;

  return {
    capabilities: {
      engineName: 'Node.js worker_threads + vm (dev/test sandbox)',
      isolated: true,
      interruptible: true,
      memoryLimited: true,
      asyncBridge: true,
    },

    invoke({ moduleId, entryCode, method, args, context, timeoutMs = 5000, memoryLimitMb, signal }) {
      const memLimit = Math.max(16, Math.min(64, memoryLimitMb ?? defaultMemoryLimitMb));
      const effectiveTimeout = Math.max(100, Math.min(30000, timeoutMs));

      return new Promise((resolve, reject) => {
        let settled = false;
        let timer = null;
        let worker = null;

        const cleanup = () => {
          if (timer) {
            clearTimeout(timer);
            timer = null;
          }
          if (signal) {
            signal.removeEventListener('abort', onAbort);
          }
        };

        const fail = (message) => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          if (worker) {
            void worker.terminate();
          }
          reject(new Error(message));
        };

        const onAbort = () => fail('모듈 실행이 취소되었습니다.');
        if (signal?.aborted) {
          reject(new Error('모듈 실행이 취소되었습니다.'));
          return;
        }
        signal?.addEventListener('abort', onAbort, { once: true });

        const meta = {
          moduleId,
          instanceId: context.instanceId,
          sdkVersion: context.sdkVersion,
          settings: context.settings.all(),
          secretKeys: Object.keys(context.settings.all()).filter((key) =>
            context.settings.hasSecret(key),
          ),
          authSession: context.auth.getSession(),
        };

        worker = new Worker(WORKER_BOOTSTRAP, {
          eval: true,
          workerData: { moduleId, entryCode, method, args, meta, timeoutMs: effectiveTimeout },
          resourceLimits: {
            maxOldGenerationSizeMb: memLimit,
            maxYoungGenerationSizeMb: 16,
          },
        });

        timer = setTimeout(() => {
          fail(`모듈 실행 시간 초과(${effectiveTimeout}ms)로 강제 종료되었습니다.`);
        }, effectiveTimeout);

        worker.on('message', async (message) => {
          if (settled || !message) {
            return;
          }
          if (message.type === 'done') {
            settled = true;
            cleanup();
            await worker.terminate();
            resolve(message.value);
            return;
          }
          if (message.type === 'error') {
            fail(message.error || '모듈 실행 중 오류가 발생했습니다.');
            return;
          }
          if (message.type === 'rpc') {
            try {
              let value;
              if (message.op === 'http.request') {
                value = await context.http.request(message.payload);
              } else if (message.op === 'storage.get') {
                value = await context.storage.get(message.payload.key);
              } else if (message.op === 'storage.set') {
                await context.storage.set(message.payload.key, message.payload.value);
                value = true;
              } else if (message.op === 'storage.remove') {
                await context.storage.remove(message.payload.key);
                value = true;
              } else if (message.op === 'storage.keys') {
                value = await context.storage.keys();
              } else if (message.op === 'logger.debug') {
                context.logger.debug(message.payload.msg);
              } else if (message.op === 'logger.info') {
                context.logger.info(message.payload.msg);
              } else if (message.op === 'logger.warn') {
                context.logger.warn(message.payload.msg);
              } else if (message.op === 'logger.error') {
                context.logger.error(message.payload.msg);
              } else {
                throw new Error('허용되지 않는 Host RPC 호출입니다: ' + String(message.op));
              }
              if (!settled && worker) {
                worker.postMessage({ type: 'rpc-result', id: message.id, value });
              }
            } catch (error) {
              if (!settled && worker) {
                worker.postMessage({
                  type: 'rpc-result',
                  id: message.id,
                  error: error && error.message ? error.message : String(error),
                });
              }
            }
          }
        });

        worker.on('error', (error) => {
          fail(error && error.message ? error.message : '샌드박스 워커 오류');
        });

        worker.on('exit', (code) => {
          if (!settled) {
            fail(
              code === 0
                ? '모듈이 결과를 반환하지 않고 종료되었습니다.'
                : `모듈 샌드박스가 비정상 종료되었습니다 (code ${code}).`,
            );
          }
        });
      });
    },
  };
}

module.exports = { createNodeIsolatedJsRuntime };
