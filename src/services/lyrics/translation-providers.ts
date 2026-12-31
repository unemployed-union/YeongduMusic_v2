import type { TranslationOptions } from '@/features/lyrics/translation-options';
import type { LyricsDocument } from '@/types/lyrics';
import { translateLyrics, type TranslatedLyrics } from './translate-lyrics';
import { requestModel } from './translation-api';
import {
  batches,
  instructions,
  mapResponse,
  parseJson,
  record,
  schema,
  TranslationError,
} from './translation-protocol';
import {
  models,
  resolveModel,
  type AiProvider,
  type Engine,
  type Usage,
} from './translation-models';

export type TranslationRequest = {
  document: LyricsDocument;
  options: TranslationOptions;
  signal: AbortSignal;
  refresh: boolean;
  progress: (done: number, total: number) => void;
  onUsage: (usage?: Usage) => void;
};

export type TranslationProvider = {
  models: readonly { id: string; levels: string[] }[];
  test?: (signal: AbortSignal) => Promise<void>;
  translate: (request: TranslationRequest) => Promise<TranslatedLyrics>;
};

function count(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function usageOf(provider: AiProvider, data: Record<string, unknown>): Usage | undefined {
  if (provider === 'openai' && data.usage) {
    const usage = record(data.usage);
    return {
      input: count(usage.input_tokens),
      output: count(usage.output_tokens),
      reasoning: count(record(usage.output_tokens_details).reasoning_tokens),
    };
  }
  if (provider === 'gemini' && data.usageMetadata) {
    const usage = record(data.usageMetadata);
    const reasoning = count(usage.thoughtsTokenCount);
    return {
      input: count(usage.promptTokenCount),
      output: count(usage.candidatesTokenCount) + reasoning,
      reasoning,
    };
  }
}

function openAIText(data: Record<string, unknown>) {
  if (data.status === 'incomplete') {
    if (record(data.incomplete_details).reason === 'content_filter') {
      throw new TranslationError('refusal');
    }
    throw new TranslationError('truncated');
  }
  if (data.status !== 'completed' || !Array.isArray(data.output)) {
    throw new TranslationError('mapping');
  }
  const parts: string[] = [];
  for (const item of data.output) {
    const { type, content } = record(item);
    if (type !== 'message' || !Array.isArray(content)) {
      continue;
    }
    for (const part of content) {
      const entry = record(part);
      if (entry.type === 'refusal') {
        throw new TranslationError('refusal');
      }
      if (entry.type === 'output_text' && typeof entry.text === 'string') {
        parts.push(entry.text);
      }
    }
  }
  return parts.join('');
}

function geminiText(data: Record<string, unknown>) {
  if (record(data.promptFeedback).blockReason) {
    throw new TranslationError('refusal');
  }
  const candidate = record(Array.isArray(data.candidates) ? data.candidates[0] : null);
  if (candidate.finishReason === 'MAX_TOKENS') {
    throw new TranslationError('truncated');
  }
  if (candidate.finishReason !== 'STOP') {
    throw new TranslationError(candidate.finishReason ? 'refusal' : 'mapping');
  }
  const { parts } = record(candidate.content);
  if (!Array.isArray(parts)) {
    throw new TranslationError('mapping');
  }
  return parts
    .map(record)
    .filter((part) => !part.thought && typeof part.text === 'string')
    .map((part) => part.text)
    .join('');
}

const myMemory: TranslationProvider = {
  models: [],
  async translate(request) {
    const { document, options, signal, progress, refresh } = request;
    return translateLyrics(document, options, signal, progress, refresh);
  },
};

export function translationProvider(engine: Engine): TranslationProvider {
  const { provider } = engine;
  if (provider === 'mymemory') {
    return myMemory;
  }
  const choice = resolveModel(engine);
  return {
    models: models[provider],
    async test(signal) {
      const metadata = record(await requestModel(provider, choice, signal));
      if (provider === 'openai' && metadata.id !== choice.model) {
        throw new TranslationError('model');
      }
      if (provider === 'gemini') {
        const methods = metadata.supportedGenerationMethods;
        if (
          metadata.name !== 'models/' + choice.model ||
          !Array.isArray(methods) ||
          !methods.includes('generateContent')
        ) {
          throw new TranslationError('model');
        }
      }
    },
    async translate({ document, options, signal, progress, onUsage }) {
      const groups = batches(document.lines);
      const output: string[] = [];
      for (const { lines, context, maxTokens } of groups) {
        const input = JSON.stringify({
          source: engine.detect ? 'auto' : options.source,
          target: options.target,
          lines,
          context,
        });
        const body =
          provider === 'openai'
            ? {
                model: choice.model,
                store: false,
                instructions,
                input,
                reasoning: { effort: choice.effort },
                max_output_tokens: maxTokens,
                text: {
                  format: { type: 'json_schema', name: 'lyric_translation', strict: true, schema },
                },
              }
            : {
                systemInstruction: { parts: [{ text: instructions }] },
                contents: [{ role: 'user', parts: [{ text: input }] }],
                generationConfig: {
                  maxOutputTokens: maxTokens,
                  thinkingConfig: { thinkingLevel: choice.effort.toUpperCase() },
                  responseMimeType: 'application/json',
                  responseJsonSchema: schema,
                },
              };
        const data = record(await requestModel(provider, choice, signal, body));
        onUsage(usageOf(provider, data));
        const text = provider === 'openai' ? openAIText(data) : geminiText(data);
        output.push(...mapResponse(parseJson(text), lines));
        if (groups.length > 1) {
          progress(output.length, document.lines.length);
        }
      }
      return Object.fromEntries(document.lines.map((line, index) => [line.id, output[index]]));
    },
  };
}
