import { Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";

type TodayHeroProps = {
  firstName: string;
  onCreateTask: () => void;
};

export function TodayHero({ firstName, onCreateTask }: TodayHeroProps) {
  return (
    <section className="flex max-w-[760px] flex-col gap-3 sm:items-start">
      <div>
        {/* xl+'da Topbar sağ üstte overlay; uzun isim onun altına girmek yerine alt satıra kırılır. */}
        <h1 className="text-[34px] font-semibold leading-tight tracking-normal text-ink [overflow-wrap:anywhere] xl:max-w-[25rem]">
          Günaydın {firstName}
        </h1>
        <p className="mt-1.5 text-base font-normal text-[#4F4A68]">
          Bugün için en net odağı seç, görevleri tamamla ve ilerlemeni koru.
        </p>
      </div>
      <Button size="lg" className="w-full shrink-0 sm:w-auto" onClick={onCreateTask}>
        <Plus size={20} /> Görev ekle
      </Button>
    </section>
  );
}
