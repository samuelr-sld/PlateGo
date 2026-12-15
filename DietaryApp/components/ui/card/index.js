import React from 'react';
import { View } from 'react-native';
import { tva } from '@gluestack-ui/nativewind-utils/tva';

const cardStyle = tva({
  base: 'rounded-3xl border border-white/75 bg-white/90',
  variants: {
    size: {
      sm: 'p-3',
      md: 'p-4',
      lg: 'p-6',
    },
    variant: {
      elevated: 'bg-white/95 shadow-sm',
      outline: 'border border-white/75 bg-white/90',
      filled: 'bg-white/80',
      ghost: 'border-0 bg-transparent',
    },
  },
});

export const Card = React.forwardRef(function Card(
  { className, size = 'md', variant = 'outline', ...props },
  ref
) {
  return (
    <View
      ref={ref}
      className={cardStyle({ size, variant, class: className })}
      {...props}
    />
  );
});
