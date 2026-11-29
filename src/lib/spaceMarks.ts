import type { Space } from "@/lib/types";

/**
 * Calendar marks by space (the calendar only — group and project colors stay
 * everywhere else). Color and shape together, set in globals.css under
 * .space-mark[data-space]; the short name is written next to the mark.
 */
export const SPACE_SHORT: Record<Space["id"], string> = {
  "balance-studio": "באלאנס",
  "new-high-school": "תיכון",
  "private-lessons": "פרטי",
};

export const spaceShort = (id: string) => SPACE_SHORT[id as Space["id"]] ?? "";
