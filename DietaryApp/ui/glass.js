import React, { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, PanResponder, Platform, Pressable, RefreshControl, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedProps, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { BlurTargetView, BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import {
  AnimatedBar,
  AnimatedRing,
  Expandable,
  FadeInUp,
  SegmentedControl,
  SpringPress,
  useMotionReduced,
} from './motion';
import { clampTabOffset, resolveDraggedTabIndex } from './navLogic';
import { elevation, MIN_TOUCH, motion, radius, space, type, useTheme } from './theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);

export {
  AnimatedBar,
  AnimatedRing,
  BlurTargetView,
  Expandable,
  FadeInUp,
  SegmentedControl,
  SpringPress,
  useMotionReduced,
};

let reduceMotion = false;
const motionSubs = new Set();
const setReduceMotion = (v) => { reduceMotion = !!v; motionSubs.forEach((f) => f()); };
AccessibilityInfo.isReduceMotionEnabled?.().then(setReduceMotion).catch(() => {});
AccessibilityInfo.addEventListener?.('reduceMotionChanged', setReduceMotion);
export const useReduceMotion = () =>
  useSyncExternalStore((f) => { motionSubs.add(f); return () => motionSubs.delete(f); }, () => reduceMotion);

let reduceTransparency = false;
const transparencySubs = new Set();
const setReduceTransparency = (v) => { reduceTransparency = !!v; transparencySubs.forEach((f) => f()); };
AccessibilityInfo.isReduceTransparencyEnabled?.().then(setReduceTransparency).catch(() => {});
AccessibilityInfo.addEventListener?.('reduceTransparencyChanged', setReduceTransparency);
export const useReduceTransparency = () =>
  useSyncExternalStore((f) => { transparencySubs.add(f); return () => transparencySubs.delete(f); }, () => reduceTransparency);

export const fmt = (v) => {
  if (v == null) return '—';
  if (typeof v === 'number') {
    return Number.isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: 1 }) : '—';
  }
  return v;
};
export const cap = (c) => c[0].toUpperCase() + c.slice(1);
export const DOCK_HEIGHT = 80;
export const TAB_BAR_HEIGHT = 56;
export const TAB_BAR_CLEARANCE = 76;

const DEFAULT_TABS = [
  { key: 'dashboard', label: 'Dashboard', icon: 'home' },
  { key: 'meals', label: 'Meals', icon: 'utensils' },
  { key: 'plates', label: 'Plates', icon: 'plate' },
  { key: 'assistant', label: 'Assistant', icon: 'chat' },
  { key: 'profile', label: 'Profile', icon: 'user' },
];

// NativeWind v4 (react-native-css-interop 0.2.x) drops function-valued style props on Pressable.
// Keep Pressable `style` as a plain array/object and drive pressed styling from onPressIn/onPressOut.
export const Press = ({ style, pressedStyle = { opacity: 0.7 }, onPressIn, onPressOut, disabled, ...rest }) => {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      {...rest}
      disabled={disabled}
      onPressIn={(e) => { if (!disabled) setPressed(true); onPressIn?.(e); }}
      onPressOut={(e) => { setPressed(false); onPressOut?.(e); }}
      style={[style, !disabled && pressed && pressedStyle]}
    />
  );
};

// Solid background screen container with safe-area padding, optional scroll, ambient top glow, and optional fixed TabBar clearance.
// A faint green bloom that breathes (opacity) and drifts (position) across the whole page. Static when motion is reduced.
// Constant on purpose: it does not react to calorie intake (only the calorie ring does).
const BreathingGlow = ({ id, color: customColor, peakOpacity }) => {
  const { colors } = useTheme();
  const reduced = useMotionReduced();
  const drift = useSharedValue(0);
  const drift2 = useSharedValue(0);
  const breathe = useSharedValue(0);
  useEffect(() => {
    if (reduced) return undefined;
    const loop = (v, ms) => { v.value = withRepeat(withTiming(1, { duration: ms, easing: Easing.inOut(Easing.sin) }), -1, true); };
    loop(drift, 5500); loop(drift2, 7500); loop(breathe, 3200);
    return () => { drift.value = 0; drift2.value = 0; breathe.value = 0; };
  }, [reduced, drift, drift2, breathe]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.55 + 0.45 * breathe.value,
    transform: [{ translateX: -90 + 180 * drift.value }, { translateY: -60 + 220 * drift2.value }, { scale: 1 + 0.12 * breathe.value }],
  }));
  const peak = peakOpacity ?? colors.glow.heroBloomOpacity * 0.45; // "slight hint", well under the old card bloom
  const color = customColor ?? colors.glow.heroBloom;
  return (
    <View style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]} pointerEvents="none">
      <Animated.View style={[{ position: 'absolute', top: -120, bottom: -120, left: -160, right: -160 }, style]}>
        <Svg width="100%" height="100%">
          <Defs>
            <RadialGradient id={id} cx="50%" cy="38%" r="60%">
              <Stop offset="0%" stopColor={color} stopOpacity={String(Number(peak.toFixed(3)))} />
              <Stop offset="60%" stopColor={color} stopOpacity={String(Number((peak * 0.3).toFixed(3)))} />
              <Stop offset="100%" stopColor={color} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${id})`} />
        </Svg>
      </Animated.View>
    </View>
  );
};

export const OnboardingGlow = ({ color, opacity }) => {
  const { colors } = useTheme();
  const noTransparency = useReduceTransparency();
  const rawId = useId();
  const glowId = `onboardGlow_${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;
  if (noTransparency) return null;
  return (
    <BreathingGlow
      id={glowId}
      color={color ?? colors.primary}
      peakOpacity={opacity ?? colors.onboarding?.glowOpacity ?? colors.glow.heroBloomOpacity}
    />
  );
};

// Pull-down-to-refresh control for any ScrollView/FlatList: `refreshControl={useRefreshControl(onRefresh)}`.
// Returns undefined when there is nothing to refresh, so the list behaves as before.
export const useRefreshControl = (onRefresh) => {
  const { colors } = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  if (!onRefresh) return undefined;
  return (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={async () => {
        setRefreshing(true);
        try { await onRefresh(); } finally { setRefreshing(false); }
      }}
      tintColor={colors.primary}
      colors={[colors.primary]}
      progressBackgroundColor={colors.surface}
    />
  );
};

export const Screen = ({
  onRefresh,
  fullGlow = false,
  children,
  scroll = false,
  edges = ['top'],
  padded = false,
  tabSafe = false,
  ambientGlow = false,
  style,
  contentContainerStyle,
}) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const noTransparency = useReduceTransparency();
  const rawId = useId();
  const ambientId = `screenGlow_${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;
  const safeStyle = {
    paddingTop: edges.includes('top') ? insets.top : 0,
    paddingBottom: edges.includes('bottom') ? insets.bottom : 0,
    paddingLeft: edges.includes('left') ? insets.left : 0,
    paddingRight: edges.includes('right') ? insets.right : 0,
  };
  const extraBottom = tabSafe ? TAB_BAR_CLEARANCE + insets.bottom : 0;
  const refreshControl = useRefreshControl(onRefresh);
  return (
    <View style={[s.flex, { backgroundColor: colors.background }, safeStyle, style]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.background} />
      {fullGlow && !noTransparency && <BreathingGlow id={ambientId} />}
      {ambientGlow && !noTransparency && (
        <View style={s.ambientWrap} pointerEvents="none">
          <Svg width="100%" height="100%">
            <Defs>
              <RadialGradient id={ambientId} cx="28%" cy="0%" r="82%">
                <Stop offset="0%" stopColor={colors.glow.ambient} stopOpacity={String(colors.glow.ambientOpacity)} />
                <Stop offset="100%" stopColor={colors.glow.ambient} stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Rect width="100%" height="100%" fill={`url(#${ambientId})`} />
          </Svg>
        </View>
      )}
      {scroll ? (
        <ScrollView
          style={s.flex}
          contentContainerStyle={[padded && s.pad, contentContainerStyle, extraBottom > 0 && { paddingBottom: extraBottom }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={refreshControl}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[s.flex, padded && s.pad, contentContainerStyle, extraBottom > 0 && { paddingBottom: extraBottom }]}>
          {children}
        </View>
      )}
    </View>
  );
};

// Backwards-compatible solid background wrapper.
export const Backdrop = ({ children, style }) => {
  const { colors, isDark } = useTheme();
  return (
    <View style={[s.flex, { backgroundColor: colors.background }, style]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.background} />
      {children}
    </View>
  );
};

// Restrained frosted glass surface for floating chrome (ultra-thin blur, crisp hairline rim, soft outer cast shadow, Reduce Transparency fallback).
export const GlassSurface = ({
  children,
  borderRadius = 32,
  variant = 'chrome',
  blurTarget,
  intensity,
  style,
  contentStyle,
}) => {
  const { colors } = useTheme();
  const noTransparency = useReduceTransparency();
  const iosTint = variant === 'card' ? colors.glass.iosCardTint : colors.glass.iosTint;
  const blurTint = Platform.OS === 'ios' ? iosTint : colors.glass.tint;
  const veilColor = Platform.OS === 'android' && !blurTarget ? colors.glass.androidSurface : colors.glass.surface;

  return (
    <View style={[{ borderRadius, boxShadow: colors.glass.outerShadow }, style]}>
      <View
        style={[
          {
            borderRadius,
            borderCurve: 'continuous',
            overflow: 'hidden',
            borderWidth: 1,
            borderColor: colors.glass.border,
          },
          noTransparency ? { backgroundColor: colors.glass.solidFallback } : { boxShadow: colors.glass.insetShadow },
          contentStyle,
        ]}
      >
        {!noTransparency && (
          <>
            <BlurView
              intensity={intensity ?? colors.glass.intensity}
              tint={blurTint}
              blurTarget={blurTarget}
              blurMethod={blurTarget ? 'dimezisBlurViewSdk31Plus' : 'none'}
              style={[StyleSheet.absoluteFill, { borderRadius, borderCurve: 'continuous' }]}
              pointerEvents="none"
            />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: veilColor }]} pointerEvents="none" />
          </>
        )}
        {children}
      </View>
    </View>
  );
};

// Surface container: supports 'card', 'elevated', 'bar', 'accent', 'translucent', 'dashed', 'glass', and green-glow 'hero'.
export const Card = ({ variant = 'card', padded = true, style, children, ...rest }) => {
  const { colors, isDark } = useTheme();
  const noTransparency = useReduceTransparency();
  const rawId = useId();
  const heroId = `heroBloom_${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;
  if (variant === 'glass') {
    return (
      <GlassSurface borderRadius={radius.xl} variant="card" style={style} contentStyle={padded && s.pad} {...rest}>
        {children}
      </GlassSurface>
    );
  }
  const surfaceStyle = variant === 'hero'
    ? {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.xl,
    }
    : variant === 'elevated'
      ? {
        backgroundColor: colors.elevated,
        borderColor: colors.border,
        borderRadius: radius.xl,
        ...(isDark ? elevation.none : elevation.card),
      }
      : variant === 'bar'
        ? {
          backgroundColor: colors.elevated,
          borderColor: colors.border,
          borderRadius: radius.xl,
          ...elevation.raised,
        }
        : variant === 'accent'
          ? {
            backgroundColor: colors.accentSurface,
            borderColor: colors.glow.heroBorder,
            borderRadius: radius.lg,
            ...elevation.none,
          }
          : variant === 'translucent'
            ? {
              backgroundColor: colors.surfaceTranslucent,
              borderColor: colors.border,
              borderRadius: radius.lg,
              ...elevation.none,
            }
            : variant === 'dashed'
              ? {
                backgroundColor: 'transparent',
                borderColor: colors.borderDashed,
                borderStyle: 'dashed',
                borderRadius: radius.lg,
                ...elevation.none,
              }
              : {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: radius.lg,
                ...elevation.none,
              };

  if (variant === 'hero') {
    const outerShadow = isDark ? elevation.none : elevation.card;
    const midOpacity = String(Number((colors.glow.heroBloomOpacity * 0.3).toFixed(3)));
    return (
      <View style={[outerShadow, { borderRadius: radius.xl }, style]}>
        <View
          style={[
            s.cardBase,
            surfaceStyle,
            { borderCurve: 'continuous' },
            !noTransparency && { boxShadow: colors.liquid.controlInset },
            padded && s.pad,
          ]}
          {...rest}
        >
          <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
            <Defs>
              <RadialGradient id={heroId} cx="24%" cy="22%" r="78%">
                <Stop offset="0%" stopColor={colors.glow.heroBloom} stopOpacity={String(colors.glow.heroBloomOpacity)} />
                <Stop offset="55%" stopColor={colors.glow.heroBloom} stopOpacity={midOpacity} />
                <Stop offset="100%" stopColor={colors.glow.heroBloom} stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Rect width="100%" height="100%" fill={`url(#${heroId})`} />
          </Svg>
          <LinearGradient
            colors={colors.glow.hero}
            start={{ x: 0.05, y: 0 }}
            end={{ x: 0.85, y: 0.9 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          {children}
        </View>
      </View>
    );
  }

  return (
    <View
      style={[
        s.cardBase,
        surfaceStyle,
        { borderCurve: 'continuous' },
        !noTransparency && variant !== 'dashed' && { boxShadow: colors.liquid.cardInset },
        padded && s.pad,
        style,
      ]}
      {...rest}
    >
      {children}
    </View>
  );
};
export const Glass = Card;

export const GlassIconButton = ({
  icon,
  onPress,
  disabled,
  accessibilityLabel,
  hitSlop = 8,
  size = MIN_TOUCH,
  iconSize = 18,
  iconColor,
  style,
}) => {
  const { colors } = useTheme();
  const noTransparency = useReduceTransparency();
  return (
    <SpringPress
      onPress={onPress}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      style={[disabled && { opacity: 0.35 }, style]}
    >
      <View style={[{ borderRadius: size / 2 }, !noTransparency && { boxShadow: colors.liquid.controlShadow }]}>
        <View
          style={[
            s.center,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              borderCurve: 'continuous',
              borderWidth: 1,
              borderColor: colors.liquid.border,
              backgroundColor: colors.surface,
            },
            !noTransparency && { boxShadow: colors.liquid.controlInset },
          ]}
        >
          <Icon name={icon} color={iconColor ?? colors.text} size={iconSize} />
        </View>
      </View>
    </SpringPress>
  );
};

export const Button = ({
  label,
  onPress,
  variant = 'primary',
  icon,
  disabled,
  compact = false,
  style,
  accessibilityHint,
}) => {
  const { colors } = useTheme();
  const noTransparency = useReduceTransparency();
  const variants = {
    primary: { bg: colors.primary, pressed: colors.primaryPressed, fg: colors.onPrimary, border: colors.primary },
    secondary: { bg: colors.surface, pressed: colors.border, fg: colors.text, border: colors.liquid.border },
    ghost: { bg: 'transparent', pressed: colors.surface, fg: colors.accentText, border: 'transparent' },
    danger: { bg: 'transparent', pressed: colors.tone.danger.bg, fg: colors.tone.danger.fg, border: 'transparent' },
  };
  const v = variants[variant] ?? variants.primary;
  const isTactile = variant === 'primary' || variant === 'secondary';
  const pillInset = variant === 'primary' ? colors.liquid.primaryInset : colors.liquid.controlInset;

  return (
    <SpringPress
      onPress={onPress}
      disabled={disabled}
      hitSlop={compact ? 6 : undefined}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled }}
      style={style}
      pressedStyle={{ opacity: 0.88 }}
    >
      <View style={[{ borderRadius: radius.pill }, isTactile && !noTransparency && !disabled && { boxShadow: colors.liquid.controlShadow }]}>
        <View
          style={[
            compact ? s.btnCompact : s.btn,
            {
              backgroundColor: v.bg,
              borderColor: v.border,
              borderCurve: 'continuous',
              opacity: disabled ? 0.5 : 1,
            },
            isTactile && !noTransparency && { boxShadow: pillInset },
          ]}
        >
          {icon && <Icon name={icon} color={v.fg} size={compact ? 16 : 20} />}
          <Text style={[compact ? type.footnote : type.headline, { color: v.fg, fontWeight: '700' }]} numberOfLines={1}>
            {label}
          </Text>
        </View>
      </View>
    </SpringPress>
  );
};

export const Chip = ({ label, selected, onPress, disabled, style }) => {
  const { colors } = useTheme();
  const noTransparency = useReduceTransparency();
  return (
    <SpringPress
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      pressedStyle={{ opacity: 0.8 }}
      style={[
        s.chip,
        {
          backgroundColor: selected ? colors.primary : colors.surface,
          borderColor: selected ? colors.primary : colors.liquid.border,
          borderCurve: 'continuous',
        },
        !noTransparency && { boxShadow: selected ? colors.liquid.primaryInset : colors.liquid.controlInset },
        disabled && { opacity: 0.45 },
        style,
      ]}
    >
      <Text style={[type.footnote, { color: selected ? colors.onPrimary : colors.text, fontWeight: '600' }]}>
        {label}
      </Text>
    </SpringPress>
  );
};

export const SheetHeader = ({ title, onClose, closeLabel = 'Close' }) => {
  const { colors } = useTheme();
  return (
    <View style={s.sheetHeader}>
      <Text style={[type.title, s.flex, { color: colors.text }]} numberOfLines={1} accessibilityRole="header">
        {title}
      </Text>
      <GlassIconButton
        icon="close"
        onPress={onClose}
        accessibilityLabel={closeLabel}
        iconColor={colors.textSubtle}
      />
    </View>
  );
};

export const ProgressBar = ({ fraction = 0, tint, over = false, label, value, target, style }) => {
  const { colors } = useTheme();
  const showHeader = label != null || value != null || target != null;
  return (
    <View style={style} accessibilityElementsHidden={!showHeader} importantForAccessibility={showHeader ? 'auto' : 'no-hide-descendants'}>
      {showHeader && (
        <View style={s.barHeader}>
          <Text style={[type.footnote, { color: colors.text, fontWeight: '600' }]}>{label ?? ''}</Text>
          <Text style={[type.footnote, { color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'] }]}>
            {value ?? '—'}
            {target != null && <Text style={{ color: colors.textSecondary, fontWeight: '500' }}> / {target}</Text>}
          </Text>
        </View>
      )}
      <AnimatedBar fraction={fraction} tint={tint} over={over} height={8} />
    </View>
  );
};

export const Ring = AnimatedRing;

export const StatTile = ({ label, value, target, tint, fraction, over = false, caption, translucent = false, plain = false, style }) => {
  const { colors } = useTheme();
  return (
    <View
      style={[
        s.statTile,
        {
          backgroundColor: translucent ? colors.surfaceTranslucent : colors.surface,
          borderColor: colors.border,
          borderCurve: 'continuous',
        },
        translucent && { borderTopColor: colors.glass.border },
        plain && { backgroundColor: 'transparent', borderWidth: 0, alignItems: 'center' },
        style,
      ]}
    >
      <View style={[s.statTop, plain && { justifyContent: 'center' }]}>
        {tint != null && <View style={[s.swatch, { backgroundColor: tint }]} />}
        <Text style={[type.caption, { color: colors.textSecondary, flexShrink: 1 }]} numberOfLines={1}>{label}</Text>
      </View>
      <Text style={[type.number, { color: colors.text }]} numberOfLines={1}>
        {value ?? '—'}
        {target != null && <Text style={[type.caption, { color: colors.textSecondary }]}> / {target}</Text>}
      </Text>
      {fraction != null && <AnimatedBar fraction={fraction} tint={tint} over={over} height={6} style={plain ? { alignSelf: 'stretch' } : undefined} />}
      {!!caption && <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={1}>{caption}</Text>}
    </View>
  );
};

export const StatusPill = ({ tone: t = 'neutral', label, onPress }) => {
  const { colors } = useTheme();
  const c = colors.tone[t] ?? colors.tone.neutral;
  const body = (
    <View style={[s.pill, { backgroundColor: c.bg, borderWidth: 1, borderColor: colors.border, borderCurve: 'continuous' }]}>
      <View style={[s.dot, { backgroundColor: c.fg }]} />
      <Text style={[type.caption, { color: c.fg, fontWeight: '600' }]} numberOfLines={1}>{label}</Text>
    </View>
  );
  return onPress
    ? <Press onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={label}>{body}</Press>
    : <View accessibilityLabel={label}>{body}</View>;
};

export const Tag = ({ label, tone: t = 'neutral' }) => {
  const { colors } = useTheme();
  const c = colors.tone[t] ?? colors.tone.neutral;
  return (
    <View style={[s.tag, { backgroundColor: c.bg }]}>
      <Text style={[type.caption, { color: c.fg, fontWeight: '700' }]}>{label}</Text>
    </View>
  );
};

export const Banner = ({ tone: t = 'warn', title, body, action }) => {
  const { colors } = useTheme();
  const c = colors.tone[t] ?? colors.tone.warn;
  return (
    <Card padded={false} style={s.bannerWrap}>
      <View style={[s.banner, { borderLeftColor: c.fg }]} accessibilityRole="alert">
        <View style={s.flex}>
          <Text style={[type.footnote, { color: c.fg, fontWeight: '700' }]}>{title}</Text>
          {!!body && <Text style={[type.footnote, { color: colors.textSubtle, marginTop: 2 }]}>{body}</Text>}
        </View>
        {action && <Button variant="ghost" compact label={action.label} onPress={action.onPress} />}
      </View>
    </Card>
  );
};

export const EmptyState = ({ title, body, action, secondary }) => {
  const { colors } = useTheme();
  return (
    <Card variant="dashed" style={s.emptyWrap}>
      <View style={s.center}>
        <Text style={[type.headline, { color: colors.text, textAlign: 'center' }]}>{title}</Text>
        <Text style={[type.body, { color: colors.textSubtle, textAlign: 'center', marginTop: space.xs }]}>{body}</Text>
        {action && <Button label={action.label} onPress={action.onPress} icon="plus" style={{ marginTop: space.lg, alignSelf: 'stretch' }} />}
        {secondary && <Button variant="ghost" label={secondary.label} onPress={secondary.onPress} style={{ marginTop: space.xs }} />}
      </View>
    </Card>
  );
};

export const LoadingCard = () => {
  const { colors } = useTheme();
  return (
    <Card variant="elevated" accessibilityLabel="Loading your meals" accessibilityRole="progressbar">
      <View style={s.skelRow}>
        <View style={[s.skelRing, { borderColor: colors.track }]} />
        <View style={s.flex}>
          {[0, 1, 2].map((i) => <View key={i} style={[s.skelLine, { backgroundColor: colors.track }]} />)}
        </View>
      </View>
    </Card>
  );
};

const AnimatedTabIcon = ({ name, isActive, size = 22 }) => {
  const { colors } = useTheme();
  const reduced = useMotionReduced();
  const prevActiveRef = useRef(isActive);
  const activeProg = useSharedValue(isActive ? 1 : 0);
  const cue = useSharedValue(1);

  useEffect(() => {
    const wasActive = prevActiveRef.current;
    prevActiveRef.current = isActive;
    const target = isActive ? 1 : 0;
    if (reduced) {
      activeProg.value = target;
      cue.value = 1;
      return;
    }
    if (wasActive === isActive) return;
    activeProg.value = withTiming(target, {
      duration: isActive ? motion.tabIcon : motion.tabIconExit,
      easing: Easing.out(Easing.cubic),
    });
    if (isActive) {
      cue.value = 0;
      cue.value = withTiming(1, {
        duration: name === 'user' ? motion.tabNod : motion.tabIcon,
        easing: Easing.out(Easing.cubic),
      });
    } else {
      cue.value = 1;
    }
  }, [isActive, reduced, name, activeProg, cue]);

  const outlineStyle = useAnimatedStyle(() => ({ opacity: 1 - activeProg.value }));
  const activeLayerStyle = useAnimatedStyle(() => ({ opacity: activeProg.value }));
  const homeBodyStyle = useAnimatedStyle(() => ({ transform: [{ translateY: 2 * (1 - cue.value) }] }));
  const homeRoofProps = useAnimatedProps(() => ({ strokeDashoffset: 28 * (1 - cue.value) }));
  const forkStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${-10 * (1 - cue.value)}deg` }] }));
  const knifeStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${10 * (1 - cue.value)}deg` }] }));
  const needleStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${-35 * (1 - cue.value)}deg` }] }));
  const plateSpinStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${-45 * (1 - cue.value)}deg` }] }));
  const chatPopStyle = useAnimatedStyle(() => ({ transform: [{ scale: 0.86 + 0.14 * cue.value }] }));
  const headNodStyle = useAnimatedStyle(() => {
    const nod = Math.sin(cue.value * Math.PI);
    return { transform: [{ translateY: nod * 1.8 }, { rotate: `${nod * 5}deg` }] };
  });

  const activeColor = colors.tabBar.activeIcon;
  const inactiveColor = colors.tabBar.inactiveIcon;

  return (
    <View style={{ width: size, height: size }}>
      <Animated.View style={[StyleSheet.absoluteFill, outlineStyle]}>
        <Svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Path d={ICON[name]} stroke={inactiveColor} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </Svg>
      </Animated.View>

      <Animated.View style={[StyleSheet.absoluteFill, activeLayerStyle]}>
        {name === 'home' ? (
          <View style={StyleSheet.absoluteFill}>
            <Animated.View style={[StyleSheet.absoluteFill, homeBodyStyle]}>
              <Svg width={size} height={size} viewBox="0 0 24 24" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Path
                  d="M4 10.5L12 3.8l8 6.7V20a1 1 0 0 1-1 1h-4.5v-5.5a1 1 0 0 0-1-1h-3a1 1 0 0 0-1 1V21H5a1 1 0 0 1-1-1z"
                  fill={activeColor}
                  stroke={activeColor}
                  strokeWidth={1.3}
                  strokeLinejoin="round"
                />
              </Svg>
            </Animated.View>
            <Svg width={size} height={size} viewBox="0 0 24 24" style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <AnimatedPath
                d="M2.5 10.8L12 3l9.5 7.8"
                stroke={activeColor}
                strokeWidth={2.2}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
                strokeDasharray={28}
                animatedProps={homeRoofProps}
              />
            </Svg>
          </View>
        ) : name === 'utensils' ? (
          <View style={StyleSheet.absoluteFill}>
            <Animated.View style={[StyleSheet.absoluteFill, forkStyle]}>
              <Svg width={size} height={size} viewBox="0 0 24 24" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Path
                  d="M6 3v6.5a2.8 2.8 0 0 0 5.6 0V3M8.8 3v18"
                  stroke={activeColor}
                  strokeWidth={2.15}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </Svg>
            </Animated.View>
            <Animated.View style={[StyleSheet.absoluteFill, knifeStyle]}>
              <Svg width={size} height={size} viewBox="0 0 24 24" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Path
                  d="M18 3a3.2 3.2 0 0 0-3.2 3.2V12H18z"
                  fill={activeColor}
                  stroke={activeColor}
                  strokeWidth={1.2}
                  strokeLinejoin="round"
                />
                <Path
                  d="M18 3v18"
                  stroke={activeColor}
                  strokeWidth={2.15}
                  strokeLinecap="round"
                  fill="none"
                />
              </Svg>
            </Animated.View>
          </View>
        ) : name === 'scale' ? (
          <View style={StyleSheet.absoluteFill}>
            <Svg width={size} height={size} viewBox="0 0 24 24" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Path
                d="M5 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z M12 10.2a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 1 0 0-6.6z"
                fill={activeColor}
                fillRule="evenodd"
              />
            </Svg>
            <Animated.View style={[StyleSheet.absoluteFill, needleStyle]}>
              <Svg width={size} height={size} viewBox="0 0 24 24" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Path
                  d="M12 13.5V10.6"
                  stroke={activeColor}
                  strokeWidth={2}
                  strokeLinecap="round"
                  fill="none"
                />
              </Svg>
            </Animated.View>
          </View>
        ) : name === 'plate' ? (
          <Animated.View style={[StyleSheet.absoluteFill, plateSpinStyle]}>
            <Svg width={size} height={size} viewBox="0 0 24 24" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Path
                d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7.2a4.8 4.8 0 1 0 0 9.6 4.8 4.8 0 1 0 0-9.6z"
                fill={activeColor}
                fillRule="evenodd"
              />
              <Circle cx={12} cy={12} r={1.4} fill={activeColor} />
              <Path
                d="M15.6 6.6a6.5 6.5 0 0 1 1.9 4.4"
                stroke={colors.background}
                strokeWidth={1.4}
                strokeLinecap="round"
                fill="none"
              />
            </Svg>
          </Animated.View>
        ) : name === 'chat' ? (
          <Animated.View style={[StyleSheet.absoluteFill, chatPopStyle]}>
            <Svg width={size} height={size} viewBox="0 0 24 24" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Path
                d="M4 5h16v11H10l-4 4v-4H4z"
                fill={activeColor}
                stroke={activeColor}
                strokeWidth={1.5}
                strokeLinejoin="round"
              />
            </Svg>
          </Animated.View>
        ) : name === 'user' ? (
          <View style={StyleSheet.absoluteFill}>
            <Svg width={size} height={size} viewBox="0 0 24 24" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Path
                d="M4 21v-2a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2z"
                fill={activeColor}
                stroke={activeColor}
                strokeWidth={1.2}
                strokeLinejoin="round"
              />
            </Svg>
            <Animated.View style={[StyleSheet.absoluteFill, headNodStyle]}>
              <Svg width={size} height={size} viewBox="0 0 24 24" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Circle cx={12} cy={7} r={4} fill={activeColor} />
              </Svg>
            </Animated.View>
          </View>
        ) : (
          <Svg width={size} height={size} viewBox="0 0 24 24" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Path d={ICON[name]} stroke={activeColor} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </Svg>
        )}
      </Animated.View>
    </View>
  );
};

const TabItem = ({ tab, index, isActive, onPress, onPressIn, onLongPress, onPressOut }) => {
  const reduced = useMotionReduced();
  const pressScale = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pressScale.value }],
  }));

  return (
    <Pressable
      onPress={() => onPress?.(tab.key)}
      onPressIn={() => {
        if (!reduced) {
          pressScale.value = withTiming(motion.pressScale, { duration: motion.tabPress, easing: Easing.out(Easing.cubic) });
        }
        onPressIn?.(index);
      }}
      onLongPress={() => onLongPress?.(index)}
      onPressOut={() => {
        pressScale.value = reduced ? 1 : withTiming(1, { duration: motion.tabPress, easing: Easing.out(Easing.cubic) });
        onPressOut?.();
      }}
      delayLongPress={160}
      accessibilityRole="tab"
      accessibilityLabel={tab.label}
      accessibilityState={{ selected: isActive }}
      style={s.tabItem}
    >
      <Animated.View style={pressStyle}>
        <AnimatedTabIcon name={tab.icon} isActive={isActive} size={22} />
      </Animated.View>
    </Pressable>
  );
};

// Fixed flush 5-item bottom navigation bar with icon-only tabs, soft sliding active pill, and hold-and-drag-to-switch.
export const TabBar = ({ tabs = DEFAULT_TABS, active, onSelect, bottom = 0, onLayout }) => {
  const { colors } = useTheme();
  const reduced = useMotionReduced();
  const [innerWidth, setInnerWidth] = useState(0);
  const [dragHoverIdx, setDragHoverIdx] = useState(null);
  const count = Math.max(tabs.length, 1);
  const activeIdx = Math.max(0, tabs.findIndex((t) => t.key === active));
  const tabWidth = innerWidth / count;
  const tx = useSharedValue(0);
  const pillW = useSharedValue(0);
  const dragScale = useSharedValue(1);

  const isDraggingRef = useRef(false);
  const isPanActiveRef = useRef(false);
  const holdArmedRef = useRef(false);
  const pressStartIdxRef = useRef(activeIdx);
  const dragStartOffsetRef = useRef(0);
  const lastHoverIdxRef = useRef(null);
  const releaseTimerRef = useRef(null);
  const latestRef = useRef({ tabs, activeIdx, tabWidth, onSelect, reduced });
  latestRef.current = { tabs, activeIdx, tabWidth, onSelect, reduced };

  useEffect(() => () => {
    if (releaseTimerRef.current) clearTimeout(releaseTimerRef.current);
  }, []);

  useEffect(() => {
    if (tabWidth <= 0 || isDraggingRef.current) return;
    const target = activeIdx * tabWidth;
    if (pillW.value <= 0 || reduced) {
      pillW.value = tabWidth;
      tx.value = target;
    } else {
      pillW.value = tabWidth;
      tx.value = withTiming(target, { duration: 220, easing: Easing.out(Easing.cubic) });
    }
  }, [activeIdx, tabWidth, reduced, tx, pillW]);

  const finishDrag = (finalOffsetX) => {
    if (releaseTimerRef.current) {
      clearTimeout(releaseTimerRef.current);
      releaseTimerRef.current = null;
    }
    const { tabs: curTabs, tabWidth: tw, onSelect: selectTab, reduced: isReduced } = latestRef.current;
    const targetIdx = resolveDraggedTabIndex(finalOffsetX, tw, curTabs.length);
    const snapX = clampTabOffset(targetIdx * tw, tw, curTabs.length);
    isDraggingRef.current = false;
    isPanActiveRef.current = false;
    holdArmedRef.current = false;
    lastHoverIdxRef.current = null;
    setDragHoverIdx(null);
    if (isReduced || tw <= 0) {
      tx.value = snapX;
      dragScale.value = 1;
    } else {
      tx.value = withTiming(snapX, { duration: 180, easing: Easing.out(Easing.cubic) });
      dragScale.value = withTiming(1, { duration: 160, easing: Easing.out(Easing.cubic) });
    }
    const targetTab = curTabs[targetIdx];
    if (targetTab) selectTab?.(targetTab.key);
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponderCapture: (_, gesture) => {
        if (latestRef.current.tabWidth <= 0) return false;
        if (holdArmedRef.current) return true;
        return Math.abs(gesture.dx) > 6 && Math.abs(gesture.dx) > Math.abs(gesture.dy);
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        if (releaseTimerRef.current) {
          clearTimeout(releaseTimerRef.current);
          releaseTimerRef.current = null;
        }
        isPanActiveRef.current = true;
        isDraggingRef.current = true;
        const { tabWidth: tw, tabs: curTabs, activeIdx: curActive, reduced: isReduced } = latestRef.current;
        const baseIdx = holdArmedRef.current ? pressStartIdxRef.current : curActive;
        const startOffset = clampTabOffset(baseIdx * tw, tw, curTabs.length);
        dragStartOffsetRef.current = startOffset;
        tx.value = startOffset;
        dragScale.value = isReduced ? 1 : withTiming(1.04, { duration: 110, easing: Easing.out(Easing.cubic) });
        const hover = resolveDraggedTabIndex(startOffset, tw, curTabs.length);
        lastHoverIdxRef.current = hover;
        setDragHoverIdx(hover);
      },
      onPanResponderMove: (_, gesture) => {
        const { tabWidth: tw, tabs: curTabs } = latestRef.current;
        if (tw <= 0) return;
        const nextX = clampTabOffset(dragStartOffsetRef.current + gesture.dx, tw, curTabs.length);
        tx.value = nextX;
        const hover = resolveDraggedTabIndex(nextX, tw, curTabs.length);
        if (hover !== lastHoverIdxRef.current) {
          lastHoverIdxRef.current = hover;
          setDragHoverIdx(hover);
        }
      },
      onPanResponderRelease: (_, gesture) => {
        const { tabWidth: tw, tabs: curTabs } = latestRef.current;
        const finalX = clampTabOffset(dragStartOffsetRef.current + gesture.dx, tw, curTabs.length);
        finishDrag(finalX);
      },
      onPanResponderTerminate: () => {
        finishDrag(tx.value);
      },
    }),
  ).current;

  const handlePressInTab = (index) => {
    pressStartIdxRef.current = index;
  };

  const handleLongPressTab = (index) => {
    const { tabWidth: tw, tabs: curTabs, reduced: isReduced } = latestRef.current;
    if (tw <= 0 || isPanActiveRef.current) return;
    holdArmedRef.current = true;
    isDraggingRef.current = true;
    pressStartIdxRef.current = index;
    const holdOffset = clampTabOffset(index * tw, tw, curTabs.length);
    dragStartOffsetRef.current = holdOffset;
    tx.value = isReduced ? holdOffset : withTiming(holdOffset, { duration: 110, easing: Easing.out(Easing.cubic) });
    dragScale.value = isReduced ? 1 : withTiming(1.04, { duration: 110, easing: Easing.out(Easing.cubic) });
    lastHoverIdxRef.current = index;
    setDragHoverIdx(index);
  };

  const handlePressTab = (tabKey) => {
    if (isPanActiveRef.current) return;
    holdArmedRef.current = false;
    isDraggingRef.current = false;
    lastHoverIdxRef.current = null;
    dragScale.value = reduced ? 1 : withTiming(1, { duration: 140, easing: Easing.out(Easing.cubic) });
    setDragHoverIdx(null);
    onSelect?.(tabKey);
  };

  const handlePressOutTab = () => {
    if (releaseTimerRef.current) clearTimeout(releaseTimerRef.current);
    releaseTimerRef.current = setTimeout(() => {
      releaseTimerRef.current = null;
      if (isPanActiveRef.current) return;
      if (!holdArmedRef.current && !isDraggingRef.current) return;
      const { tabs: curTabs, tabWidth: tw, onSelect: selectTab, reduced: isReduced } = latestRef.current;
      const idx = pressStartIdxRef.current;
      holdArmedRef.current = false;
      isDraggingRef.current = false;
      lastHoverIdxRef.current = null;
      setDragHoverIdx(null);
      dragScale.value = isReduced ? 1 : withTiming(1, { duration: 140, easing: Easing.out(Easing.cubic) });
      if (tw > 0) {
        const snapX = clampTabOffset(idx * tw, tw, curTabs.length);
        tx.value = isReduced ? snapX : withTiming(snapX, { duration: 160, easing: Easing.out(Easing.cubic) });
      }
      const chosen = curTabs[idx];
      if (chosen) selectTab?.(chosen.key);
    }, 0);
  };

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { scale: dragScale.value }],
    width: pillW.value,
    opacity: pillW.value > 0 ? 1 : 0,
  }));

  const highlightIdx = dragHoverIdx != null ? dragHoverIdx : activeIdx;

  return (
    <View
      onLayout={onLayout}
      style={[
        s.tabFixedWrap,
        {
          backgroundColor: colors.background,
          paddingBottom: Math.max(bottom, space.sm),
        },
      ]}
    >
      <View
        {...panResponder.panHandlers}
        style={s.tabRow}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width - space.md * 2;
          if (w > 0 && Math.abs(w - innerWidth) > 1) setInnerWidth(w);
        }}
      >
        <Animated.View pointerEvents="none" style={[s.tabActiveSlide, indicatorStyle]}>
          <View style={[s.tabActivePill, { backgroundColor: colors.tabBar.activePill }]} />
        </Animated.View>
        {tabs.map((tab, idx) => (
          <TabItem
            key={tab.key}
            tab={tab}
            index={idx}
            isActive={idx === highlightIdx}
            onPress={handlePressTab}
            onPressIn={handlePressInTab}
            onLongPress={handleLongPressTab}
            onPressOut={handlePressOutTab}
          />
        ))}
      </View>
    </View>
  );
};

// Backwards-compatible dock exports.
export const Dock = ({ bottom, onLayout, children }) => (
  <View pointerEvents="box-none" onLayout={onLayout} style={[s.dock, { bottom: Math.max(bottom, space.md) }]}>
    <Card variant="bar" padded={false}><View style={s.dockRow}>{children}</View></Card>
  </View>
);

export const DockButton = ({ label, icon, onPress, primary }) => {
  const { colors } = useTheme();
  const fg = primary ? colors.onPrimary : colors.accentText;
  return (
    <Press
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[s.dockBtn, primary && [s.dockPrimary, { backgroundColor: colors.primary }]]}
    >
      <Icon name={icon} color={fg} size={primary ? 22 : 24} />
      <Text style={[type.caption, { color: fg, fontWeight: '600' }]} numberOfLines={1}>{label}</Text>
    </Press>
  );
};

const ICON = {
  plus: 'M12 5v14M5 12h14',
  chat: 'M4 5h16v11H10l-4 4v-4H4z',
  chart: 'M5 20V11M12 20V4M19 20v-6',
  close: 'M6 6l12 12M18 6L6 18',
  plate: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3',
  check: 'M5 13l4 4L19 7',
  refresh: 'M4 12a8 8 0 0 1 13.7-5.6L20 9M20 4v5h-5M20 12a8 8 0 0 1-13.7 5.6L4 15M4 20v-5h5',
  chevronLeft: 'M15 18l-6-6 6-6',
  chevronRight: 'M9 18l6-6-6-6',
  chevronDown: 'M6 9l6 6 6-6',
  alert: 'M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  arrowUp: 'M12 19V5M5 12l7-7 7 7',
  stop: 'M7 7h10v10H7z',
  arrowDown: 'M12 5v14M19 12l-7 7-7-7',
  sliders: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  edit: 'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z',
  home: 'M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  utensils: 'M6 3v7a3 3 0 0 0 6 0V3M9 10v11M18 3v18M18 3a3 3 0 0 0-3 3v5h3',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  flame: 'M12 2c.5 4.2-3.5 6.4-3.5 10.2a3.5 3.5 0 1 0 7 0c0-1.6-.7-3-1.5-4.2 1.8.8 4 3 4 6A6 6 0 1 1 6 14c0-3.8 2.8-6.4 6-12z',
  sun: 'M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z',
  scale: 'M4 7h16a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a1 1 0 0 1 1-1zM9 13h6M12 10v3',
};

export const Icon = ({ name, color: c, size = 22 }) => {
  const { colors } = useTheme();
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Path d={ICON[name]} stroke={c ?? colors.text} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
};

const s = StyleSheet.create({
  flex: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  cardBase: { borderWidth: 1, overflow: 'hidden' },
  pad: { padding: space.lg },
  btn: {
    minHeight: MIN_TOUCH,
    paddingHorizontal: space.xl,
    borderRadius: radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
  btnCompact: {
    minHeight: 38,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dock: { position: 'absolute', left: space.lg, right: space.lg },
  dockRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingHorizontal: space.sm, paddingVertical: space.sm },
  dockBtn: { minHeight: 56, minWidth: 84, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: radius.lg, paddingHorizontal: space.md },
  dockPrimary: { minWidth: 112 },
  tabFixedWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: space.sm,
  },
  ambientWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 260,
  },
  tabRow: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.md,
  },
  tabActiveSlide: {
    position: 'absolute',
    left: space.md,
    top: 2,
    bottom: 2,
    paddingHorizontal: 4,
  },
  tabActivePill: {
    flex: 1,
    borderRadius: radius.pill,
    borderCurve: 'continuous',
  },
  tabItem: {
    flex: 1,
    minHeight: MIN_TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, alignSelf: 'flex-start' },
  dot: { width: 7, height: 7, borderRadius: 4 },
  tag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill },
  bannerWrap: { marginBottom: space.md },
  banner: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderLeftWidth: 4 },
  barHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 4 },
  statTile: { flex: 1, borderWidth: 1, borderRadius: radius.md, padding: space.md, gap: space.xs },
  statTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 8, height: 8, borderRadius: 4 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingBottom: space.md },
  closeBtn: { width: MIN_TOUCH, height: MIN_TOUCH, borderRadius: MIN_TOUCH / 2, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chip: { minHeight: 44, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.pill, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  emptyWrap: { marginTop: space.lg },
  skelRow: { flexDirection: 'row', alignItems: 'center', gap: space.xl },
  skelRing: { width: 120, height: 120, borderRadius: 60, borderWidth: 14 },
  skelLine: { height: 14, borderRadius: 7, marginVertical: 8 },
});
