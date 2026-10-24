import { LumiOrb, lumiOrbLarge } from "@/components/layout/LumiIsland";
import { cn } from "@/lib/utils";

// Asistan başlığındaki Lumi küresi (dekoratif): mobil 44 px (P2), ≥1024 52 px (P3). Kabuğun LumiOrb'u; büyük küre
// malzemesi ve prototipteki parlama kutuları. Boyut kırılımla değiştiği için iki küre çizilir, biri gizlidir.
export function AssistantOrb({ className }: { className?: string }) {
  return (
    <>
      <LumiOrb
        size={44}
        glare={{ left: 9, top: 7, width: 15, height: 8 }}
        {...lumiOrbLarge}
        className={cn("block lg:hidden", className)}
      />
      <LumiOrb
        size={52}
        glare={{ left: 11, top: 8, width: 17, height: 9 }}
        {...lumiOrbLarge}
        className={cn("hidden lg:block", className)}
      />
    </>
  );
}
