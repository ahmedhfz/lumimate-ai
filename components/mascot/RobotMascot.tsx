import { Bot } from "lucide-react";
import { assets } from "@/lib/assets";
import { cn } from "@/lib/utils";
import { AssetImage } from "@/components/ui/AssetImage";

type RobotMascotProps = {
  small?: boolean;
  className?: string;
};

// Robot maskot: büyük/küçük varyant arasında seçim yapar ve fallback sağlar.
export function RobotMascot({ small = false, className }: RobotMascotProps) {
  return (
    <AssetImage
      src={small ? assets.robotSmall : assets.robot}
      alt="NoraMate AI robot maskotu"
      className={cn(
        small ? "h-20 w-20 rounded-[22px]" : "h-40 w-44 xl:h-48 xl:w-52",
        "bg-transparent",
        className,
      )}
      imageClassName="p-1"
      withBackdrop
      fallback={
        <div
          className={cn(
            "grid place-items-center rounded-[inherit] bg-gradient-to-br from-white via-[#F3EDFF] to-[#E6DBFF] text-primary shadow-soft",
            small ? "h-20 w-20" : "h-40 w-44",
          )}
        >
          <div className="grid place-items-center rounded-[28px] bg-primary-soft p-5 text-white shadow-button">
            <Bot size={small ? 28 : 48} strokeWidth={2.2} />
          </div>
        </div>
      }
    />
  );
}
