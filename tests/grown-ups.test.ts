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

  it("shows concerts on both the kids calendar and Cool Parents", () => {
    const concert = {
      status: "published" as const,
      event_type: "event" as const,
      name: "Matchbox Twenty - 30",
      description: null,
      categories: ["music", "shows-performances"],
      not_for_kids_reason: null,
      age_range_min: null,
      age_range_max: null,
    };
    expect(isPublicEvent(concert)).toBe(true);
    expect(isGrownUpEvent(concert)).toBe(true);
  });

  it("keeps toddler music classes and venue hours off Cool Parents", () => {
    expect(
      isGrownUpEvent({
        status: "published",
        event_type: "event",
        name: "Toddler Music Class",
        categories: ["music"],
      })
    ).toBe(false);
    expect(
      isGrownUpEvent({
        status: "published",
        event_type: "hours",
        name: "On the Border The Ultimate Eagles Tribute",
        categories: ["music", "shows-performances"],
      })
    ).toBe(false);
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
        name: "Kings of Leon",
        description: null,
        categories: ["music"],
        not_for_kids_reason: null,
        event_type: "event",
      })
    ).toBe(true);
    expect(
      isLiveMusicEvent({
        name: "Saturday Storytime Sing-Along",
        description: "Songs for toddlers",
        categories: ["music", "storytime"],
        not_for_kids_reason: null,
        event_type: "event",
      })
    ).toBe(false);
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
