"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";

import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { GearCard } from "@/components/gear/gear-card";
import {
  AiSearchPanel,
  AiSearchResults,
} from "@/components/gear/ai-search-panel";
import { api } from "@/lib/api";
import {
  aiSearch,
  aiSearchErrorMessage,
  type AiSearchResult,
} from "@/lib/ai-search";
import { toGearItem, type ApiGear } from "@/lib/gear";
import { gearItems as mockGear, categories as mockCategories } from "@/lib/content";
import { formatNumber, normalizeFa } from "@/lib/format";
import type { Category, GearItem } from "@/types";

const PAGE_SIZE = 6;

/** Price buckets in Rial (the API stores Rial, the UI shows Toman). */
const PRICE_BUCKETS: Record<string, { min?: number; max?: number }> = {
  "0-30000000": { max: 30_000_000 },
  "30000000-60000000": { min: 30_000_000, max: 60_000_000 },
  "60000000-": { min: 60_000_000 },
};

type SortKey = "recommended" | "price-asc" | "price-desc" | "rating";

interface GearResponse {
  success: boolean;
  message: string;
  data: ApiGear[];
  meta?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

interface CategoryResponse {
  success: boolean;
  message: string;
  data: Category[];
}

function GearListingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  // The URL is the single source of truth for the applied filters, so a
  // deep link such as `/gear?category=cameras` (home-page tiles) actually
  // filters the list, and back/forward keep working.
  const category = searchParams.get("category") ?? "all";
  const appliedSearch = searchParams.get("search") ?? searchParams.get("q") ?? "";

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [items, setItems] = useState<GearItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);

  // Draft value for the text box — only promoted to the URL on Enter/blur.
  const [searchDraft, setSearchDraft] = useState(appliedSearch);
  const [priceRange, setPriceRange] = useState("all");
  const [sort, setSort] = useState<SortKey>("recommended");

  const [page, setPage] = useState(1);

  // --------------------------------------------------
  // AI search state
  //
  // While `aiResult` is set, the manual filter row/grid are hidden (they
  // would visibly disagree with the AI filters) and the AI sections show
  // instead. Manual state and the URL params are left untouched, so
  // clearing the AI result restores manual browsing exactly as it was.
  // The AI query is deliberately not written to the URL.
  // --------------------------------------------------

  const [aiQuery, setAiQuery] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");
  const [aiResult, setAiResult] = useState<AiSearchResult | null>(null);
  const aiInFlight = useRef(false);

  async function handleAiSubmit() {
    const query = aiQuery.trim();
    if (!query || aiInFlight.current) return;

    aiInFlight.current = true;
    setAiLoading(true);
    setAiError("");

    try {
      const result = await aiSearch(query);
      setAiResult(result);
    } catch (err) {
      // Fall back to manual browsing: drop any previous AI result so the
      // manual controls/grid come back, and explain in Persian.
      setAiResult(null);
      setAiError(aiSearchErrorMessage(err));
    } finally {
      aiInFlight.current = false;
      setAiLoading(false);
    }
  }

  function clearAiSearch() {
    // Keep the typed query so it can be edited and re-submitted; only the
    // applied AI state (chips/results) is cleared.
    setAiResult(null);
    setAiError("");
  }

  // --------------------------------------------------
  // Fetch gear + categories
  // --------------------------------------------------

  useEffect(() => {
    async function fetchData() {
      try {
        setLoading(true);
        setError("");

        const [gearResponse, categoryResponse] = await Promise.all([
          api.get<GearResponse>("/gear?limit=100", {
            auth: false,
          }),

          api.get<CategoryResponse>("/categories", {
            auth: false,
          }),
        ]);

        // -----------------------------
        // Gear response
        // -----------------------------

        if (!gearResponse || !Array.isArray(gearResponse.data)) {
          throw new Error("Invalid gear response from server.");
        }

        const mappedGear = gearResponse.data.map(toGearItem);

        setItems(mappedGear);

        // -----------------------------
        // Category response
        // -----------------------------

        if (categoryResponse && Array.isArray(categoryResponse.data)) {
          setCategories(categoryResponse.data);
        } else {
          setCategories([]);
        }
      } catch {
        // Backend not available yet — fall back to bundled demo data.
        setItems(mockGear);
        setCategories(mockCategories);
        setError("");
      } finally {
        setLoading(false);
      }
    }

    fetchData();
  }, []);

  // --------------------------------------------------
  // URL writers
  // --------------------------------------------------

  function pushParams(next: { category?: string; search?: string }) {
    const params = new URLSearchParams(searchParams.toString());

    if (next.category !== undefined) {
      if (next.category === "all") params.delete("category");
      else params.set("category", next.category);
    }

    if (next.search !== undefined) {
      if (next.search.trim()) params.set("search", next.search.trim());
      else params.delete("search");
      params.delete("q");
    }

    const query = params.toString();
    router.replace(query ? `/gear?${query}` : "/gear", { scroll: false });
  }

  function handleCategoryChange(value: string) {
    setPage(1);
    pushParams({ category: value });
  }

  function commitSearch() {
    setPage(1);
    pushParams({ search: searchDraft });
  }

  function handlePriceChange(value: string) {
    setPriceRange(value);
    setPage(1);
  }

  function handleSortChange(value: SortKey) {
    setSort(value);
    setPage(1);
  }

  function clearFilters() {
    setSearchDraft("");
    setPriceRange("all");
    setSort("recommended");
    setPage(1);
    router.replace("/gear", { scroll: false });
  }

  // --------------------------------------------------
  // Filter + sort
  // --------------------------------------------------

  const filtered = useMemo(() => {
    let result = [...items];

    // Search — normalised so Persian/Arabic letter variants and digits match.
    const searchTerm = normalizeFa(appliedSearch);

    if (searchTerm) {
      result = result.filter((gear) => {
        const haystack = normalizeFa(
          [gear.title, gear.brand, gear.description].filter(Boolean).join(" "),
        );

        return haystack.includes(searchTerm);
      });
    }

    // Category
    if (category !== "all") {
      result = result.filter((gear) => gear.category?.slug === category);
    }

    // Price
    const bucket = PRICE_BUCKETS[priceRange];

    if (bucket) {
      result = result.filter((gear) => {
        const price = Number(gear.pricePerDay ?? 0);

        if (bucket.min !== undefined && price < bucket.min) return false;
        if (bucket.max !== undefined && price > bucket.max) return false;

        return true;
      });
    }

    // Sort
    switch (sort) {
      case "price-asc":
        result.sort(
          (a, b) => Number(a.pricePerDay ?? 0) - Number(b.pricePerDay ?? 0),
        );
        break;

      case "price-desc":
        result.sort(
          (a, b) => Number(b.pricePerDay ?? 0) - Number(a.pricePerDay ?? 0),
        );
        break;

      case "rating":
        result.sort((a, b) => Number(b.rating ?? 0) - Number(a.rating ?? 0));
        break;

      case "recommended":
      default:
        break;
    }

    return result;
  }, [items, appliedSearch, category, priceRange, sort]);

  // --------------------------------------------------
  // Pagination
  // --------------------------------------------------

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));

  const safePage = Math.min(page, totalPages);

  const paged = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  // --------------------------------------------------
  // UI
  // --------------------------------------------------

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="mb-8">
          <h1 className="font-display text-2xl font-semibold sm:text-3xl">
            جستجوی کالا
          </h1>

          <p className="mt-1 text-sm text-muted">
            {aiLoading
              ? "در حال جستجوی هوشمند..."
              : aiResult
                ? aiResult.interpreted.isRentalSearch
                  ? `${formatNumber(aiResult.exactResults.length)} نتیجه دقیق و ${formatNumber(aiResult.alternatives.length)} گزینه جایگزین برای درخواست شما.`
                  : "نتایج جستجوی هوشمند"
                : loading
                  ? "در حال بارگذاری کالاها..."
                  : `${formatNumber(filtered.length)} آگهی مطابق فیلترهای شما.`}
          </p>
        </div>

        {/* Error */}
        {error && !loading && (
          <div className="mb-6 rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
            {error}
          </div>
        )}

        {/* AI natural-language search */}
        <AiSearchPanel
          query={aiQuery}
          onQueryChange={setAiQuery}
          onSubmit={handleAiSubmit}
          loading={aiLoading}
          error={aiError}
          result={aiResult}
          onClear={clearAiSearch}
        />

        {/* AI loading skeletons (first search, before any result) */}
        {aiLoading && !aiResult && (
          <div
            className="mb-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3"
            aria-hidden="true"
          >
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="space-y-3">
                <Skeleton className="aspect-[4/3] w-full" />
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-1/3" />
              </div>
            ))}
          </div>
        )}

        {/* AI results replace the manual listing while applied */}
        {aiResult ? (
          <div
            aria-busy={aiLoading}
            className={aiLoading ? "pointer-events-none opacity-60" : undefined}
          >
            <AiSearchResults result={aiResult} />
          </div>
        ) : (
          <>
        {/* Filters */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          {/* Search */}
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />

            <Input
              placeholder="جستجو بر اساس نام یا برند کالا..."
              className="ps-9"
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              onBlur={commitSearch}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitSearch();
              }}
              aria-label="جستجوی کالا"
            />
          </div>

          {/* Category */}
          <Select value={category} onValueChange={handleCategoryChange}>
            <SelectTrigger className="sm:w-48">
              <SelectValue placeholder="دسته‌بندی" />
            </SelectTrigger>

            <SelectContent>
              <SelectItem value="all">همه دسته‌بندی‌ها</SelectItem>

              {categories.map((c) => (
                <SelectItem key={c.id} value={c.slug}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Price — the API stores Rial, so the buckets are in Rial too. */}
          <Select value={priceRange} onValueChange={handlePriceChange}>
            <SelectTrigger className="sm:w-44">
              <SelectValue placeholder="بازه قیمت" />
            </SelectTrigger>

            <SelectContent>
              <SelectItem value="all">هر قیمتی</SelectItem>

              <SelectItem value="0-30000000">تا ۳ میلیون تومان</SelectItem>

              <SelectItem value="30000000-60000000">
                ۳ تا ۶ میلیون تومان
              </SelectItem>

              <SelectItem value="60000000-">بالای ۶ میلیون تومان</SelectItem>
            </SelectContent>
          </Select>

          {/* Sort */}
          <Select
            value={sort}
            onValueChange={(value) => handleSortChange(value as SortKey)}
          >
            <SelectTrigger className="sm:w-44">
              <SelectValue placeholder="مرتب‌سازی" />
            </SelectTrigger>

            <SelectContent>
              <SelectItem value="recommended">پیشنهادی</SelectItem>

              <SelectItem value="price-asc">قیمت: کم به زیاد</SelectItem>

              <SelectItem value="price-desc">قیمت: زیاد به کم</SelectItem>

              <SelectItem value="rating">بیشترین امتیاز</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Gear grid */}
        <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {loading
            ? Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="space-y-3">
                  <Skeleton className="aspect-[4/3] w-full" />
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-4 w-1/3" />
                </div>
              ))
            : paged.map((gear) => <GearCard key={gear.id} gear={gear} />)}
        </div>

        {/* Empty state */}
        {!loading && !error && filtered.length === 0 && (
          <div className="mt-16 flex flex-col items-center justify-center text-center">
            <h2 className="text-lg font-semibold">کالایی یافت نشد</h2>

            <p className="mt-2 max-w-md text-sm text-muted">
              هیچ کالایی با این فیلترها مطابقت ندارد. جستجو یا فیلترها را تغییر
              دهید.
            </p>

            <Button variant="outline" className="mt-4" onClick={clearFilters}>
              حذف فیلترها
            </Button>
          </div>
        )}

        {/* Pagination */}
        {!loading && filtered.length > 0 && totalPages > 1 && (
          <div className="mt-10 flex items-center justify-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={safePage === 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              قبلی
            </Button>

            <span className="px-2 text-sm text-muted">
              صفحه {formatNumber(safePage)} از {formatNumber(totalPages)}
            </span>

            <Button
              variant="outline"
              size="sm"
              disabled={safePage === totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              بعدی
            </Button>
          </div>
        )}
          </>
        )}
      </main>

      <Footer />
    </div>
  );
}

export default function GearListingPage() {
  // `useSearchParams` must sit inside a Suspense boundary in the App Router.
  return (
    <Suspense fallback={null}>
      <GearListingContent />
    </Suspense>
  );
}
