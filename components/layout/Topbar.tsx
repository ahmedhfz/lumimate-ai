import { CalendarDays, Search } from "lucide-react";
import { dateLabel } from "@/lib/mock-data";

// Üst bar: arama alanı ve sabit demo tarih bilgisini gösterir.
export function Topbar() {
  return (
    <header className="mb-6 flex flex-col gap-3 lg:absolute lg:right-0 lg:top-0 lg:z-20 lg:mb-0 lg:flex-row lg:items-center lg:justify-end">
      <label className="relative block w-full lg:w-[250px] xl:w-[280px]">
        <Search
          size={19}
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#7780A0]"
        />
        <input
          placeholder="Ara..."
          className="h-12 w-full rounded-[15px] border border-[#DCD6EE] bg-white/82 pl-11 pr-4 text-sm font-medium text-ink shadow-soft outline-none transition placeholder:text-[#8B92AD] focus:border-primary/50"
        />
      </label>
      <div className="inline-flex h-12 items-center gap-2.5 rounded-[15px] border border-[#E1DAF0] bg-lilac/70 px-4 text-sm font-semibold text-primary shadow-soft">
        <CalendarDays size={19} />
        {dateLabel}
      </div>
    </header>
  );
}
