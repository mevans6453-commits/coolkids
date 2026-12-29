import { describe, expect, it } from "vitest";
import {
  displayStartTime,
  isJunkSaveTitle,
  junkEventTitleReason,
  normalizeImpliedMidnight,
  notForKidsReason,
  prepareEventForSave,
  sanitizeEventText,
} from "@/lib/event-quality";

describe("junk event titles", () => {
  it("rejects date and time range titles", () => {
    expect(isJunkSaveTitle("January 2, 2027 @ 10:00 am - 2:00 pm")).toBe(true);
    expect(isJunkSaveTitle("January 23, 2027 7:00 PM –9:00 PM")).toBe(true);
    expect(isJunkSaveTitle("December 19, 2026")).toBe(true);
    expect(isJunkSaveTitle("December 21, 2026 to January 18, 2027")).toBe(true);
  });

  it("rejects image alt text and annual reports", () => {
    expect(junkEventTitleReason("!A top-down view of a busy indoor space")).toBe("image alt text");
    expect(junkEventTitleReason("A top-down view of the museum lobby")).toBe("image alt text");
    expect(junkEventTitleReason("2021-2022 Annual Report")).toBe("annual report");
  });

  it("rejects very short non-event phrases", () => {
    expect(isJunkSaveTitle("TBD")).toBe(true);
    expect(isJunkSaveTitle("More")).toBe(true);
  });

  it("keeps real event names that mention a month", () => {
    expect(isJunkSaveTitle("December Scout Merit Badge Clinic")).toBe(false);
    expect(isJunkSaveTitle("July 4th Parade")).toBe(false);
    expect(isJunkSaveTitle("Spring Egg Hunt")).toBe(false);
  });
});

describe("not-for-kids rules", () => {
  it("flags adult nightlife, galas, trivia, and bingo without a family marker", () => {
    expect(notForKidsReason("Atrium Holiday Pop-Up Bar")).toBeTruthy();
    expect(notForKidsReason("Wine Down Wednesday")).toBeTruthy();
    expect(notForKidsReason("Beer Tasting Flight")).toBeTruthy();
    expect(notForKidsReason("Cocktail Class")).toBeTruthy();
    expect(notForKidsReason("New Year's Eve 21+ Party")).toBeTruthy();
    expect(notForKidsReason("Beastly Feast Gala")).toBeTruthy();
    expect(notForKidsReason("Georgia Aquarium Educators' Ball")).toBeTruthy();
    expect(notForKidsReason("Parkinson's Support Group")).toBeTruthy();
    expect(notForKidsReason("Trivia at Canton Cigar Company")).toBeTruthy();
    expect(notForKidsReason("Adult BINGO")).toBe("adult bingo");
    expect(notForKidsReason("BINGO NORTH PARK")).toBe("bingo");
    expect(notForKidsReason("Educator Appreciation Day")).toBeTruthy();
    expect(notForKidsReason("Red Cross Blood Drive")).toBeTruthy();
    expect(notForKidsReason("Drop-In Studio for Adults")).toBeTruthy();
  });

  it("does not flag family bingo or kids sports", () => {
    expect(notForKidsReason("Family Bingo Night")).toBeNull();
    expect(notForKidsReason("Kids Bingo at the Library")).toBeNull();
    expect(notForKidsReason("Youth Basketball Skills")).toBeNull();
    expect(notForKidsReason("Saturday Storytime")).toBeNull();
  });
});

describe("HTML stripping and midnight placeholders", () => {
  it("strips Elementor markup and nbsp from descriptions", () => {
    expect(
      sanitizeEventText('<div class="elementor-widget"><p>Storytime&nbsp;today</p></div>')
    ).toBe("Storytime today");
  });

  it("clears midnight when the source never named a clock time", () => {
    expect(normalizeImpliedMidnight("12:00 AM", "Holiday Model Trains", "Annual exhibition")).toBeNull();
    expect(displayStartTime("12 AM", "Museum closing at 3PM", "")).toBeNull();
  });

  it("keeps midnight when the listing explicitly says so", () => {
    expect(
      normalizeImpliedMidnight(
        "12:00 AM",
        "New Year's Eve - Fireworks!",
        "December 31 12:00 AM Celebrate New Year's Eve with us!"
      )
    ).toBe("12:00 AM");
  });

  it("sanitizes a scraped event before save", () => {
    const prepared = prepareEventForSave({
      name: "Storytime",
      description: "<p>Join us&nbsp;inside</p>",
      start_time: "12:00 AM",
      end_time: "11:59 PM",
    });
    expect(prepared.description).toBe("Join us inside");
    expect(prepared.start_time).toBeNull();
    expect(prepared.end_time).toBeNull();
  });
});
