export type EditorialCategoryKey = "actualite" | "communique" | "evenement" | "victoire";

export interface EditorialCategoryMeta {
  key: EditorialCategoryKey | string;
  label: string;
  color: string;
  badgeClass: string;
  chipActiveClass: string;
}

export const EDITORIAL_CATEGORIES: Record<EditorialCategoryKey, EditorialCategoryMeta> = {
  actualite: {
    key: "actualite",
    label: "Actualité",
    color: "#dc2626",
    badgeClass: "bg-red-600 text-white hover:bg-red-600",
    chipActiveClass: "border-red-600 bg-red-600 text-white",
  },
  communique: {
    key: "communique",
    label: "Communiqué",
    color: "#0f766e",
    badgeClass: "bg-teal-700 text-white hover:bg-teal-700",
    chipActiveClass: "border-teal-700 bg-teal-700 text-white",
  },
  evenement: {
    key: "evenement",
    label: "Événement",
    color: "#334155",
    badgeClass: "bg-slate-700 text-white hover:bg-slate-700",
    chipActiveClass: "border-slate-800 bg-slate-800 text-white",
  },
  victoire: {
    key: "victoire",
    label: "Victoire syndicale",
    color: "#15803d",
    badgeClass: "bg-emerald-700 text-white hover:bg-emerald-700",
    chipActiveClass: "border-emerald-700 bg-emerald-700 text-white",
  },
};

export const EDITORIAL_CATEGORY_LIST = Object.values(EDITORIAL_CATEGORIES);

export function getCategoryMeta(category: string | null | undefined): EditorialCategoryMeta | null {
  if (!category) return null;
  if (category in EDITORIAL_CATEGORIES) {
    return EDITORIAL_CATEGORIES[category as EditorialCategoryKey];
  }
  return {
    key: category,
    label: category,
    color: "#475569",
    badgeClass: "bg-slate-600 text-white hover:bg-slate-600",
    chipActiveClass: "border-slate-700 bg-slate-700 text-white",
  };
}

export function stripHtml(html: string | null | undefined): string {
  if (!html) return "";
  return html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
}

export function formatEditorialDate(dateString: string | null | undefined): string {
  if (!dateString) return "";
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("fr-FR", {
    timeZone: "Europe/Paris",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function getEditorialExcerpt(
  item: { excerpt?: string | null; content?: string | null },
  maxLength = 160,
): string {
  if (item.excerpt?.trim()) return item.excerpt.trim();
  const text = stripHtml(item.content);
  if (!text) return "";
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength).trimEnd()}…`;
}

export function estimateReadingMinutes(html: string | null | undefined): number {
  const words = stripHtml(html).split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}
