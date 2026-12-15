const gluestackPlugin = require('@gluestack-ui/nativewind-utils/tailwind-plugin');

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    './App.{js,jsx}',
    './index.{js,jsx}',
    './ui/**/*.{js,jsx}',
    './components/**/*.{js,jsx}',
  ],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        platego: {
          emerald: '#065F46',
          ink: '#0F1F17',
          muted: '#3F5248',
          warn: '#92400E',
          danger: '#B91C1C',
          ok: '#047857',
        },
      },
    },
  },
  plugins: [gluestackPlugin],
};
