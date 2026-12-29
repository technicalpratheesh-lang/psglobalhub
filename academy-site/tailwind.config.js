/** Scans the views so only used classes ship. Run: npm run build:css */
export default {
  content: ['./src/**/*.{ts,tsx}', './public/assets/site.js'],
  theme: {
    extend: {
      fontFamily: { sans: ['"Plus Jakarta Sans"', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'] },
      colors: {
        navy: { 50: '#edf5fc', 100: '#d6e8f7', 200: '#add0ef', 600: '#1d79c2', 700: '#1665a8', 800: '#0f3f6e', 900: '#0b2a4d', 950: '#071a31' },
        brand: { 50: '#f1f8ec', 100: '#ddefd1', 200: '#bfe1a9', 300: '#9dcf7c', 400: '#7fbe57', 500: '#68af43', 600: '#558f36', 700: '#43712c', 800: '#375a26' },
      },
    },
  },
};
