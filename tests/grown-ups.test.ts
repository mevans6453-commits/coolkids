import { describe, expect, it } from "vitest";
import { isGrownUpEvent, isPublicEvent } from "@/lib/event-visibility";
import { isLiveMusicEvent } from "@/lib/grown-ups";
import { grownUpEventPath } from "@/lib/event-slug";

describe("grown-up visibility", () => {
  it("keeps adult events off the kids listings", () => {
    const adult = {
      status: "published" as const,
      event_type: "not_for_kids" as const,
      not_for_kids_reason: "trivia",
    };
    expect(isPublicEvent(adult)).toBe(false);
    expect(isGrownUpEvent(adult)).toBe(true);
  });

  it("hides senior adult events from Cool Parents", () => {
    expect(
      isGrownUpEvent({
        status: "published",
        event_type: "not_for_kids",
        name: "AARP Driving Course",
        not_for_kids_reason: "AARP/senior program",
      })
    ).toBe(false);
  });

  it("hides closures and wrong-audience rows from the grown-ups list", () => {
    expect(
      isGrownUpEvent({
        status: "published",
        event_type: "not_for_kids",
        not_for_kids_reason: "Holiday/closure (not an event)",
      })
    ).toBe(false);
    expect(
      isGrownUpEvent({
        status: "published",
        event_type: "not_for_kids",
        not_for_kids_reason: "Wrong audience",
      })
    ).toBe(false);
  });
});

describe("grown-up helpers", () => {
  it("detects concerts and live music from names, reasons, or show categories", () => {
    expect(
      isLiveMusicEvent({
        name: "Adult Tribute Concert",
        description: null,
        categories: ["shows-performances"],
        not_for_kids_reason: "Adult tribute concert",
      })
    ).toBe(true);
    expect(
      isLiveMusicEvent({
        name: "Chair Yoga for Seniors",
        description: "Gentle stretching",
        categories: ["education"],
        not_for_kids_reason: "senior program",
      })
    ).toBe(false);
  });

  it("builds grown-up event paths", () => {
    expect(
      grownUpEventPath({
        id: "5e76eb36-f6a9-481d-896f-81235035f700",
        name: "Atrium Holiday Pop-Up Bar",
      })
    ).toBe("/grown-ups/atrium-holiday-pop-up-bar-5e76eb36");
  });
});
