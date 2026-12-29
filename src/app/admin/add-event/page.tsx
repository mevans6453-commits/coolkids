import { createClient } from "@/lib/supabase/server";
import AddEventForm from "@/components/admin/add-event-form";

export const revalidate = 0;

export const metadata = {
  title: "Add Event - CoolKids",
  description: "Add a family event to CoolKids.",
};

export default async function AdminAddEventPage() {
  const supabase = await createClient();

  const { data: venues } = await supabase
    .from("venues")
    .select("id, name, city")
    .eq("is_active", true)
    .order("name");

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-3xl font-bold text-gray-900">Quick Add Event</h1>
      <p className="mt-2 text-gray-600">
        Manually add an event that the scraper can&apos;t pick up automatically.
      </p>

      <AddEventForm venues={venues ?? []} />
    </div>
  );
}
