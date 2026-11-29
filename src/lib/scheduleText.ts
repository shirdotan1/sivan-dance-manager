/** Hebrew counts of the studio space strip: none, one, many. */
const count = (n: number, none: string, one: string, many: string) => (n === 0 ? none : n === 1 ? one : `${n} ${many}`);

export const slotsText = (n: number) => count(n, "אין משבצות שבועיות", "משבצת שבועית אחת", "משבצות שבועיות");
export const groupsText = (n: number) => count(n, "אין קבוצות", "קבוצה אחת", "קבוצות");
export const attentionText = (n: number) => count(n, "", "תאריך אחד דורש תשומת לב", "תאריכים דורשים תשומת לב");
