const springSnappy = {
  type: "spring",
  stiffness: 420,
  damping: 34,
  mass: 0.82,
} as const;

const springSoft = {
  type: "spring",
  stiffness: 360,
  damping: 32,
  mass: 0.9,
} as const;

export const motionTransitions = {
  springSnappy,
  springSoft,
  fade: { duration: 0.2, ease: "easeOut" },
  exit: { duration: 0.18, ease: "easeIn" },
  hover: { type: "spring", stiffness: 520, damping: 32, mass: 0.7 },
} as const;

export const modalBackdropVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: motionTransitions.fade },
  exit: { opacity: 0, transition: motionTransitions.exit },
} as const;

export const modalSurfaceVariants = {
  hidden: { opacity: 0, y: 34, scale: 0.965, filter: "blur(8px)" },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    filter: "blur(0px)",
    transition: motionTransitions.springSoft,
  },
  exit: {
    opacity: 0,
    y: 22,
    scale: 0.975,
    filter: "blur(6px)",
    transition: motionTransitions.exit,
  },
} as const;

export const toastVariants = {
  hidden: { opacity: 0, y: -26, x: "-50%", scale: 0.965, filter: "blur(6px)" },
  visible: {
    opacity: 1,
    y: 0,
    x: "-50%",
    scale: 1,
    filter: "blur(0px)",
    transition: motionTransitions.springSnappy,
  },
  exit: {
    opacity: 0,
    y: -18,
    x: "-50%",
    scale: 0.975,
    filter: "blur(5px)",
    transition: motionTransitions.exit,
  },
} as const;

export const popupToastVariants = {
  hidden: { opacity: 0, y: 18, scale: 0.97, filter: "blur(5px)" },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    filter: "blur(0px)",
    transition: motionTransitions.springSnappy,
  },
  exit: {
    opacity: 0,
    y: 14,
    scale: 0.975,
    filter: "blur(4px)",
    transition: motionTransitions.exit,
  },
} as const;

export const centeredPopupToastVariants = {
  hidden: { opacity: 0, x: "-50%", y: 18, scale: 0.97, filter: "blur(5px)" },
  visible: {
    opacity: 1,
    x: "-50%",
    y: 0,
    scale: 1,
    filter: "blur(0px)",
    transition: motionTransitions.springSnappy,
  },
  exit: {
    opacity: 0,
    x: "-50%",
    y: 14,
    scale: 0.975,
    filter: "blur(4px)",
    transition: motionTransitions.exit,
  },
} as const;

export const floatingNavPanelVariants = {
  hidden: { opacity: 0, y: 20, scale: 0.96, filter: "blur(2px)" },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    filter: "blur(0px)",
    transition: { duration: 0.24, ease: "easeOut" },
  },
  exit: {
    opacity: 0,
    y: 18,
    scale: 0.96,
    filter: "blur(2px)",
    transition: motionTransitions.exit,
  },
} as const;

export const floatingNavItemVariants = {
  hidden: { opacity: 0, y: 40, scale: 0.5, filter: "blur(4px)" },
  visible: (index: number) => ({
    opacity: 1,
    y: 0,
    scale: 1,
    filter: "blur(0px)",
    transition: {
      ...motionTransitions.springSnappy,
      delay: index * 0.045,
    },
  }),
  exit: (index: number) => ({
    opacity: 0,
    y: 24,
    scale: 0.78,
    filter: "blur(3px)",
    transition: {
      ...motionTransitions.exit,
      delay: Math.max(0, 3 - index) * 0.02,
    },
  }),
} as const;

export const tapScale = { scale: 0.97 } as const;
export const liftHover = { y: -2 } as const;

export function toastProgressTransition(durationMs: number) {
  return {
    duration: durationMs / 1000,
    ease: "linear",
  } as const;
}
