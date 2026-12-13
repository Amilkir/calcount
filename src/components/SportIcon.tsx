import type { ComponentProps } from "react";
import type { WorkoutType } from "@/generated/prisma/enums";
import { parseWorkoutActivityId, type ActivityId, type Sport } from "@/lib/sports";
import {
  FlameIcon,
  SportBasketballIcon,
  SportCyclingIcon,
  SportFootballIcon,
  SportOtherIcon,
  SportPadelIcon,
  SportRugbyIcon,
  SportRunningIcon,
  SportSwimmingIcon,
  SportTennisIcon,
  SportVolleyballIcon,
} from "./icons";

type IconProps = ComponentProps<typeof SportOtherIcon>;

const WORKOUT_ICONS: Record<WorkoutType, (props: IconProps) => React.JSX.Element> = {
  HIIT: FlameIcon,
  RUNNING: SportRunningIcon,
  FUNCTIONAL: SportOtherIcon,
  STRENGTH: SportOtherIcon,
  YOGA_PILATES: SportOtherIcon,
};

const SPORT_ICONS: Record<Sport, (props: IconProps) => React.JSX.Element> = {
  FOOTBALL: SportFootballIcon,
  BASKETBALL: SportBasketballIcon,
  PADEL: SportPadelIcon,
  TENNIS: SportTennisIcon,
  RUNNING: SportRunningIcon,
  CYCLING: SportCyclingIcon,
  SWIMMING: SportSwimmingIcon,
  VOLLEYBALL: SportVolleyballIcon,
  RUGBY: SportRugbyIcon,
  OTHER: SportOtherIcon,
};

/** Ícono del deporte o entrenamiento dentro de una ficha redondeada con el color de la marca. */
export default function SportIcon({
  sport,
  size = 18,
  className = "",
}: {
  sport: ActivityId;
  size?: number;
  className?: string;
}) {
  const workout = parseWorkoutActivityId(sport);
  const Glyph = workout ? WORKOUT_ICONS[workout] : SPORT_ICONS[sport as Sport];
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-lg bg-lagoon-50 text-lagoon-700 ${className}`}
      style={{ width: size + 14, height: size + 14 }}
    >
      <Glyph size={size} />
    </span>
  );
}
