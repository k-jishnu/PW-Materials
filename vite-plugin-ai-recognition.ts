// vite-plugin-ai-recognition.ts
import type { Plugin } from 'vite';
import { loadEnv } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import {
  executeOpenAIVisionRecognition,
  executeGeminiVisionRecognition,
  AIRecognitionError,
} from './src/services/aiRecognitionEngine.ts';

function parseEnvFile(filePath: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!fs.existsSync(filePath)) return result;
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIndex = line.indexOf('=');
      if (eqIndex === -1) continue;
      const key = line.slice(0, eqIndex).trim();
      const value = line.slice(eqIndex + 1).trim().replace(/^['"]|['"]$/g, '');
      result[key] = value;
    }
  } catch {
    // Ignore file read errors
  }
  return result;
}

function collectCandidateValues(...values: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    const trimmed = (val || '').trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

export function aiRecognitionPlugin(): Plugin {
  let envConfig: Record<string, string> = {};

  return {
    name: 'vite-plugin-ai-recognition',
    configResolved(config) {
      envConfig = loadEnv(config.mode, process.cwd(), '');
    },
    configureServer(server) {
      server.middlewares.use('/api/recognize', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Method Not Allowed', code: 'METHOD_NOT_ALLOWED', retryable: false }));
          return;
        }

        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });

        req.on('end', async () => {
          try {
            const parsed = JSON.parse(body || '{}');
            const { imageBase64 } = parsed;

            if (!imageBase64 || typeof imageBase64 !== 'string' || !imageBase64.trim()) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Missing required imageBase64 in request body.', code: 'INVALID_INPUT', retryable: false }));
              return;
            }

            if (imageBase64.length > 14 * 1024 * 1024) {
              res.statusCode = 413;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Image payload exceeds 10MB limit.', code: 'PAYLOAD_TOO_LARGE', retryable: false }));
              return;
            }

            const dotEnvLocal = parseEnvFile(path.resolve(process.cwd(), '.env.local'));
            const dotEnv = parseEnvFile(path.resolve(process.cwd(), '.env'));
            const dynamicEnv = loadEnv(process.env.NODE_ENV || 'development', process.cwd(), '');

            // Prioritize project .env.local / .env over stale container process.env, while keeping all unique keys as fallback
            const geminiKeys = collectCandidateValues(
              dotEnvLocal.GEMINI_API_KEY,
              dotEnv.GEMINI_API_KEY,
              dynamicEnv.GEMINI_API_KEY,
              envConfig.GEMINI_API_KEY,
              process.env.GEMINI_API_KEY
            );
            const geminiModel =
              dotEnvLocal.GEMINI_MODEL ||
              dotEnv.GEMINI_MODEL ||
              'gemini-3.5-flash-lite';

            const openaiKeys = collectCandidateValues(
              dotEnvLocal.OPENAI_API_KEY,
              dotEnv.OPENAI_API_KEY,
              dynamicEnv.OPENAI_API_KEY,
              envConfig.OPENAI_API_KEY,
              process.env.OPENAI_API_KEY
            );
            const openaiModel =
              dotEnvLocal.OPENAI_MODEL ||
              dotEnv.OPENAI_MODEL ||
              dynamicEnv.OPENAI_MODEL ||
              envConfig.OPENAI_MODEL ||
              process.env.OPENAI_MODEL ||
              'gpt-4o-mini';

            let result;
            let usedModel;

            if (geminiKeys.length > 0) {
              usedModel = geminiModel;
              let lastAuthErr: any = null;
              for (const key of geminiKeys) {
                try {
                  result = await executeGeminiVisionRecognition(imageBase64, key, geminiModel);
                  lastAuthErr = null;
                  break;
                } catch (err: any) {
                  const msg = String(err?.message || '').toLowerCase();
                  const isKeyError =
                    err?.code === 'AUTH_FAILED' ||
                    msg.includes('api key not valid') ||
                    msg.includes('api_key_invalid');
                  if (isKeyError) {
                    lastAuthErr = err;
                    continue;
                  }
                  throw err;
                }
              }
              if (lastAuthErr && !result) {
                if (openaiKeys.length > 0) {
                  usedModel = openaiModel;
                  result = await executeOpenAIVisionRecognition(imageBase64, openaiKeys[0], openaiModel);
                } else {
                  throw lastAuthErr;
                }
              }
            } else if (openaiKeys.length > 0) {
              usedModel = openaiModel;
              result = await executeOpenAIVisionRecognition(imageBase64, openaiKeys[0], openaiModel);
            } else {
              res.statusCode = 422;
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  error: 'Neither GEMINI_API_KEY nor OPENAI_API_KEY is configured in your .env file.',
                  code: 'MISSING_API_KEY',
                  retryable: false,
                })
              );
              return;
            }

            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, model: usedModel, result }));
          } catch (err: any) {
            const statusCode = err instanceof AIRecognitionError ? err.statusCode : (err.statusCode || 500);
            const errorCode = err instanceof AIRecognitionError ? err.code : 'AI_RECOGNITION_FAILED';
            const isRetryable = err instanceof AIRecognitionError ? err.retryable : (statusCode === 429 || statusCode >= 502);

            let safeMessage = err.message || 'Recognition processing failed';
            safeMessage = safeMessage.replace(/(?:key=|Bearer\s+)[A-Za-z0-9._-]+/gi, '[REDACTED]');

            console.error('[AI Vision Endpoint Error]:', safeMessage);
            res.statusCode = statusCode;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: safeMessage, code: errorCode, retryable: isRetryable, retryAfter: err.retryAfter, status: statusCode }));
          }
        });
      });
    },
  };
}
