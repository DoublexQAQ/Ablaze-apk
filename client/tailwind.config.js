/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        ablaze: {
          bg: '#05060B',
          card: 'rgba(22, 26, 38, 0.78)',
          panel: '#10131C',
          border: '#1D2433',
          muted: '#8A93A6',
          accent: '#FF4D2E',
          'accent-2': '#FB7185',
          'accent-hover': '#E6441F',
          cyan: '#22D3EE',
          violet: '#A78BFA',
          amber: '#FBBF24',
        }
      },
      fontFamily: {
        title: ['"Noto Sans SC"', 'sans-serif'],
        body: ['"HarmonyOS Sans SC"', '"PingFang SC"', '"Microsoft YaHei"', 'sans-serif'],
        number: ['"DIN Alternate"', 'monospace'],
      },
      borderRadius: {
        'card': '8px',
        'poster': '8px',
      },
      maxWidth: {
        'app': '480px',
      },
    },
  },
  plugins: [],
};
