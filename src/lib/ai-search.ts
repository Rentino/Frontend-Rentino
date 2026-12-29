import { api, ApiRequestError, type ApiResponse } from "@/lib/api";
import { toGearItem, type ApiGear } from "@/lib/gear";
import type { GearItem } from "@/types";

/**
 * Frontend half of the Gemini AI search.
 *
 * The browser only ever talks to our own backend
 * (`POST /gear/ai-search`, i.e. `/api/v1/gear/ai-search`); there is no
 * Gemini key or direct Gemini call anywhere in the frontend.
 */

export interface AiInterpreted {
  isRentalSearch: boolean;
  category: { slug: string; name: string } | null;
  brand: string | null;
  requestedModel: string | null;
  catalogItem: { slug: string; name: string } | null;
  requestedModelNotInCatalog: boolean;
  minDailyPriceRial: number | null;
  maxDailyPriceRial: number | null;
  minDailyPriceToman: number | null;
  maxDailyPriceToman: number | null;
  days: number | null;
  ambiguities: string[];
}

export interface AiGearResult {
  gear: GearItem;
  estimatedTotalRial: number | null;
  estimatedTotalToman: number | null;
}

export interface AiAlternative {
  reason: string;
  result: AiGearResult;
}

export interface AiSearchResult {
  query: string;
  interpreted: AiInterpreted;
  exactResults: AiGearResult[];
  alternatives: AiAlternative[];
}

// ---------------------------------------------------------------------------
// Raw wire shapes (defensively normalised below — the backend is a separate
// service, so nothing here trusts the payload blindly).
// ---------------------------------------------------------------------------

type RawAiGear = ApiGear & {
  estimatedTotalRial?: number | string | null;
  estimatedTotalToman?: number | string | null;
};

interface RawAiSearch {
  query?: unknown;
  interpreted?: Partial<AiInterpreted> | null;
  exactResults?: RawAiGear[] | null;
  alternatives?: Array<{ reason?: unknown; item?: RawAiGear | null }> | null;
}

function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toStringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function toSlugName(
  value: unknown,
): { slug: string; name: string } | null {
  if (!value || typeof value !== "object") return null;
  const { slug, name } = value as { slug?: unknown; name?: unknown };
  if (typeof slug !== "string" || typeof name !== "string") return null;
  return { slug, name };
}

function toAiGearResult(raw: RawAiGear): AiGearResult {
  // Fill the fields `toGearItem` relies on so a leaner AI payload cannot
  // produce a misleading card (e.g. missing stock reading as "rented").
  const gear = toGearItem({
    ...raw,
    brand: raw.brand ?? null,
    images: Array.isArray(raw.images) ? raw.images : [],
    specifications: raw.specifications ?? null,
    stock: raw.stock ?? 0,
    availableStock: raw.availableStock ?? raw.stock ?? 1,
  });

  return {
    gear,
    estimatedTotalRial: toNumberOrNull(raw.estimatedTotalRial),
    estimatedTotalToman: toNumberOrNull(raw.estimatedTotalToman),
  };
}

function normalize(raw: RawAiSearch, fallbackQuery: string): AiSearchResult {
  const interpreted = raw.interpreted ?? {};

  return {
    query: toStringOrNull(raw.query) ?? fallbackQuery,
    interpreted: {
      isRentalSearch: interpreted.isRentalSearch === true,
      category: toSlugName(interpreted.category),
      brand: toStringOrNull(interpreted.brand),
      requestedModel: toStringOrNull(interpreted.requestedModel),
      catalogItem: toSlugName(interpreted.catalogItem),
      requestedModelNotInCatalog:
        interpreted.requestedModelNotInCatalog === true,
      minDailyPriceRial: toNumberOrNull(interpreted.minDailyPriceRial),
      maxDailyPriceRial: toNumberOrNull(interpreted.maxDailyPriceRial),
      minDailyPriceToman: toNumberOrNull(interpreted.minDailyPriceToman),
      maxDailyPriceToman: toNumberOrNull(interpreted.maxDailyPriceToman),
      days: toNumberOrNull(interpreted.days),
      ambiguities: Array.isArray(interpreted.ambiguities)
        ? interpreted.ambiguities.filter(
            (note): note is string =>
              typeof note === "string" && note.trim().length > 0,
          )
        : [],
    },
    exactResults: Array.isArray(raw.exactResults)
      ? raw.exactResults.filter(Boolean).map(toAiGearResult)
      : [],
    alternatives: Array.isArray(raw.alternatives)
      ? raw.alternatives
          .filter(
            (alt): alt is { reason?: unknown; item: RawAiGear } =>
              Boolean(alt?.item),
          )
          .map((alt) => ({
            reason: toStringOrNull(alt.reason) ?? "گزینه‌ای نزدیک به درخواست شما",
            result: toAiGearResult(alt.item),
          }))
      : [],
  };
}

export async function aiSearch(query: string): Promise<AiSearchResult> {
  // Public endpoint, like the gear listing itself: `auth: false` so a 401
  // here never triggers a token refresh. The response may arrive bare or
  // inside the usual `{ success, message, data }` envelope — unwrap the
  // same way the other listing calls read `response.data`.
  const response = await api.post<ApiResponse<RawAiSearch> | RawAiSearch>(
    "/gear/ai-search",
    { query },
    { auth: false },
  );

  const payload =
    response &&
    typeof response === "object" &&
    "data" in response &&
    response.data &&
    typeof response.data === "object"
      ? (response.data as RawAiSearch)
      : (response as RawAiSearch);

  if (!payload || typeof payload !== "object" || !("interpreted" in payload)) {
    throw new Error("Invalid AI search response from server.");
  }

  return normalize(payload, query);
}

/**
 * Friendly Persian message for an AI-search failure. The backend sends a
 * Persian `message` with a machine-readable `code`
 * (AI_SEARCH_DISABLED / AI_SEARCH_UNAVAILABLE / AI_SEARCH_RATE_LIMITED);
 * prefer its message when it is Persian, otherwise fall back per code.
 */
export function aiSearchErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (/[؀-ۿ]/.test(error.message)) return error.message;

    switch (error.code) {
      case "AI_SEARCH_RATE_LIMITED":
        return "تعداد درخواست‌های جستجوی هوشمند زیاد شده است؛ کمی صبر کنید و دوباره تلاش کنید.";
      case "AI_SEARCH_DISABLED":
        return "جستجوی هوشمند در حال حاضر فعال نیست.";
      case "AI_SEARCH_UNAVAILABLE":
        return "جستجوی هوشمند موقتاً در دسترس نیست؛ کمی بعد دوباره تلاش کنید.";
      default:
        break;
    }

    if (error.status === 429) {
      return "تعداد درخواست‌های جستجوی هوشمند زیاد شده است؛ کمی صبر کنید و دوباره تلاش کنید.";
    }
  }

  return "جستجوی هوشمند موقتاً در دسترس نیست؛ کمی بعد دوباره تلاش کنید.";
}
