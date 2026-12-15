# PlateGo Color System v1.0

A centralized color reference for the PlateGo mobile application. The
system supports adaptive light and dark themes, a vibrant orange brand
identity, and a consistent supporting palette for nutrition data
visualization.

## 1. Brand Colors

These colors establish PlateGo's visual identity.

  Color            Hex         Purpose
  ---------------- ----------- ---------------------------------
  Primary Orange   `#F97316`   Primary brand color and actions
  Orange Dark      `#EA580C`   Pressed buttons and emphasis
  Orange Light     `#FB923C`   Highlights
  Orange Soft      `#FFF7ED`   Light-mode accent backgrounds
  Orange Deep      `#9A3412`   Deeper orange emphasis

## 2. Neutral Colors

Used for backgrounds, cards, text, dividers, and general interface
elements.

  Color         Hex         Purpose
  ------------- ----------- --------------------------
  Black         `#000000`   Strong contrast
  Neutral 950   `#0A0A0A`   Darkest surfaces
  Neutral 900   `#171717`   Dark text
  Neutral 800   `#262626`   Dark surfaces
  Neutral 700   `#404040`   Dark borders
  Neutral 600   `#525252`   Secondary dark text
  Neutral 500   `#737373`   Muted text
  Neutral 400   `#A3A3A3`   Dark-mode secondary text
  Neutral 300   `#D4D4D4`   Light borders
  Neutral 200   `#E5E5E5`   Dividers
  Neutral 100   `#F4F4F5`   Light secondary surfaces
  Neutral 50    `#FAFAFA`   Light backgrounds
  White         `#FFFFFF`   Main light surfaces

## 3. Nutrition Colors

Keep these colors consistent across the dashboard, meal details, and
analytics screens.

  Nutrient        Hex         Usage
  --------------- ----------- ----------------------------------
  Protein         `#F97316`   Protein progress and charts
  Carbohydrates   `#EAB308`   Carbohydrate progress and charts
  Fat             `#3B82F6`   Fat progress and charts
  Fiber           `#22A06B`   Fiber metrics
  Sugar           `#EC4899`   Sugar metrics
  Sodium          `#8B5CF6`   Sodium metrics
  Calories        `#F97316`   Calorie tracking

**Consistency rule:** A nutrient should retain the same color wherever
it appears. Do not reuse these colors decoratively in ways that could
confuse the meaning of a chart or metric.

## 4. Semantic / Status Colors

Used for feedback, validation, and status indicators.

### Light theme

  Status        Main        Soft Background
  ------------- ----------- -----------------
  Success       `#16A34A`   `#DCFCE7`
  Warning       `#D97706`   `#FEF3C7`
  Error         `#DC2626`   `#FEE2E2`
  Information   `#2563EB`   `#DBEAFE`

### Dark theme

  Status        Main        Soft Background
  ------------- ----------- -----------------
  Success       `#4ADE80`   `#14532D`
  Warning       `#FBBF24`   `#713F12`
  Error         `#F87171`   `#7F1D1D`
  Information   `#60A5FA`   `#1E3A8A`

## 5. Theme Tokens

Application components should reference semantic theme tokens instead of
hardcoding color values.

### Light Theme

  Token              Hex
  ------------------ -----------
  Background         `#FFFFFF`
  Surface            `#F4F4F5`
  Elevated Surface   `#FFFFFF`
  Primary Text       `#171717`
  Secondary Text     `#737373`
  Muted Text         `#A3A3A3`
  Border             `#E5E5E5`
  Primary            `#F97316`
  Primary Pressed    `#EA580C`
  Accent Surface     `#FFF7ED`

### Dark Theme

  Token              Hex
  ------------------ -----------
  Background         `#181818`
  Surface            `#252525`
  Elevated Surface   `#303030`
  Primary Text       `#FFFFFF`
  Secondary Text     `#A3A3A3`
  Muted Text         `#737373`
  Border             `#383838`
  Primary            `#F97316`
  Primary Pressed    `#FB923C`
  Accent Surface     `#431F0D`

The brand orange and nutrition color mapping remain recognizable across
themes. Backgrounds, surfaces, text, borders, and semantic status colors
adapt to the selected theme.

## 6. Recommended Palette Distribution

  Category              Approximate Usage
  ------------------- -------------------
  Neutral colors                      60%
  Brand orange                        25%
  Supporting colors                   15%

These percentages are visual guidelines, not strict measurements.
Prioritize legibility and meaningful data encoding over matching exact
ratios.

## 7. Implementation Tokens

The following TypeScript example can be used as a starting point for a
centralized `colors.ts` file.

``` typescript
export const brand = {
  primary: "#F97316",
  pressed: "#EA580C",
  light: "#FB923C",
  soft: "#FFF7ED",
  deep: "#9A3412",
};

export const nutrition = {
  protein: "#F97316",
  carbs: "#EAB308",
  fat: "#3B82F6",
  fiber: "#22A06B",
  sugar: "#EC4899",
  sodium: "#8B5CF6",
  calories: "#F97316",
};

export const lightTheme = {
  background: "#FFFFFF",
  surface: "#F4F4F5",
  elevated: "#FFFFFF",
  text: "#171717",
  textSecondary: "#737373",
  textMuted: "#A3A3A3",
  border: "#E5E5E5",
  primary: "#F97316",
  primaryPressed: "#EA580C",
  accentSurface: "#FFF7ED",
};

export const darkTheme = {
  background: "#181818",
  surface: "#252525",
  elevated: "#303030",
  text: "#FFFFFF",
  textSecondary: "#A3A3A3",
  textMuted: "#737373",
  border: "#383838",
  primary: "#F97316",
  primaryPressed: "#FB923C",
  accentSurface: "#431F0D",
};

export const status = {
  success: "#16A34A",
  warning: "#D97706",
  error: "#DC2626",
  info: "#2563EB",
};
```

For production, define separate semantic status tokens for light and
dark themes using the values in Section 4.

## 8. Design Principles

1.  **Orange is the brand identity.** Use it for primary actions,
    selected states, and important highlights.
2.  **Neutrals do most of the interface work.** Keep backgrounds, cards,
    typography, and dividers restrained.
3.  **Nutrition colors carry meaning.** Keep nutrient-to-color
    assignments consistent across all screens and charts.
4.  **Status colors communicate state.** Use success, warning, error,
    and information colors only for their intended meanings.
5.  **Support adaptive theming.** Provide Light, Dark, and System
    appearance options.
6.  **Prioritize accessibility.** Check text contrast, avoid
    communicating information through color alone, and use labels,
    icons, or patterns where appropriate.
7.  **Avoid glassmorphism.** Prefer solid surfaces, clear hierarchy,
    restrained elevation, and consistent spacing.

------------------------------------------------------------------------

**Version:** 1.0\
**Product:** PlateGo\
**Scope:** Android mobile application design system
