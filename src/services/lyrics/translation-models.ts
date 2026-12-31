export const providerNames = { mymemory: 'MyMemory', openai: 'OpenAI', gemini: 'Gemini' };
export type ProviderId = keyof typeof providerNames;
export type AiProvider = Exclude<ProviderId, 'mymemory'>;
export const qualities = {
  fast: '빠른 번역',
  balanced: '균형',
  high: '고품질',
  custom: '사용자 지정',
};
export type Quality = keyof typeof qualities;
export type ModelChoice = { model: string; effort: string };
export type Engine = {
  provider: ProviderId;
  quality: Quality;
  detect: boolean;
  openai: ModelChoice;
  gemini: ModelChoice;
};

export const priceDate = '2027-01-01';
const openaiLevels = ['none', 'low', 'medium', 'high', 'xhigh', 'max'];
const geminiLevels = ['minimal', 'low', 'medium', 'high'];

// Standard USD per million text tokens, including reasoning in the output.
export const models = {
  openai: [
    { id: 'gpt-6-luna', levels: openaiLevels, input: 0.1, output: 0.5 },
    { id: 'gpt-6.1-terra', levels: openaiLevels, input: 1, output: 5 },
  ],
  gemini: [
    { id: 'gemini-3.5-flash-lite', levels: geminiLevels, input: 0.3, output: 2.5 },
    { id: 'gemini-3.6-flash', levels: geminiLevels, input: 1.5, output: 7.5 },
  ],
};

function preset(provider: AiProvider, quality: Exclude<Quality, 'custom'>): ModelChoice {
  const model = models[provider][quality === 'high' ? 1 : 0];
  return { model: model.id, effort: quality === 'fast' ? model.levels[0] : 'low' };
}

export const defaultEngine: Engine = {
  provider: 'mymemory',
  quality: 'fast',
  detect: true,
  openai: preset('openai', 'fast'),
  gemini: preset('gemini', 'fast'),
};

export function modelInfo(provider: AiProvider, choice: ModelChoice) {
  const model = models[provider].find((entry) => entry.id === choice?.model);
  if (!model) {
    throw new Error('이 서비스에서 지원하는 모델을 선택해 주세요.');
  }
  if (!model.levels.includes(choice.effort)) {
    throw new Error('선택한 모델에서 지원하지 않는 추론 수준입니다.');
  }
  return model;
}

export function resolveModel(engine: Engine): ModelChoice {
  const { provider, quality } = engine;
  if (provider === 'mymemory') {
    return { model: 'mt', effort: '' };
  }
  const choice = quality === 'custom' ? engine[provider] : preset(provider, quality);
  modelInfo(provider, choice);
  return choice;
}

export function parseEngine(value: unknown): Engine {
  const config = value as Engine;
  if (
    !config ||
    typeof config.provider !== 'string' ||
    !Object.hasOwn(providerNames, config.provider) ||
    typeof config.quality !== 'string' ||
    !Object.hasOwn(qualities, config.quality) ||
    typeof config.detect !== 'boolean'
  ) {
    throw new Error('번역 서비스 설정을 확인해 주세요.');
  }
  function choice(provider: AiProvider) {
    const item = config[provider];
    modelInfo(provider, item);
    return { model: item.model, effort: item.effort };
  }
  return {
    provider: config.provider,
    quality: config.quality,
    detect: config.detect,
    openai: choice('openai'),
    gemini: choice('gemini'),
  };
}

export type Usage = { input: number; output: number; reasoning: number };
export function estimateUsd(provider: AiProvider, choice: ModelChoice, usage: Usage) {
  const price = modelInfo(provider, choice);
  return (usage.input * price.input + usage.output * price.output) / 1_000_000;
}
