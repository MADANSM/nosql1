/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        // Dark navy + charcoal theme with professional blue accents
        navy: {
          950: '#070c16',
          900: '#0b1220',
          800: '#0f1b2d',
          700: '#152238',
          600: '#1c2b45',
          500: '#27395a',
        },
        charcoal: {
          900: '#111418',
          800: '#181c23',
          700: '#202631',
          600: '#2b3341',
          500: '#3a4557',
          400: '#566175',
        },
        accent: {
          DEFAULT: '#3b82f6',
          soft: '#60a5fa',
          deep: '#2563eb',
        },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(0,0,0,0.3), 0 8px 24px -12px rgba(0,0,0,0.6)',
        glow: '0 0 0 1px rgba(59,130,246,0.35), 0 0 24px -6px rgba(59,130,246,0.5)',
      },
      keyframes: {
        fadeIn: { from: { opacity: '0', transform: 'translateY(6px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
        slideIn: { from: { opacity: '0', transform: 'translateX(-8px)' }, to: { opacity: '1', transform: 'translateX(0)' } },
        pulseDot: { '0%, 100%': { opacity: '1' }, '50%': { opacity: '0.35' } },
      },
      animation: {
        'fade-in': 'fadeIn 0.25s ease-out both',
        'slide-in': 'slideIn 0.25s ease-out both',
        'pulse-dot': 'pulseDot 1.6s ease-in-out infinite',
      },
    },
  },
  plugins: [],
}
