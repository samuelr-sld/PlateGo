import React, { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  LinearTransition,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from 'react-native-svg';
import { MIN_TOUCH, motion, radius, space, type, useTheme } from './theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

let a11yReduceMotion = false;
const subs = new Set();
const notify = (v) => {
  a11yReduceMotion = !!v;
  subs.forEach((fn) => fn());
};
AccessibilityInfo.isReduceMotionEnabled?.().then(notify).catch(() => {});
AccessibilityInfo.addEventListener?.('reduceMotionChanged', notify);

export const useMotionReduced = () => {
  const reanimatedReduced = useReducedMotion();
  const a11yReduced = useSyncExternalStore(
    (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    () => a11yReduceMotion
  );
  return Boolean(reanimatedReduced || a11yReduced);
};

// Staggered UI-thread entrance for dashboard/list blocks (instant when reduced-motion is enabled).
export const FadeInUp = ({ children, index = 0, delay, duration, distance = 14, style }) => {
  const reduced = useMotionReduced();
  const opacity = useSharedValue(reduced ? 1 : 0);
  const translateY = useSharedValue(reduced ? 0 : distance);

  useEffect(() => {
    if (reduced) {
      opacity.value = 1;
      translateY.value = 0;
      return;
    }
    const wait = delay ?? Math.min(index, 8) * motion.stagger;
    const dur = duration ?? motion.enter;
    const cfg = { duration: dur, easing: Easing.out(Easing.cubic) };
    opacity.value = withDelay(wait, withTiming(1, cfg));
    translateY.value = withDelay(wait, withTiming(0, cfg));
  }, [reduced, index, delay, duration, opacity, translateY]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  return <Animated.View style={[style, animStyle]}>{children}</Animated.View>;
};

// UI-thread spring press feedback wrapper (never passes a function to Pressable `style`).
export const SpringPress = ({
  children,
  onPress,
  onPressIn,
  onPressOut,
  disabled = false,
  scaleTo = motion.pressScale,
  style,
  pressedStyle,
  ...rest
}) => {
  const reduced = useMotionReduced();
  const scale = useSharedValue(1);
  const [pressed, setPressed] = useState(false);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View style={[style, animStyle]}>
      <Pressable
        {...rest}
        disabled={disabled}
        onPress={onPress}
        onPressIn={(e) => {
          if (!disabled) {
            setPressed(true);
            if (!reduced) scale.value = withTiming(scaleTo, { duration: motion.pressIn, easing: Easing.out(Easing.cubic) });
          }
          onPressIn?.(e);
        }}
        onPressOut={(e) => {
          setPressed(false);
          if (!reduced) scale.value = withTiming(1, { duration: motion.pressOut, easing: Easing.out(Easing.cubic) });
          onPressOut?.(e);
        }}
        style={[!disabled && pressed && (pressedStyle ?? { opacity: 0.9 })]}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
};

// Progressive-disclosure card with smooth height layout transition & rotating chevron.
export const Expandable = ({
  title,
  subtitle,
  rightLabel,
  defaultOpen = false,
  open: controlledOpen,
  onToggle,
  children,
  style,
}) => {
  const { colors } = useTheme();
  const reduced = useMotionReduced();
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const rot = useSharedValue(isOpen ? 180 : 0);

  useEffect(() => {
    const target = isOpen ? 180 : 0;
    rot.value = reduced ? target : withTiming(target, { duration: motion.move, easing: Easing.out(Easing.quad) });
  }, [isOpen, reduced, rot]);

  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rot.value}deg` }],
  }));

  const toggle = () => {
    const next = !isOpen;
    if (controlledOpen === undefined) setInternalOpen(next);
    onToggle?.(next);
  };

  return (
    <Animated.View
      layout={reduced ? undefined : LinearTransition.duration(motion.move)}
      style={[
        s.expandWrap,
        {
          backgroundColor: colors.surface,
          borderColor: colors.liquid.border,
          borderRadius: radius.xl,
          borderCurve: 'continuous',
          boxShadow: colors.liquid.cardInset,
        },
        style,
      ]}
    >
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
        style={s.expandHeader}
      >
        <View style={{ flex: 1 }}>
          <Text style={[type.headline, { color: colors.text }]}>{title}</Text>
          {!!subtitle && (
            <Text style={[type.caption, { color: colors.textSecondary, marginTop: 2 }]} numberOfLines={1}>
              {subtitle}
            </Text>
          )}
        </View>
        {!!rightLabel && (
          <Text style={[type.footnote, { color: colors.accentText, fontWeight: '700' }]}>{rightLabel}</Text>
        )}
        <Animated.View style={chevronStyle}>
          <Svg width={18} height={18} viewBox="0 0 24 24" pointerEvents="none" accessibilityElementsHidden>
            <Path
              d="M6 9l6 6 6-6"
              stroke={colors.textSecondary}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </Svg>
        </Animated.View>
      </Pressable>
      {isOpen && (
        <Animated.View
          entering={reduced ? undefined : FadeIn.duration(motion.enter * 0.7)}
          exiting={reduced ? undefined : FadeOut.duration(motion.exit * 0.6)}
          style={[s.expandBody, { borderTopColor: colors.divider }]}
        >
          {children}
        </Animated.View>
      )}
    </Animated.View>
  );
};

// Animated pill segmented control (e.g. Yesterday | Today).
export const SegmentedControl = ({ options = [], value, onChange, style }) => {
  const { colors, isDark } = useTheme();
  const reduced = useMotionReduced();
  const [innerWidth, setInnerWidth] = useState(0);
  const count = Math.max(options.length, 1);
  const rawIdx = options.findIndex((o) => o.key === value);
  const hasMatch = rawIdx >= 0;
  const activeIdx = hasMatch ? rawIdx : 0;
  const segWidth = innerWidth / count;
  const tx = useSharedValue(0);
  const segW = useSharedValue(0);

  useEffect(() => {
    if (segWidth <= 0) return;
    const target = activeIdx * segWidth;
    if (segW.value <= 0 || reduced) {
      segW.value = segWidth;
      tx.value = target;
    } else {
      segW.value = segWidth;
      tx.value = withTiming(target, { duration: 180, easing: Easing.out(Easing.cubic) });
    }
  }, [activeIdx, segWidth, reduced, tx, segW]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }],
    width: segW.value,
    opacity: segW.value > 0 && hasMatch ? 1 : 0,
  }));

  return (
    <View
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width - 8;
        if (w > 0 && Math.abs(w - innerWidth) > 1) setInnerWidth(w);
      }}
      style={[
        s.segWrap,
        {
          backgroundColor: colors.liquid.track,
          borderColor: colors.liquid.border,
          borderRadius: radius.pill,
          borderCurve: 'continuous',
        },
        style,
      ]}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          s.segIndicator,
          {
            backgroundColor: colors.liquid.pillActive,
            borderColor: colors.liquid.pillBorder,
            borderRadius: radius.pill,
            borderCurve: 'continuous',
            boxShadow: [...colors.liquid.pillShadow, ...colors.liquid.controlInset],
          },
          indicatorStyle,
        ]}
      />
      {options.map((opt) => {
        const selected = opt.key === value;
        const labelColor = selected ? colors.text : colors.textSecondary;
        return (
          <Pressable
            key={opt.key}
            onPress={() => onChange?.(opt.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            style={s.segBtn}
          >
            <Text style={[type.footnote, { color: labelColor, fontWeight: selected ? '700' : '600' }]} numberOfLines={1}>
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
};

// Animated circular progress ring with true radial green halo and soft outer glow arc.
export const AnimatedRing = ({
  fraction = 0,
  over = false,
  tint,
  size = 148,
  stroke = 14,
  glow = true,
  glowTint,
  glowStrength = 1,
  children,
}) => {
  const { colors, isDark } = useTheme();
  const reduced = useMotionReduced();
  const rawId = useId();
  const gradId = `ringGlow_${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;
  const clamped = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const strokeColor = tint ?? (over ? colors.status.warning : colors.primary);
  const glowColor = glowTint ?? (over ? colors.status.warning : colors.glow.ringCore);
  const progress = useSharedValue(reduced ? clamped : 0);

  useEffect(() => {
    progress.value = reduced
      ? clamped
      : withTiming(clamped, { duration: motion.ringFill, easing: Easing.out(Easing.cubic) });
  }, [clamped, reduced, progress]);

  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: c * (1 - progress.value),
  }));

  // With glowTint (Dashboard) the halo sits only outside the ring, so the number is not on a coloured disc.
  const haloStops = glowTint
    ? [['70%', 0], ['86%', 0.28 * glowStrength], ['100%', 0]]
    : [['48%', 0.34], ['72%', 0.16], ['100%', 0]];
  const haloSize = size + 38;
  const haloPad = 19;

  return (
    <View style={{ width: size, height: size, overflow: 'visible' }}>
      {glow && (
        <Svg
          width={haloSize}
          height={haloSize}
          pointerEvents="none"
          style={{ position: 'absolute', left: -haloPad, top: -haloPad }}
        >
          <Defs>
            <RadialGradient id={gradId} cx="50%" cy="50%" r="50%">
              {/* Plain Stop elements only (no fragment): react-native-svg clones each child and a Fragment triggers a warning toast. */}
              {haloStops.map(([offset, opacity]) => (
                <Stop key={offset} offset={offset} stopColor={glowColor} stopOpacity={String(opacity)} />
              ))}
            </RadialGradient>
          </Defs>
          <Circle cx={haloSize / 2} cy={haloSize / 2} r={haloSize / 2} fill={`url(#${gradId})`} />
        </Svg>
      )}
      <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.track} strokeWidth={stroke} fill="none" />
        {glow && clamped > 0 && (
          <AnimatedCircle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={glowColor}
            strokeOpacity={isDark ? 0.26 : 0.18}
            strokeWidth={stroke + 8}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={c}
            animatedProps={animatedProps}
          />
        )}
        {clamped > 0 && (
          <AnimatedCircle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={strokeColor}
            strokeWidth={stroke}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={c}
            animatedProps={animatedProps}
          />
        )}
      </Svg>
      <View style={[StyleSheet.absoluteFill, s.center]}>{children}</View>
    </View>
  );
};

// Animated horizontal progress bar running on the UI thread.
export const AnimatedBar = ({ fraction = 0, tint, over = false, height = 8, style }) => {
  const { colors } = useTheme();
  const reduced = useMotionReduced();
  const clamped = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
  const fill = over ? colors.status.warning : (tint ?? colors.primary);
  const trackW = useSharedValue(0);
  const progress = useSharedValue(reduced ? clamped : 0);

  useEffect(() => {
    progress.value = reduced
      ? clamped
      : withTiming(clamped, { duration: motion.barFill, easing: Easing.out(Easing.cubic) });
  }, [clamped, reduced, progress]);

  const fillStyle = useAnimatedStyle(() => ({
    width: trackW.value > 0 ? progress.value * trackW.value : 0,
  }));

  return (
    <View
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0) trackW.value = w;
      }}
      style={[s.barTrack, { height, borderRadius: height / 2, backgroundColor: colors.track }, style]}
    >
      <Animated.View style={[{ height, borderRadius: height / 2, backgroundColor: fill }, fillStyle]} />
    </View>
  );
};

const s = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  expandWrap: { borderWidth: 1, overflow: 'hidden' },
  expandHeader: {
    minHeight: MIN_TOUCH,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  expandBody: {
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    padding: space.lg,
    gap: space.md,
  },
  segWrap: {
    flexDirection: 'row',
    borderWidth: 1,
    padding: 4,
    position: 'relative',
  },
  segIndicator: {
    position: 'absolute',
    left: 4,
    top: 4,
    bottom: 4,
    borderWidth: 1,
  },
  segBtn: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.sm,
  },
  barTrack: { overflow: 'hidden' },
});
