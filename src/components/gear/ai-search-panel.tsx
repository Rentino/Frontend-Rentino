"use client";

import type { FormEvent, ReactNode } from "react";
import { AlertTriangle, Info, Sparkles, X } from "lucide-react";

import { GearCard } from "@/components/gear/gear-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AiInterpreted, AiSearchResult } from "@/lib/ai-search";
import { formatDays, formatNumber } from "@/lib/format";

/**
 * AI natural-language search UI for the gear listing page.
 *
 * Interaction model (also documented in the page): while an AI result is
 * shown, the manual filter row and manual grid are hidden rather than left
 * visible-but-disagreeing with the AI filters. Manual state and URL params
 * are left untouched, so clearing the AI filters restores manual browsing
 * exactly as it was. The AI query itself is not written to the URL.
 */

const MAX_QUERY_LENGTH = 500;

function tomanOf(toman: number | null, rial: number | null): number | null {
  if (toman != null) return toman;
  if (rial != null) return Math.round(rial / 10);
  return null;
}

function priceChip(interpreted: AiInterpreted): string | null {
  const min = tomanOf(
    interpreted.minDailyPriceToman,
    interpreted.minDailyPriceRial,
  );
  const max = tomanOf(
    interpreted.maxDailyPriceToman,
    interpreted.maxDailyPriceRial,
  );

  if (min != null && max != null) {
    return `قیمت روزانه: از ${formatNumber(min)} تا ${formatNumber(max)} تومان`;
  }
  if (max != null) {
    return `حداکثر قیمت روزانه: ${formatNumber(max)} تومان`;
  }
  if (min != null) {
    return `حداقل قیمت روزانه: ${formatNumber(min)} تومان`;
  }
  return null;
}

function InterpretedChips({ interpreted }: { interpreted: AiInterpreted }) {
  const chips: ReactNode[] = [];

  if (interpreted.category) {
    chips.push(
      <Badge key="category" variant="secondary">
        دسته‌بندی: {interpreted.category.name}
      </Badge>,
    );
  }

  if (interpreted.brand) {
    chips.push(
      <Badge key="brand" variant="secondary">
        برند: <bdi>{interpreted.brand}</bdi>
      </Badge>,
    );
  }

  if (interpreted.catalogItem) {
    chips.push(
      <Badge key="catalog-item" variant="secondary">
        کالای موجود در کاتالوگ: <bdi>{interpreted.catalogItem.name}</bdi>
      </Badge>,
    );
  } else if (
    interpreted.requestedModel &&
    !interpreted.requestedModelNotInCatalog
  ) {
    chips.push(
      <Badge key="model" variant="secondary">
        مدل درخواستی: <bdi>{interpreted.requestedModel}</bdi>
      </Badge>,
    );
  }

  const price = priceChip(interpreted);
  if (price) {
    chips.push(
      <Badge key="price" variant="secondary">
        {price}
      </Badge>,
    );
  }

  if (interpreted.days != null) {
    chips.push(
      <Badge key="days" variant="secondary">
        مدت اجاره: {formatDays(interpreted.days)}
      </Badge>,
    );
  }

  interpreted.ambiguities.forEach((note, index) => {
    chips.push(
      <Badge key={`ambiguity-${index}`} variant="warning">
        <Info className="me-1 h-3 w-3" aria-hidden="true" />
        {note}
      </Badge>,
    );
  });

  if (chips.length === 0) {
    return (
      <p className="text-sm text-muted">
        فیلتر مشخصی از درخواست شما برداشت نشد.
      </p>
    );
  }

  return (
    <div>
      <p className="mb-2 text-xs font-medium text-muted">
        برداشت ما از درخواست شما:
      </p>
      <ul className="flex flex-wrap gap-1.5" aria-label="فیلترهای برداشت‌شده">
        {chips.map((chip, index) => (
          <li key={index}>{chip}</li>
        ))}
      </ul>
    </div>
  );
}

export interface AiSearchPanelProps {
  query: string;
  onQueryChange: (value: string) => void;
  onSubmit: () => void;
  loading: boolean;
  error: string;
  result: AiSearchResult | null;
  onClear: () => void;
}

export function AiSearchPanel({
  query,
  onQueryChange,
  onSubmit,
  loading,
  error,
  result,
  onClear,
}: AiSearchPanelProps) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    // Enter in the input and the submit button both land here; the backend
    // is called only on submit, never per keystroke.
    event.preventDefault();
    if (loading || !query.trim()) return;
    onSubmit();
  }

  const interpreted = result?.interpreted;

  return (
    <section
      aria-label="جستجوی هوشمند"
      className="mb-6 rounded-xl border border-primary/25 bg-surface p-4 sm:p-5"
    >
      <div className="mb-3 flex items-center gap-2">
        <Sparkles className="h-5 w-5 text-primary" aria-hidden="true" />
        <h2 className="font-display text-base font-semibold">
          جستجوی هوشمند با هوش مصنوعی
        </h2>
      </div>

      <p className="mb-3 text-sm text-muted">
        درخواستتان را با زبان خودتان بنویسید؛ کالا، بودجه و مدت اجاره را از
        همان جمله می‌فهمیم.
      </p>

      <form
        role="search"
        aria-label="جستجوی هوشمند کالا"
        onSubmit={handleSubmit}
        className="flex flex-col gap-2 sm:flex-row"
      >
        <label htmlFor="ai-search-query" className="sr-only">
          درخواست اجاره به زبان طبیعی
        </label>
        <Input
          id="ai-search-query"
          className="h-11 flex-1"
          placeholder="مثلاً: یه دوربین کانن زیر ۵۰۰ هزار تومن برای ۸ روز می‌خوام"
          value={query}
          maxLength={MAX_QUERY_LENGTH}
          disabled={loading}
          onChange={(event) => onQueryChange(event.target.value)}
          aria-describedby={error ? "ai-search-error" : undefined}
        />
        <Button
          type="submit"
          className="h-11 shrink-0"
          loading={loading}
          disabled={loading || !query.trim()}
        >
          {loading ? "در حال جستجو..." : "جستجو با هوش مصنوعی"}
        </Button>
      </form>

      <p aria-live="polite" className="sr-only">
        {loading ? "در حال تفسیر درخواست شما و جستجو در کالاها..." : ""}
      </p>

      {error && (
        <div
          id="ai-search-error"
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>
            {error} می‌توانید از جستجوی دستی زیر استفاده کنید.
          </span>
        </div>
      )}

      {result && interpreted && (
        <div className="mt-4 space-y-3 border-t border-border pt-4">
          {interpreted.isRentalSearch ? (
            <InterpretedChips interpreted={interpreted} />
          ) : (
            interpreted.ambiguities.length > 0 && (
              <InterpretedChips
                interpreted={{
                  ...interpreted,
                  category: null,
                  brand: null,
                  requestedModel: null,
                  catalogItem: null,
                  minDailyPriceRial: null,
                  maxDailyPriceRial: null,
                  minDailyPriceToman: null,
                  maxDailyPriceToman: null,
                  days: null,
                }}
              />
            )
          )}

          {interpreted.requestedModelNotInCatalog && (
            <div
              role="note"
              className="flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/10 px-4 py-3 text-sm"
            >
              <Info
                className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                aria-hidden="true"
              />
              <span>
                {interpreted.requestedModel ? (
                  <>
                    مدل «<bdi>{interpreted.requestedModel}</bdi>» در کاتالوگ
                    رنتینو موجود نیست؛ پس نتیجه دقیقی برای آن نداریم و هر
                    گزینه‌ای که پایین می‌بینید جایگزین است، نه همان مدل.
                  </>
                ) : (
                  "مدل درخواستی شما در کاتالوگ رنتینو موجود نیست؛ هر گزینه‌ای که پایین می‌بینید جایگزین است، نه همان مدل."
                )}
              </span>
            </div>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClear}
            disabled={loading}
          >
            <X className="h-4 w-4" aria-hidden="true" />
            حذف فیلترهای هوش مصنوعی و بازگشت به جستجوی دستی
          </Button>
        </div>
      )}
    </section>
  );
}

export function AiSearchResults({ result }: { result: AiSearchResult }) {
  const { interpreted, exactResults, alternatives } = result;

  if (!interpreted.isRentalSearch) {
    return (
      <div className="mt-10 flex flex-col items-center justify-center text-center">
        <h2 className="text-lg font-semibold">
          این درخواست مربوط به اجاره کالا به نظر نمی‌رسد
        </h2>
        <p className="mt-2 max-w-md text-sm text-muted">
          اگر دنبال اجاره کالایی هستید، آن را ساده بنویسید؛ مثلاً «یه دوربین
          کانن زیر ۵۰۰ هزار تومن برای ۸ روز می‌خوام». یا از جستجوی دستی
          استفاده کنید.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-10">
      <section aria-label="نتایج دقیق جستجوی هوشمند">
        <h2 className="font-display text-lg font-semibold">
          نتایج دقیق{" "}
          <span className="text-sm font-normal text-muted">
            ({formatNumber(exactResults.length)} کالا)
          </span>
        </h2>

        {exactResults.length > 0 ? (
          <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {exactResults.map(({ gear, estimatedTotalRial, estimatedTotalToman }) => (
              <GearCard
                key={gear.id}
                gear={gear}
                estimatedTotalRial={estimatedTotalRial}
                estimatedTotalToman={estimatedTotalToman}
                estimatedDays={interpreted.days}
              />
            ))}
          </div>
        ) : (
          <p className="mt-3 rounded-lg border border-border bg-surface-muted px-4 py-3 text-sm text-muted">
            نتیجه دقیقی برای این درخواست پیدا نشد.
            {alternatives.length > 0
              ? " نزدیک‌ترین گزینه‌ها را در بخش جایگزین‌ها ببینید."
              : " درخواست را کمی تغییر دهید یا از جستجوی دستی استفاده کنید."}
          </p>
        )}
      </section>

      {alternatives.length > 0 && (
        <section aria-label="گزینه‌های جایگزین">
          <h2 className="font-display text-lg font-semibold">
            گزینه‌های جایگزین{" "}
            <span className="text-sm font-normal text-muted">
              ({formatNumber(alternatives.length)} کالا)
            </span>
          </h2>
          <p className="mt-1 text-sm text-muted">
            این‌ها دقیقاً همان چیزی نیستند که خواستید؛ دلیل پیشنهاد هرکدام
            رویش نوشته شده است.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {alternatives.map(({ reason, result: item }) => (
              <div key={item.gear.id} className="flex h-full flex-col gap-2">
                <p className="rounded-md border border-primary/25 bg-primary/10 px-3 py-2 text-xs">
                  <span className="font-medium">دلیل جایگزینی: </span>
                  {reason}
                </p>
                <div className="flex-1">
                  <GearCard
                    gear={item.gear}
                    estimatedTotalRial={item.estimatedTotalRial}
                    estimatedTotalToman={item.estimatedTotalToman}
                    estimatedDays={interpreted.days}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
