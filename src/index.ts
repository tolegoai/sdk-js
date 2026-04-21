/**
 * @tolegoai/sdk — official TypeScript SDK for the Tolego AI API.
 *
 * Quick start:
 *   import { Tolego } from '@tolegoai/sdk';
 *   const tolego = new Tolego({ apiKey: 'tolego_sk_...' });
 *   const { pageTexts } = await tolego.extractText(pdfBuffer);
 *
 * Every method is typed; error classes let you handle auth, rate limit,
 * billing, validation and server failures distinctly.
 */

export { Tolego } from './client.js';
export type { TolegoOptions } from './client.js';

export {
  TolegoError,
  TolegoAuthError,
  TolegoBillingError,
  TolegoRateLimitError,
  TolegoValidationError,
  TolegoServerError,
  TolegoNetworkError,
} from './errors.js';

export type {
  // shared
  FileInput,
  // extract-text
  ExtractTextOptions,
  ExtractTextResponse,
  PageText,
  // qa
  QaOptions,
  QaResponse,
  // detect-blocks
  DetectBlocksOptions,
  DetectBlocksResponse,
  DetectedBlock,
  // route-intent
  RouteIntentOptions,
  RouteIntentResponse,
  RouteIntentTool,
  RouteIntentResult,
  // kb
  KbIngestOptions,
  KbIngestResponse,
  KbQueryOptions,
  KbQueryResponse,
  KbQuerySource,
  KbGuestConfig,
} from './types.js';
